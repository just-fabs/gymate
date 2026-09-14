import { describe, it, expect } from 'vitest'
import { calculateNewTrainingMax, getSwapCandidates, getDaySlots, getAdjustmentLabel, nextSlot, buildExerciseLogs, planExerciseLogs, previewTMChange } from '../autoregulation'

const mainExercise = { type: 'main', trainingMax: 100, intensity: 0.85, rounding: 2.5, swapGroup: 'squat' }

describe('calculateNewTrainingMax — main lifts (SBS)', () => {
  it('2+ unter Ziel => -5%', () => {
    const log = { setsCompleted: 2, setGoal: 5, rirOnLastSet: 1, lastSetRIRTarget: 0 }
    expect(calculateNewTrainingMax(mainExercise, log)).toBeCloseTo(95, 5)
  })
  it('genau im Plan (diff 0, rir diff 0) => +0%', () => {
    const log = { setsCompleted: 5, setGoal: 5, rirOnLastSet: 0, lastSetRIRTarget: 0 }
    expect(calculateNewTrainingMax(mainExercise, log)).toBeCloseTo(100, 5)
  })
  it('alle Sätze + 1 RIR => +1%', () => {
    const log = { setsCompleted: 5, setGoal: 5, rirOnLastSet: 1, lastSetRIRTarget: 0 }
    expect(calculateNewTrainingMax(mainExercise, log)).toBeCloseTo(101, 5)
  })
  it('alle Sätze + 2 RIR => +2%', () => {
    const log = { setsCompleted: 5, setGoal: 5, rirOnLastSet: 2, lastSetRIRTarget: 0 }
    expect(calculateNewTrainingMax(mainExercise, log)).toBeCloseTo(102, 5)
  })
  it('alle Sätze + 3+ => +3%', () => {
    const log = { setsCompleted: 5, setGoal: 5, rirOnLastSet: 5, lastSetRIRTarget: 0 }
    expect(calculateNewTrainingMax(mainExercise, log)).toBeCloseTo(103, 5)
  })
  it('diff -1 => -2% auch wenn rir ok', () => {
    const log = { setsCompleted: 4, setGoal: 5, rirOnLastSet: 0, lastSetRIRTarget: 0 }
    expect(calculateNewTrainingMax(mainExercise, log)).toBeCloseTo(98, 5)
  })
})

describe('calculateNewTrainingMax accessory (never decrease)', () => {
  const acc = { type: 'accessory', trainingMax: 40 }
  it('2+ RIR über Ziel => +2.5', () => {
    expect(calculateNewTrainingMax(acc, { rirOnLastSet: 4, lastSetRIRTarget: 2 })).toBeCloseTo(42.5, 5)
  })
  it('1 RIR über => +1.25', () => {
    expect(calculateNewTrainingMax(acc, { rirOnLastSet: 3, lastSetRIRTarget: 2 })).toBeCloseTo(41.25, 5)
  })
  it('auf/unter Ziel => bleibt', () => {
    expect(calculateNewTrainingMax(acc, { rirOnLastSet: 2, lastSetRIRTarget: 2 })).toBeCloseTo(40, 5)
    expect(calculateNewTrainingMax(acc, { rirOnLastSet: 1, lastSetRIRTarget: 2 })).toBeCloseTo(40, 5)
  })
})

describe('getSwapCandidates', () => {
  const all = [
    { id: 'squat', type: 'main', swapGroup: 'squat' },
    { id: 'front-squat', type: 'variation', swapGroup: 'squat' },
    { id: 'bench', type: 'main', swapGroup: 'bench' },
    { id: 'curl', type: 'accessory', muscleGroup: 'biceps' },
    { id: 'hammer-curl', type: 'accessory', muscleGroup: 'biceps' },
  ]
  it('main tauscht in swapGroup', () => {
    const c = getSwapCandidates(all[0], all)
    expect(c.map(e => e.id)).toEqual(expect.arrayContaining(['squat', 'front-squat']))
    expect(c.some(e => e.id === 'bench')).toBe(false)
  })
  it('accessory tauscht in muscleGroup', () => {
    const c = getSwapCandidates(all[3], all)
    expect(c.map(e => e.id)).toEqual(expect.arrayContaining(['curl', 'hammer-curl']))
  })
})

