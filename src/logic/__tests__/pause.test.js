import { describe, it, expect } from 'vitest'
import { pausePresets, beep, primeAudio } from '../pause'
import { DEFAULT_PAUSE_DURATIONS } from '../../db/database'

describe('pausePresets — immer drei verschiedene Zeiten', () => {
  it('dedupliziert identische Typ-Dauern und füllt auf', () => {
    const presets = pausePresets({ main: 90, variation: 90, accessory: 90 })
    expect(presets).toHaveLength(3)
    expect(new Set(presets).size).toBe(3)
    expect(presets).toContain(90)
  })
  it('ohne Konfiguration die drei kleinsten Fallbacks', () => {
    expect(pausePresets(undefined)).toEqual([60, 90, 120])
    expect(pausePresets({})).toEqual([60, 90, 120])
  })
  it('sortiert aufsteigend und ignoriert 0/negativ', () => {
    expect(pausePresets({ main: 180, variation: 60, accessory: 120 })).toEqual([60, 120, 180])
    expect(pausePresets({ main: 0, variation: -5, accessory: 150 })).toEqual([60, 90, 150])
  })
  it('die Seed-Defaults geben bereits drei verschiedene Werte', () => {
    expect(pausePresets(DEFAULT_PAUSE_DURATIONS)).toEqual([60, 120, 180])
  })
})

describe('beep — Audio darf das Training nie killen', () => {
  it('ohne primeAudio/ohne window: false statt Absturz', () => {
    expect(primeAudio()).toBe(false)
    expect(beep()).toBe(false)
  })
})
