import { describe, it, expect } from 'vitest'
import { calculateNewTrainingMax, getSwapCandidates, getDaySlots, getAdjustmentLabel, nextSlot } from '../autoregulation'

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

describe('getAdjustmentLabel', () => {
  it('map-Text korrekt', () => {
    expect(getAdjustmentLabel(-0.05).text).toContain('−5%')
    expect(getAdjustmentLabel(0).text).toContain('±0%')
    expect(getAdjustmentLabel(0.03).text).toContain('+3%')
  })
})