describe('getDaySlots', () => {
  const all = [
    { id: 'a', type: 'main', dayAssignment: [1] },
    { id: 'b', type: 'accessory', dayAssignment: [1], isSwapOption: true },
    { id: 'c', type: 'accessory', dayAssignment: [1], isSwapOption: false },
  ]
  it('filtert swap options raus', () => {
    const slots = getDaySlots(all, 1)
    expect(slots.map(s => s.id)).toEqual(['a', 'c'])
  })

  // ─── PPL-Programm-Auflösung (Default program='sbs' bleibt Rückwärts-kompatibel) ───
  it('ohne program-Argument liefert SBS-Slots (Backward-Compat)', () => {
    const slots = getDaySlots(all, 1)
    expect(slots.map(s => s.id)).toEqual(['a', 'c'])
  })
  it('ppl: nutzt pplDays statt dayAssignment, sortiert nach pplOrder', () => {
    const setup = [
      { id: 'push1', type: 'main', pplDays: [1], pplOrder: 2 },
      { id: 'push2', type: 'main', pplDays: [1], pplOrder: 1 },
      { id: 'other', type: 'main', dayAssignment: [1] }, // kein pplDays -> fällt raus
      { id: 'swap', type: 'accessory', pplDays: [1], pplOrder: 3, isSwapOption: true }, // gefiltert
    ]
    const slots = getDaySlots(setup, 1, 'ppl')
    expect(slots.map(s => s.id)).toEqual(['push2', 'push1'])
  })
  it('ppl: Übung mit pplOrder vor einer ohne (Fallback auf order)', () => {
    const setup = [
      { id: 'x', type: 'main', pplDays: [1], order: 9 },
      { id: 'y', type: 'main', pplDays: [1], pplOrder: 1 },
    ]
    const slots = getDaySlots(setup, 1, 'ppl')
    expect(slots.map(s => s.id)).toEqual(['y', 'x'])
  })
  it('kein Leck zwischen Programmen: pplDays ueberschneidet sich nicht mit dayAssignment', () => {
    const setup = [
      { id: 'nurSBS', type: 'main', dayAssignment: [1] },
      { id: 'nurPPL', type: 'main', pplDays: [1] },
    ]
    expect(getDaySlots(setup, 1, 'sbs').map(s => s.id)).toEqual(['nurSBS'])
    expect(getDaySlots(setup, 1, 'ppl').map(s => s.id)).toEqual(['nurPPL'])
  })
  it('isSwapOption wird auch im PPL-Modus gefiltert', () => {
    const setup = [
      { id: 'a', type: 'accessory', pplDays: [1], isSwapOption: false },
      { id: 'b', type: 'accessory', pplDays: [1], isSwapOption: true },
    ]
    expect(getDaySlots(setup, 1, 'ppl').map(s => s.id)).toEqual(['a'])
  })
})

describe('nextSlot', () => {
  it('Legs (day 3) -> Push (day 1) mit Wochenwechsel, inkl. PPL', () => {
    expect(nextSlot(3, 6, 3)).toEqual({ nextDay: 1, nextWeek: 7 })
  })
  it('day 1 -> day 2, gleiche Woche', () => {
    expect(nextSlot(1, 6, 3)).toEqual({ nextDay: 2, nextWeek: 6 })
  })
  it('letzter Tag einer höheren Frequenz -> Tag 1, Wochenwechsel', () => {
    expect(nextSlot(4, 6, 4)).toEqual({ nextDay: 1, nextWeek: 7 })
  })
})

describe('buildExerciseLogs — PPL-Wechsel + Kurzhantel-Raster', () => {
  const squat = { id: 'squat', type: 'main', trainingMax: 50, intensity: 0.875, rounding: 2.5, repsPerSet: 3, setGoal: 3, lastSetRIRTarget: 0 }
  const seitheben = { id: 'seitheben', type: 'accessory', equipment: 'dumbbell', trainingMax: 12.5, intensity: 1.0, rounding: 5, repsPerSet: 15, setGoal: 3, lastSetRIRTarget: 2 }

  it('PPL, gerade Einheit: 5 Sätze mit reduziertem Gewicht', () => {
    const [log] = buildExerciseLogs([squat], 'ppl', { squat: 0 })
    expect(log.setGoal).toBe(5)
    expect(log.intensity).toBe(0.82)
    expect(log.weight).toBe(40) // 50 × 0,82 = 41 -> 2,5er-Raster
    expect(log.repsPerSet).toBe(3)
  })

  it('PPL, ungerade Einheit: 3 Sätze mit vollem Gewicht', () => {
    const [log] = buildExerciseLogs([squat], 'ppl', { squat: 1 })
    expect(log.setGoal).toBe(3)
    expect(log.intensity).toBe(0.875)
    expect(log.weight).toBe(45)
  })

  it('SBS ignoriert die Zähler komplett', () => {
    const [log] = buildExerciseLogs([squat], 'sbs', { squat: 0 })
    expect(log.setGoal).toBe(3)
    expect(log.intensity).toBe(0.875)
  })

  it('ohne Argumente = Standardschema (Backward-Compat)', () => {
    const [log] = buildExerciseLogs([squat])
    expect(log.setGoal).toBe(3)
    expect(log.weight).toBe(45)
  })

  it('Accessory im PPL bleibt beim Standard', () => {
    const [log] = buildExerciseLogs([seitheben], 'ppl', { seitheben: 0 })
    expect(log.setGoal).toBe(3)
    expect(log.intensity).toBe(1.0)
  })

  it('Kurzhantel-Gewicht rastet aufs einstellbare Raster (5er gesamt)', () => {
    const [log] = buildExerciseLogs([seitheben], 'ppl', {})
    expect(log.weight).toBe(15) // 7,5 kg pro Hantel
  })

  it('Alt-Bestand mit rounding 2.5 wird trotzdem auflegbar gerastet', () => {
    const [log] = buildExerciseLogs([{ ...seitheben, rounding: 2.5 }])
    expect(log.weight).toBe(15) // 12,5 gesamt = 6,25/Hantel -> auf 7,5 aufgerundet
    expect(log.weight % 5).toBe(0)
  })
})

