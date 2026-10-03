import { describe, it, expect, vi, beforeEach } from 'vitest'
import { db, EXERCISES_SEED } from '../../db/database'
import { sbsDayCount, allowedFrequencies, normalizeSchedule } from '../program'
import { resetFakeDb } from './fakeDb'

vi.mock('../../db/database', async importOriginal => (await import('./fakeDb')).mockDatabase(importOriginal))

const state = async key => (await db.appState.get(key))?.value

beforeEach(async () => {
  resetFakeDb(db)
  await db.exercises.bulkPut(EXERCISES_SEED)
})

describe('Frequenz aus belegten Tagen (Fund 1)', () => {
  it('Seed belegt Tag 1–3 → nur 3× wählbar', () => {
    expect(sbsDayCount(EXERCISES_SEED)).toBe(3)
    expect(allowedFrequencies(EXERCISES_SEED, 'sbs')).toEqual([3])
  })
  it('kommt Inhalt für Tag 4 dazu, erscheint 4× automatisch', () => {
    const extra = [...EXERCISES_SEED, { id: 'x', type: 'main', dayAssignment: [4] }]
    expect(allowedFrequencies(extra, 'sbs')).toEqual([3, 4])
  })
  it('Tausch-Optionen belegen keinen Tag', () => {
    const extra = [...EXERCISES_SEED, { id: 'x', type: 'accessory', isSwapOption: true, dayAssignment: [4] }]
    expect(allowedFrequencies(extra, 'sbs')).toEqual([3])
  })
  it('PPL kennt nur 3', () => {
    expect(allowedFrequencies(EXERCISES_SEED, 'ppl')).toEqual([3])
  })
})

describe('normalizeSchedule — Klemmung + Selbstheilung', () => {
  it('Herabsetzen der Frequenz klemmt currentDay', async () => {
    const extra = { id: 'x', type: 'main', dayAssignment: [4] }
    await db.exercises.put(extra)
    await db.appState.bulkPut([{ key: 'frequency', value: 3 }, { key: 'currentDay', value: 4 }])
    expect(await normalizeSchedule()).toBe(3)
    expect(await state('currentDay')).toBe(3)
  })
  it('hängender Altbestand (Frequenz 4, Tag 4, Tag 4 leer) heilt beim Laden', async () => {
    await db.appState.bulkPut([
      { key: 'program', value: 'sbs' }, { key: 'frequency', value: 4 }, { key: 'currentDay', value: 4 },
    ])
    expect(await normalizeSchedule()).toBe(3)
    expect(await state('frequency')).toBe(3)
    expect(await state('currentDay')).toBe(3)
  })
  it('gültiger Stand bleibt unverändert', async () => {
    await db.appState.bulkPut([{ key: 'frequency', value: 3 }, { key: 'currentDay', value: 2 }])
    await normalizeSchedule()
    expect(await state('currentDay')).toBe(2)
  })
})
