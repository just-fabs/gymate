import { describe, it, expect } from 'vitest'
import { chainPlates, enumConfigs, plateDiffCost } from '../plateCalculator'
import { calcWarmupSets } from '../warmup'
import { ADJUSTABLE_DB_MAX } from '../equipment'

const defaultCounts = { 25: 2, 20: 2, 15: 2, 10: 2, 5: 4, 2.5: 6, 1.25: 6 }

/** Bestückung → { size: count } für einfachere Asserts */
function asMap(plates) {
  return Object.fromEntries(plates.map(p => [p.size, p.count]))
}

describe('plateDiffCost', () => {
  it('Abnehmen zählt doppelt, Auflegen einfach', () => {
    expect(plateDiffCost([{ size: 10, count: 1 }], [{ size: 10, count: 2 }])).toBe(1)
    expect(plateDiffCost([{ size: 10, count: 2 }], [{ size: 10, count: 1 }])).toBe(2)
    expect(plateDiffCost([{ size: 10, count: 1 }], [{ size: 25, count: 1 }])).toBe(3)
  })
})

describe('chainPlates Kernfall', () => {
  const chain = chainPlates([10, 25], { 25: 2, 10: 4, 5: 4 })

  it('Satz 1: eine 10er (billigster Aufbau)', () => {
    expect(asMap(chain[0].plates)).toEqual({ 10: 1 })
  })
  it('Satz 2: 2×10 + 1×5 statt 1×25 (Kosten 2 statt 3)', () => {
    expect(asMap(chain[1].plates)).toEqual({ 10: 2, 5: 1 })
    expect(chain[1].perSide).toBe(25)
  })
})

describe('chainPlates Eigenschaften (Default-Inventar)', () => {
  const targets = [0, 15, 30, 35, 45]
  const chain = chainPlates(targets, defaultCounts)

  it('nie unter Soll, höchstens +2,5 kg je Seite drüber', () => {
    chain.forEach((c, i) => {
      expect(c.perSide).toBeGreaterThanOrEqual(targets[i])
      expect(c.perSide).toBeLessThanOrEqual(targets[i] + 2.5)
    })
  })
  it('weight = 2 × perSide', () => {
    chain.forEach(c => expect(c.weight).toBe(c.perSide * 2))
  })
  it('plates summieren sich auf perSide', () => {
    chain.forEach(c => {
      const sum = c.plates.reduce((s, p) => s + p.size * p.count, 0)
      expect(sum).toBeCloseTo(c.perSide, 3)
    })
  })
  it('Inventar wird nicht überzogen (max floor(count/2) je Seite)', () => {
    chain.forEach(c => {
      c.plates.forEach(p => expect(p.count).toBeLessThanOrEqual(Math.floor(defaultCounts[p.size] / 2)))
    })
  })
  it('Scheibendeckel: max 6 Scheiben je Seite', () => {
    chain.forEach(c => expect(c.plates.reduce((s, p) => s + p.count, 0)).toBeLessThanOrEqual(6))
  })
})

describe('chainPlates Aufrunden', () => {
  it('Ziel 13 je Seite wird nach oben aufgerundet', () => {
    const [c] = chainPlates([13], defaultCounts)
    expect(c.possible).toBe(true)
    expect(c.perSide).toBeGreaterThanOrEqual(13)
    expect(c.perSide).toBeLessThanOrEqual(15.5)
  })
})

describe('chainPlates Fallback', () => {
  it('leeres Inventar crasht nicht', () => {
    const chain = chainPlates([0, 15, 30], {})
    expect(chain).toHaveLength(3)
    expect(chain[0].possible).toBe(true)     // leere Stange geht immer
    expect(chain[1].possible).toBe(false)
    expect(chain[1].plates).toEqual([])
    expect(chain[1].remainder).toBe(15)
  })
  it('undefined plateCounts crasht nicht', () => {
    expect(() => chainPlates([10], undefined)).not.toThrow()
  })
})

describe('enumConfigs', () => {
  const avail = { 25: 1, 20: 1, 15: 1, 10: 1, 5: 2, 2.5: 3, 1.25: 3 }

  it('findet nur Bestückungen im Fenster', () => {
    const configs = enumConfigs(20, 22.5, avail)
    expect(configs.length).toBeGreaterThan(0)
    configs.forEach(c => {
      const w = c.reduce((s, p) => s + p.size * p.count, 0)
      expect(w).toBeGreaterThanOrEqual(20)
      expect(w).toBeLessThanOrEqual(22.5)
    })
  })
  it('respektiert maxPlates', () => {
    enumConfigs(20, 22.5, avail, 3).forEach(c =>
      expect(c.reduce((s, p) => s + p.count, 0)).toBeLessThanOrEqual(3)
    )
  })
  it('leere Bestückung nur wenn 0 im Fenster liegt', () => {
    expect(enumConfigs(0, 2.5, avail).some(c => c.length === 0)).toBe(true)
    expect(enumConfigs(5, 7.5, avail).some(c => c.length === 0)).toBe(false)
  })
})

describe('calcWarmupSets Kurzhantel-Deckel', () => {
  const sets = calcWarmupSets(70, 20, 2.5, defaultCounts, 'dumbbell')

  it('kein Satz über der max. einstellbaren Hantel (2 × 32 kg)', () => {
    sets.forEach(s => expect(s.weight).toBeLessThanOrEqual(ADJUSTABLE_DB_MAX * 2))
  })
  it('der 110%-Satz wird gedeckelt', () => {
    expect(sets[4].weight).toBe(ADJUSTABLE_DB_MAX * 2)
  })
  it('Langhantel wird nicht gedeckelt', () => {
    expect(calcWarmupSets(200, 20, 2.5, defaultCounts, 'barbell')[4].weight).toBeGreaterThan(ADJUSTABLE_DB_MAX * 2)
  })
})

describe('calcWarmupSets nutzt die Kette', () => {
  const sets = calcWarmupSets(100, 20, 2.5, defaultCounts, 'barbell')

  it('weight bleibt konsistent zu den Scheiben', () => {
    sets.forEach(s => expect(s.weight).toBe(20 + 2 * s.plates.perSide))
  })
  it('Satz 1 bleibt die leere Stange', () => {
    expect(sets[0].weight).toBe(20)
    expect(sets[0].plates.plates).toEqual([])
  })
  it('kein Satz unter seinem Soll', () => {
    [50, 80, 90, 110].forEach((soll, i) => {
      expect(sets[i + 1].weight).toBeGreaterThanOrEqual(soll)
      expect(sets[i + 1].weight).toBeLessThanOrEqual(soll + 5)
    })
  })
})
