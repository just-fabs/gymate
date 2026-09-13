import { describe, it, expect } from 'vitest'
import { weeklyTonnage, setsByMuscleGroup } from '../stats'
import { EXERCISES_SEED } from '../../db/database'

const logs = [
  {
    completed: true, week: 1,
    exercises: [
      { exerciseId: 'squat', weight: 100, setsCompleted: 3, repsPerSet: 3 },          // 900
      { exerciseId: 'pull_ups', weight: 0, setsCompleted: 3, repsPerSet: 8 },         // 0
    ]
  },
  {
    completed: true, week: 2,
    exercises: [
      { exerciseId: 'squat', weight: 100, setsCompleted: 2, repsPerSet: 3, repsActual: 5 }, // 1000
      { exerciseId: 'bench_press', weight: 50, setsCompleted: null, repsPerSet: 3 },        // 0
    ]
  },
  { completed: false, week: 2, exercises: [{ exerciseId: 'squat', weight: 999, setsCompleted: 5, repsPerSet: 5 }] },
]

describe('weeklyTonnage', () => {
  it('summiert je Woche, aufsteigend', () => {
    expect(weeklyTonnage(logs)).toEqual([{ week: 1, tonnage: 900 }, { week: 2, tonnage: 1000 }])
  })
  it('ignoriert unfertige Einheiten und fehlende Sätze', () => {
    expect(weeklyTonnage(logs).find(t => t.week === 2).tonnage).toBe(1000)
  })
  it('nutzt die tatsächlichen Reps, wenn erfasst', () => {
    const one = [{ completed: true, week: 1, exercises: [{ exerciseId: 'x', weight: 10, setsCompleted: 1, repsPerSet: 3, repsActual: 10 }] }]
    expect(weeklyTonnage(one)[0].tonnage).toBe(100)
  })
  it('leere Historie ergibt eine leere Liste', () => {
    expect(weeklyTonnage([])).toEqual([])
  })
})

describe('setsByMuscleGroup', () => {
  const byId = Object.fromEntries(EXERCISES_SEED.map(e => [e.id, e]))

  it('zählt Sätze der gewählten Woche je Gruppe, absteigend', () => {
    const res = setsByMuscleGroup(logs, byId, 1)
    expect(res).toEqual([
      { group: 'legs', label: 'Beine', sets: 3 },
      { group: 'lats', label: 'Latissimus', sets: 3 },
    ].sort((a, b) => b.sets - a.sets))
  })
  it('ohne Wochenfilter über die gesamte Historie', () => {
    expect(setsByMuscleGroup(logs, byId).find(g => g.group === 'legs').sets).toBe(5)
  })
  it('Haupt-/Variationsübungen haben im Seed eine muscleGroup', () => {
    const missing = EXERCISES_SEED.filter(e => e.type !== 'accessory' && !e.muscleGroup)
    expect(missing.map(e => e.id)).toEqual([])
  })
})
