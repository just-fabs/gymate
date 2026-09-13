import { describe, it, expect } from 'vitest'
import { calcWarmupSets } from '../warmup'

const counts = { 25: 2, 20: 2, 15: 2, 10: 2, 5: 4, 2.5: 6, 1.25: 6 }

describe('calcWarmupSets barbell', () => {
  const sets = calcWarmupSets(100, 20, 2.5, counts, 'barbell')
  it('5 Sätze', () => expect(sets).toHaveLength(5))
  it('Satz 1 = Nur Stange (20)', () => expect(sets[0].weight).toBe(20))
  // Die Kette darf aufrunden (max +5 kg gesamt), damit weniger umgebaut werden muss
  it('Sätze 2-4 treffen ihr Soll (ggf. aufgerundet)', () => {
    [50, 80, 90].forEach((soll, i) => {
      expect(sets[i + 1].weight).toBeGreaterThanOrEqual(soll)
      expect(sets[i + 1].weight).toBeLessThanOrEqual(soll + 5)
    })
  })
  it('Satz 5 ≈ 110%', () => {
    expect(sets[4].weight).toBeGreaterThanOrEqual(110)
    expect(sets[4].weight).toBeLessThanOrEqual(115)
  })
  it('jeder Satz hat plates (barbell)', () => expect(sets.every(s => s.plates)).toBe(true))
})

describe('calcWarmupSets mit 5-kg-Stange (Kreuzheben-Setup)', () => {
  const sets = calcWarmupSets(60, 5, 2.5, counts, 'barbell')
  it('Satz 1 = nur die leichte Stange', () => expect(sets[0].weight).toBe(5))
  // 66 kg liegen nicht auf dem 2,5er-Raster → 65 kg, die Kette darf nach oben abweichen
  it('Satz 5 ≈ 110% (65 kg auf dem Raster)', () => {
    expect(sets[4].weight).toBeGreaterThanOrEqual(65)
    expect(sets[4].weight).toBeLessThanOrEqual(70)
  })
  it('alle Sätze bleiben mit Scheiben lösbar', () => {
    expect(sets.every(s => s.plates && s.plates.possible)).toBe(true)
  })
})

describe('calcWarmupSets dumbbell', () => {
  const sets = calcWarmupSets(20, 20, 2.5, counts, 'dumbbell')
  it('ohne Stange: Satz1 leicht (40%, gerundet)', () => expect(sets[0].weight).toBe(7.5))  // round(20*0.4 /2.5)*2.5 = 7.5
  it('kein "Nur Stange"', () => expect(sets[0].description).not.toContain('Stange'))
  it('plates = null für nicht-Stange', () => expect(sets.every(s => s.plates === null)).toBe(true))
})