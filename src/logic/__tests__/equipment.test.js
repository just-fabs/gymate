import { describe, it, expect } from 'vitest'
import {
  dumbbellPerHand,
  dumbbellTotal,
  formatWeight,
  effectiveBarWeight,
  EZ_BAR_WEIGHT,
  ADJUSTABLE_DB_MAX,
  ADJUSTABLE_DB_STEP,
} from '../equipment'

describe('dumbbellPerHand — verstellbare Hanteln (2,5er-Raster, max 30)', () => {
  it('Gesamtgewicht auf dem Raster bleibt unverändert', () => {
    expect(dumbbellPerHand(15)).toBe(7.5)
    expect(dumbbellPerHand(30)).toBe(15)
    expect(dumbbellPerHand(5)).toBe(2.5)
  })
  it('Zwischenwerte werden auf die nächste Raste AUFgerundet', () => {
    expect(dumbbellPerHand(13)).toBe(7.5)   // 6,5 -> 7,5
    expect(dumbbellPerHand(12.5)).toBe(7.5) // 6,25 -> 7,5 (nicht kaufmännisch abgerundet)
    expect(dumbbellPerHand(17.5)).toBe(10)  // 8,75 -> 10
  })
  it('0 bleibt 0 (Körpergewicht / kein Zusatz)', () => {
    expect(dumbbellPerHand(0)).toBe(0)
  })
  it('deckelt beim Maximum der Hantel', () => {
    expect(dumbbellPerHand(200)).toBe(ADJUSTABLE_DB_MAX)
    expect(dumbbellTotal(200)).toBe(60)
  })
  it('jedes Ergebnis liegt auf dem 2,5er-Raster (bzw. beim Maximum) und nie unter dem Bedarf', () => {
    for (let total = 0; total <= 80; total += 1.25) {
      const perHand = dumbbellPerHand(total)
      const onGrid = Math.abs(perHand / ADJUSTABLE_DB_STEP - Math.round(perHand / ADJUSTABLE_DB_STEP)) < 1e-9
      expect(onGrid || perHand === ADJUSTABLE_DB_MAX).toBe(true)
      // aufgerundet: nie leichter als gefordert, außer der Deckel greift
      expect(perHand >= total / 2 || perHand === ADJUSTABLE_DB_MAX).toBe(true)
    }
  })
  it('dumbbellTotal ist immer das Doppelte pro Hantel (5er-Raster gesamt)', () => {
    expect(dumbbellTotal(13)).toBe(15)
    expect(dumbbellTotal(15)).toBe(15)
  })
})

describe('effectiveBarWeight — Stangenwahl pro Übung', () => {
  it('Übungs-Override schlägt die globale Einstellung', () => {
    expect(effectiveBarWeight({ barWeight: 5 }, 20)).toBe(5)
  })
  it('SZ-Stange gewinnt auch gegen einen Override', () => {
    expect(effectiveBarWeight({ equipment: 'ezbar', barWeight: 5 }, 20)).toBe(EZ_BAR_WEIGHT)
  })
  it('ohne Override die globale Stange (auch bei Altbeständen ohne Feld)', () => {
    expect(effectiveBarWeight({}, 20)).toBe(20)
    expect(effectiveBarWeight(undefined, 15)).toBe(15)
  })
})

describe('formatWeight — Kurzhantel-Anzeige', () => {
  const db = { equipment: 'dumbbell' }
  it('zeigt gerasteten Wert pro Hantel', () => {
    expect(formatWeight(db, dumbbellTotal(13))).toBe('7.5 kg/Hantel')
    expect(formatWeight(db, dumbbellTotal(30))).toBe('15 kg/Hantel')
  })
  it('Langhantel unverändert', () => {
    expect(formatWeight({ equipment: 'barbell' }, 60)).toBe('60 kg')
  })
  it('Körpergewicht', () => {
    expect(formatWeight({ equipment: 'bodyweight' }, 0)).toBe('Körpergewicht')
    expect(formatWeight({ equipment: 'bodyweight' }, 5)).toBe('KG + 5 kg')
  })
})
