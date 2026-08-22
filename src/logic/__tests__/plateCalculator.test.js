import { describe, it, expect } from 'vitest'

import { calcPlatesPerSide, platesToList, nextAchievableWeight } from '../plateCalculator'
import { calcE1RM, sessionE1RM, collectPRs, countPRs, latestE1RM, weeklyE1RMGain, strengthGainPct } from '../e1rm'
import { calcBMR, calcWorkoutCalories } from '../calories'
import { calcWarmupSets } from '../warmup'
import { calculateNewTrainingMax, getSwapCandidates, getDaySlots, getAdjustmentLabel } from '../autoregulation'
import { calcWeight } from '../../db/database'
import { isDumbbell, isEzBar, usesBarbellPlates, effectiveBarWeight, formatWeight } from '../equipment'

describe('plateCalculator', () => {
  it('berechnet korrekt für 100 kg Ziel mit 20 kg Stange (40/S), nutzt große Scheiben', () => {
    // 100 kg Ziel, 20 kg Stange => 40 kg pro Seite
    const r = calcPlatesPerSide(100, 20, { 25: 2, 20: 2, 15: 2, 10: 2, 5: 4, 2.5: 6, 1.25: 6 })
    expect(r.possible).toBe(true)
    expect(r.perSide).toBe(40)
    // 40 = 1x25 + 1x10 + 1x5 (greedy absteigend)
    expect(r.plates).toEqual([{ size: 25, count: 1 }, { size: 15, count: 1 }])
  })

  it('mit fehlenden großen Scheiben wird umgeschichtet, rest stays', () => {
    const r = calcPlatesPerSide(100, 20, { 25: 0, 20: 2, 15: 2, 10: 2 })
    // 40/S, keine 25er. verfügbar/S: 20:1,15:1,10:1 → 20+15=35, rest 5 → impossible (kein 5er)
    expect(r.plates[0].size).toBe(20)
    expect(r.possible).toBe(false)
  })

  it('meldet kranz-able gewicht als impossible', () => {
    // 60 pro Seite mit nur 20er Scheiben und genug Anzahl? 3x20=60 -> möglich wenn genug
    const r = calcPlatesPerSide(142, 20, { 20: 100 })
    // 142-20=122 /2 = 61 pro Seite. 20er Platten: 61/20=3 Stück=60, rest 1 -> impossible
    expect(r.possible).toBe(false)
    expect(r.remainder).toBeCloseTo(1, 5)
  })

  it('unter Stangengewicht => error', () => {
    const r = calcPlatesPerSide(15, 20, {})
    expect(r.possible).toBe(false)
    expect(r.error).toBeDefined()
  })

  it('platesToList expandiert Reihenfolge', () => {
    expect(platesToList([{ size: 25, count: 1 }, { size: 5, count: 2 }])).toEqual([25, 5, 5])
  })

  it('findet exakte nicht-greedy Kombination (Backtracking-Fix)', () => {
    // Inventar {20:1, 15:2} pro Seite: Ziel 30/S → Greedy würde 20+rest10 (possible:false),
    // aber 15+15 ist exakt möglich. Solver muss das finden.
    const r = calcPlatesPerSide(80, 20, { 20: 2, 15: 4 })
    // (80-20)/2 = 30 pro Seite
    expect(r.possible).toBe(true)
    expect(r.remainder).toBe(0)
    const totalPlates = r.plates.reduce((s, p) => s + p.size * p.count, 0)
    expect(totalPlates).toBe(30)
    // bevorzugt 2x15 über 1x20+1x10
    expect(r.plates).toEqual([{ size: 15, count: 2 }])
  })

  it('nextAchievableWeight schlägt machbare Nachbarlast vor', () => {
    // Ziel 84 kg mit 20er Stange → (84-20)/2 = 32/S. Nur 20er/10er/2.5er:
    // 32 = 20+10+2.5? mit counts... hier nicht exact -> Solver springt auf 85 (=32.5/S) od. 80
    const r = nextAchievableWeight(84, 20, { 20: 2, 10: 4, 2.5: 4 }, 2.5)
    expect(r).not.toBeNull()
    const total = r.plates.reduce((s, p) => s + p.size * p.count, 0)
    expect(total).toBe((r.weight - 20) / 2) // exakt machbar
  })
})