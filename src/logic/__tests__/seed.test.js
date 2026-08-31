import { describe, it, expect } from 'vitest'
import { EXERCISES_SEED } from '../../db/database'

// Homegym-Whitelist: nur Geräte, die der Nutzer besitzt.
const HOME_GYM_WHITELIST = [
  'barbell', 'ezbar', 'dumbbell', 'bodyweight', 'cable', 'landmine',
]

describe('EXERCISES_SEED — PPL-Integrität', () => {
  it('alle IDs eindeutig — keine Vermehrung geteilter Übungen', () => {
    const ids = EXERCISES_SEED.map(e => e.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('shared IDs: Squat/Bench/Deadlift tragen dayAssignment UND pplDays (kein Duplikat abgekoppelt)', () => {
    for (const sharedId of ['squat', 'bench_press', 'deadlift']) {
      const found = EXERCISES_SEED.filter(e => e.id === sharedId)
      expect(found.length).toBe(1) // kein squat_ppl o.ä. -> TM/Rekorde bleiben geteilt
      const ex = found[0]
      expect(ex.dayAssignment).toBeTruthy()
      expect(ex.pplDays).toBeTruthy()
    }
  })

  it('PPL: jeder Tag 1-3 hat >=5 Slots und >=1 main-Übung', () => {
    for (let day = 1; day <= 3; day++) {
      const dayEx = EXERCISES_SEED.filter(e => (e.pplDays || []).includes(day))
      expect(dayEx.length).toBeGreaterThanOrEqual(5, `Tag ${day} hat genug Slots`)
      expect(dayEx.some(e => e.type === 'main' || e.type === 'variation')).toBe(true, `Tag ${day} hat Kraftübung`)
    }
  })

  it('Homegym-Whitelist: jede PPL-Übung nutzt nur vorhandene Ausstattung', () => {
    const pplExercises = EXERCISES_SEED.filter(e => e.pplDays)
    for (const ex of pplExercises) {
      // Ohne equipment-Feld default barbell
      const eq = ex.equipment ?? 'barbell'
      expect(HOME_GYM_WHITELIST).toContain(eq)
    }
  })

  it('pplOrder je Tag eindeutig — deterministische Slot-Reihenfolge', () => {
    for (let day = 1; day <= 3; day++) {
      const orders = EXERCISES_SEED
        .filter(e => (e.pplDays || []).includes(day))
        .map(e => e.pplOrder)
      expect(new Set(orders).size).toBe(orders.length, `Tag ${day} pplOrder eindeutig`)
    }
  })

  it('Kurzhantel-Übungen runden auf 5 kg gesamt = 2,5 kg pro Hantel (einstellbares Raster)', () => {
    const dumbbells = EXERCISES_SEED.filter(e => e.equipment === 'dumbbell')
    expect(dumbbells.length).toBeGreaterThan(0)
    for (const ex of dumbbells) {
      expect(ex.rounding, `${ex.id} rounding`).toBe(5)
    }
  })

  it('Körpergewichts-Übungen (Dips/Klimmzüge) sind accessory mit TM 0 (additive Progression)', () => {
    const dips = EXERCISES_SEED.find(e => e.id === 'dips')
    const pull_ups = EXERCISES_SEED.find(e => e.id === 'pull_ups')
    expect(dips).toBeTruthy()
    expect(pull_ups).toBeTruthy()
    expect(dips.type).toBe('accessory')
    expect(dips.equipment).toBe('bodyweight')
    expect(dips.trainingMax).toBe(0)
    expect(pull_ups.trainingMax).toBe(0)
  })
})