describe('previewTMChange — Live-Vorschau während der Eingabe', () => {
  const squat = { type: 'main', trainingMax: 110, intensity: 0.875, rounding: 2.5, setGoal: 3, lastSetRIRTarget: 0 }

  it('null solange Sätze oder RIR fehlen', () => {
    expect(previewTMChange(squat, { setsCompleted: 3, rirOnLastSet: null })).toBe(null)
    expect(previewTMChange(squat, { setsCompleted: null, rirOnLastSet: 1 })).toBe(null)
  })
  it('Ziel erreicht, RIR 1 über Ziel => +1 % (kein Float-Ausrutscher ins Label)', () => {
    const p = previewTMChange(squat, { setsCompleted: 3, rirOnLastSet: 1, setGoal: 3, lastSetRIRTarget: 0 })
    expect(p.pct).toBe(0.01)
    expect(p.label.text).toContain('+1%')
    expect(p.newTM).toBe(111.1)
  })
  it('2 Sätze unter Ziel => −5 %', () => {
    const p = previewTMChange(squat, { setsCompleted: 1, rirOnLastSet: 0, setGoal: 3, lastSetRIRTarget: 0 })
    expect(p.pct).toBe(-0.05)
    expect(p.label.text).toContain('−5%')
  })
  it('Accessory zeigt die additive Anpassung in kg', () => {
    const acc = { type: 'accessory', trainingMax: 15, rounding: 2.5, setGoal: 3, lastSetRIRTarget: 2 }
    expect(previewTMChange(acc, { setsCompleted: 3, rirOnLastSet: 4 }).label.text).toBe('+2.5 kg')
    expect(previewTMChange(acc, { setsCompleted: 3, rirOnLastSet: 2 }).delta).toBe(0)
  })
  it('nimmt Soll-Werte aus der Übung, wenn der Log sie nicht hat (Alt-Logs)', () => {
    const p = previewTMChange(squat, { setsCompleted: 3, rirOnLastSet: 0 })
    expect(p.pct).toBe(0)
  })
})

describe('getAdjustmentLabel', () => {
  it('map-Text korrekt', () => {
    expect(getAdjustmentLabel(-0.05).text).toContain('−5%')
    expect(getAdjustmentLabel(0).text).toContain('±0%')
    expect(getAdjustmentLabel(0.03).text).toContain('+3%')
  })
})
// Regression: Dashboard-Vorschau und der beim Start erzeugte Log müssen aus
// derselben Rechnung kommen. Rechnete die Vorschau mit einem halb geladenen
// Snapshot, stand im Plan 3×3 und in der Einheit dann 5×3.
describe('planExerciseLogs — Plan == Einheit', () => {
  const squat = { id: 'squat', type: 'main', trainingMax: 100, intensity: 0.875, rounding: 2.5, repsPerSet: 3, setGoal: 3, lastSetRIRTarget: 0 }
  const wade  = { id: 'wadenheben', type: 'accessory', trainingMax: 40, intensity: 1, rounding: 2.5, repsPerSet: 15, setGoal: 3, lastSetRIRTarget: 2 }
  const pplLog = ex => ({ completed: true, program: 'ppl', exercises: [{ exerciseId: ex }] })

  it('gleicher Logs-Snapshot → identische Werte wie buildExerciseLogs', () => {
    const logs = [pplLog('squat')]
    expect(planExerciseLogs([squat, wade], 'ppl', logs))
      .toEqual(buildExerciseLogs([squat, wade], 'ppl', { squat: 1 }))
  })

  it('Parität wechselt mit jeder absolvierten Einheit: 5 → 3 → 5 Sätze', () => {
    const goal = logs => planExerciseLogs([squat], 'ppl', logs)[0].setGoal
    expect(goal([])).toBe(5)
    expect(goal([pplLog('squat')])).toBe(3)
    expect(goal([pplLog('squat'), pplLog('squat')])).toBe(5)
  })

  it('unvollständiger Snapshot liefert ein ANDERES Schema — darum erst nach dem Laden anzeigen', () => {
    const logs = [pplLog('squat')]
    expect(planExerciseLogs([squat], 'ppl', [])[0].setGoal).not.toBe(
      planExerciseLogs([squat], 'ppl', logs)[0].setGoal
    )
  })

  it('unfertige Einheit zählt nicht mit — das Schema kippt nicht beim Starten', () => {
    const laufend = { completed: false, program: 'ppl', exercises: [{ exerciseId: 'squat' }] }
    expect(planExerciseLogs([squat], 'ppl', [laufend])[0].setGoal).toBe(5)
  })

  it('Deload-Faktor wird durchgereicht, das Schema bleibt', () => {
    const [entry] = planExerciseLogs([squat], 'ppl', [], 0.9)
    expect(entry.setGoal).toBe(5)
    expect(entry.weight).toBe(75) // 100 × 0,9 × 0,82 = 73,8 → 2,5er-Raster
  })
})
