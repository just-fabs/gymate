import { describe, it, expect } from 'vitest'
import { EXERCISES_SEED } from '../../db/database'
import { PROGRAMS, PROGRAM_LABELS, PROGRAM_SHORT_LABELS, dayName, allowedFrequencies } from '../program'
import { getDaySlots, nextSlot, planExerciseLogs } from '../autoregulation'

// Ganzkörper-Programm (gk): 2 Tage A/B, ausschließlich geteilte Übungs-IDs.
// Kern der Tests: keine Duplikate (sonst bricht die TM-/Rekord-Übertragung),
// deterministische Reihenfolge und Frequenz 2.

const GK_IDS = {
  1: ['squat', 'bench_press', 'pull_ups', 'rdl', 'db_ohp', 'face_pulls', 'bizep_curls', 'cable_crunch'],
  2: ['deadlift', 'incline_db_press', 'barbell_rows', 'bulgarian_split_squat', 'dips', 'pulldowns', 'seitheben', 'wadenheben'],
}

describe('Ganzkörper-Programm — Registrierung', () => {
  it('gk ist drittes Programm mit deutschem Label', () => {
    expect(PROGRAMS).toContain('gk')
    expect(PROGRAM_LABELS.gk).toBe('Ganzkörper')
    expect(PROGRAM_SHORT_LABELS.gk).toBe('Ganzkörper')
  })

  it('Tagesnamen A/B', () => {
    expect(dayName(1, 'gk')).toBe('Ganzkörper A')
    expect(dayName(2, 'gk')).toBe('Ganzkörper B')
  })

  it('Frequenz ist auf 2 festgelegt (nicht frei verdrahtet)', () => {
    expect(allowedFrequencies(EXERCISES_SEED, 'gk')).toEqual([2])
    // auch bei manipuliertem Seed bleibt es bei 2 — gk leitet die Tage nicht aus dem Seed ab
    expect(allowedFrequencies([], 'gk')).toEqual([2])
  })
})

describe('Ganzkörper-Programm — Tagesbelegung', () => {
  it('Tag A und Tag B liefern genau die geplanten Übungen in Reihenfolge', () => {
    expect(getDaySlots(EXERCISES_SEED, 1, 'gk').map(e => e.id)).toEqual(GK_IDS[1])
    expect(getDaySlots(EXERCISES_SEED, 2, 'gk').map(e => e.id)).toEqual(GK_IDS[2])
  })

  it('jeder Tag hat 8 Slots, mindestens eine Grundübung und Rumpf/Wade am Ende', () => {
    const lastMuscle = { 1: 'core', 2: 'calves' }
    for (const day of [1, 2]) {
      const slots = getDaySlots(EXERCISES_SEED, day, 'gk')
      expect(slots.length).toBe(8)
      expect(slots.some(e => e.type === 'main')).toBe(true)
      expect(slots[slots.length - 1].muscleGroup).toBe(lastMuscle[day])
    }
  })

  it('keine Tausch-Option als fester Slot — sonst fehlt die Übung im Training', () => {
    // isSwapOption-Accessories filtert getDaySlots aus dem Plan; als gkDays-Eintrag
    // wären sie ein Phantom-Slot (Übung zugewiesen, aber nie angezeigt).
    for (const ex of EXERCISES_SEED.filter(e => e.gkDays)) {
      expect(Boolean(ex.isSwapOption && ex.type === 'accessory'), `${ex.id}`).toBe(false)
    }
  })

  it('keine Übung steht an beiden Tagen — A und B überschneiden sich nicht', () => {
    const a = new Set(GK_IDS[1])
    expect(GK_IDS[2].some(id => a.has(id))).toBe(false)
  })

  it('nur geteilte IDs — keine gk-Duplikate wie squat_gk', () => {
    const ids = new Set(EXERCISES_SEED.map(e => e.id))
    for (const id of [...GK_IDS[1], ...GK_IDS[2]]) {
      expect(ids.has(id), `${id} existiert im Seed`).toBe(true)
      expect(id).not.toMatch(/_gk$/)
    }
    // Gegenprobe: dieselbe Übung teilt dayAssignment/pplDays/gkDays, ist aber ein Objekt
    const squat = EXERCISES_SEED.filter(e => e.id === 'squat')
    expect(squat.length).toBe(1)
    expect(squat[0].dayAssignment).toEqual([1])
    expect(squat[0].gkDays).toEqual([1])
  })

  it('gkOrder je Tag eindeutig — deterministische Reihenfolge', () => {
    for (const day of [1, 2]) {
      const orders = EXERCISES_SEED.filter(e => (e.gkDays || []).includes(day)).map(e => e.gkOrder)
      expect(new Set(orders).size).toBe(orders.length)
    }
  })

  it('Homegym-Ausstattung: nur vorhandene Geräte', () => {
    const whitelist = ['barbell', 'ezbar', 'dumbbell', 'bodyweight', 'cable', 'landmine']
    for (const day of [1, 2]) {
      for (const ex of getDaySlots(EXERCISES_SEED, day, 'gk')) {
        expect(whitelist, `${ex.id}`).toContain(ex.equipment ?? 'barbell')
      }
    }
  })
})

describe('Ganzkörper-Programm — Satzschema und Rotation', () => {
  it('kein PPL-5×3/3×3-Schema: gk-Haupthebung behält Intensität und 3 Sätze', () => {
    const slots = getDaySlots(EXERCISES_SEED, 1, 'gk')
    const plan = planExerciseLogs(slots, 'gk', [])
    const squat = plan.find(p => p.exerciseId === 'squat')
    expect(squat.setGoal).toBe(3)
    expect(squat.intensity).toBe(0.875)
    expect(squat.weight).toBe(45) // Seed-TM 50 × 0,875 = 43,75 → 2,5-kg-Raster = 45
  })

  it('bei einer Einheit pro Woche wechseln A und B Woche für Woche', () => {
    // Frequenz 2: Tag 1 → Tag 2 (gleiche Woche), Tag 2 → Tag 1 (nächste Woche)
    expect(nextSlot(1, 1, 2)).toEqual({ nextDay: 2, nextWeek: 1 })
    expect(nextSlot(2, 1, 2)).toEqual({ nextDay: 1, nextWeek: 2 })
    // Wer nur jede zweite Woche trainiert, landet trotzdem abwechselnd bei A und B
    const seen = []
    let day = 1, week = 1
    for (let i = 0; i < 4; i++) {
      seen.push(day)
      ;({ nextDay: day, nextWeek: week } = nextSlot(day, week, 2))
    }
    expect(seen).toEqual([1, 2, 1, 2])
  })
})
