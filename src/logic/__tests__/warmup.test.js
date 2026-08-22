import { describe, it, expect } from 'vitest'
import { calcWarmupSets } from '../warmup'

const counts = { 25: 2, 20: 2, 15: 2, 10: 2, 5: 4, 2.5: 6, 1.25: 6 }

describe('calcWarmupSets barbell', () => {
  const sets = calcWarmupSets(100, 20, 2.5, counts, 'barbell')
  it('5 Sätze', () => expect(sets).toHaveLength(5))
  it('Satz 1 = Nur Stange (20)', () => expect(sets[0].weight).toBe(20))
  it('Sätze 2-4 mindestens Stangengewicht', () => {
    expect(sets[1].weight).toBe(50)  // 50% von 100
    expect(sets[2].weight).toBe(80)
    expect(sets[3].weight).toBe(90)
  })
  it('Satz 5 = 110%', () => expect(sets[4].weight).toBe(110))
  it('jeder Satz hat plates (barbell)', () => expect(sets.every(s => s.plates)).toBe(true))
})

describe('calcWarmupSets dumbbell', () => {
  const sets = calcWarmupSets(20, 20, 2.5, counts, 'dumbbell')
  it('ohne Stange: Satz1 leicht (40%, gerundet)', () => expect(sets[0].weight).toBe(7.5))  // round(20*0.4 /2.5)*2.5 = 7.5
  it('kein "Nur Stange"', () => expect(sets[0].description).not.toContain('Stange'))
  it('plates = null für nicht-Stange', () => expect(sets.every(s => s.plates === null)).toBe(true))
})