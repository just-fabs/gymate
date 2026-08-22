import { describe, it, expect } from 'vitest'
import { calcBMR, calcWorkoutCalories } from '../calories'

describe('calories', () => {
  it('Mifflin-St-Jeor Männer', () => {
    const bmr = calcBMR({ weightKg: 80, heightCm: 180, age: 35, sex: 'male' })
    expect(bmr).toBeCloseTo(10 * 80 + 6.25 * 180 - 5 * 35 + 5, 1) // 1750
  })
  it('Frauen-Offset -161', () => {
    const bmr = calcBMR({ weightKg: 80, heightCm: 180, age: 35, sex: 'female' })
    expect(bmr).toBeCloseTo(10 * 80 + 6.25 * 180 - 5 * 35 - 161, 1)
  })
  it('null ohne Daten', () => {
    expect(calcBMR()).toBeNull()
    expect(calcBMR({ weightKg: 80 })).toBeNull()
  })
  it('Workout-Kalorien für 1h = MET*BMR/24', () => {
    const bmr = calcBMR({ weightKg: 80, heightCm: 175, age: 35, sex: 'male' })
    const kcal = calcWorkoutCalories({ weightKg: 80, heightCm: 175, age: 35, sex: 'male' }, 3600000)
    expect(kcal).toBe(Math.round(5.0 * (bmr / 24) * 1))
  })
  it('null bei durationMs<=0', () => {
    expect(calcWorkoutCalories({ weightKg: 80 }, 0)).toBeNull()
  })
})