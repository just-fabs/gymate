import { describe, it, expect, vi, beforeEach } from 'vitest'
import { db } from '../../db/database'
import { resetFakeDb } from './fakeDb'
import {
  collectSnapshot, autoBackup, getLocalBackup, restoreLocalBackup, parseBackup, applyImport, resetProgress,
} from '../backup'

vi.mock('../../db/database', async importOriginal => (await import('./fakeDb')).mockDatabase(importOriginal))

const state = async key => (await db.appState.get(key))?.value
const REHAB = {
  active: true, protocol: 'biceps_lhb', phase: 2, side: 'left', startedAt: 1000, phaseStartedAt: 2000,
  frozenTMs: { bench_press: 100 }, criteria: { p2_ecc_curl: true },
  loadReductions: { deadlift: { factor: 0.9, since: 3000 } },
  lastChange: { from: 1, to: 2, at: 2000, prev: { phaseStartedAt: 1000, criteria: { a: true }, loadReductions: {} } },
}
const THER = { biceps_lhb: { ...REHAB, activatedAt: 1000 } }
const CHECK = { answers: { '2026-12-09': { answer: 'worse', at: 5 } }, handled: { 'gk:1:7': { choice: 'load', at: 9 } } }
const MAINT = { active: true, since: 4000, recommendedUntil: '2027-02-22' }
const LOAD_LOG = {
  id: 7, block: 'load', date: '2026-12-08', status: 'done', finishedAt: 123, painDuring: 2,
  items: [{ id: 'rehab_eccentric_curl', status: 'done', doneSets: 3, weightKg: 6 }],
}
const GK_LOG = { id: 1, week: 1, day: 1, completed: true, exercises: [], rehabPain: { value: 5, exerciseId: 'deadlift', at: 1 } }

async function seed() {
  resetFakeDb(db)
  await db.exercises.put({ id: 'squat', name: 'Squat', trainingMax: 100 })
  await db.workoutLogs.put(GK_LOG)
  await db.rehabLogs.put(LOAD_LOG)
  await db.appState.bulkPut([
    { key: 'rehabTherapies', value: THER }, { key: 'rehabCheck', value: CHECK }, { key: 'rehabMaintenance', value: MAINT },
  ])
}
beforeEach(seed)

describe('Inkrement C: Backup, Auto-Snapshot, Import, Reset', () => {
  it('Rundreise Export → JSON → Import in leere App: Reha-Zustand, Check, Erhalt, Belastungs-Log, GK-Schmerz', async () => {
    const json = JSON.parse(JSON.stringify(await collectSnapshot()))
    resetFakeDb(db)
    await applyImport(parseBackup(json))
    expect(await state('rehabTherapies')).toEqual(THER)
    expect(await state('rehabCheck')).toEqual(CHECK)
    expect(await state('rehabMaintenance')).toEqual(MAINT)
    expect(await db.rehabLogs.toArray()).toEqual([LOAD_LOG])
    expect((await db.workoutLogs.get(1)).rehabPain).toEqual(GK_LOG.rehabPain)
  })

  it('Auto-Snapshot enthält die neuen Keys; Wiederherstellen bringt sie zurück', async () => {
    await autoBackup()
    const snap = await getLocalBackup()
    expect(snap.state.map(s => s.key)).toEqual(expect.arrayContaining(['rehabTherapies', 'rehabCheck', 'rehabMaintenance']))
    await db.appState.bulkDelete(['rehabTherapies', 'rehabCheck', 'rehabMaintenance'])
    await restoreLocalBackup(snap)
    expect(await state('rehabCheck')).toEqual(CHECK)
    expect(await state('rehabMaintenance')).toEqual(MAINT)
    expect((await state('rehabTherapies')).biceps_lhb.criteria).toEqual(REHAB.criteria)
  })

  it('Alt-Backup (Schritt B, ohne neue Felder) bleibt importierbar; keine Reste neuer Zustände', async () => {
    const old = {
      exercises: [{ id: 'squat', name: 'Squat', trainingMax: 90 }], logs: [],
      state: [{ key: 'rehab', value: { active: true, protocol: 'biceps_lhb', phase: 1, side: 'right', startedAt: 1, phaseStartedAt: 1, frozenTMs: {} } }],
      rehabLogs: [{ id: 1, block: 'daily', date: '2026-11-23', status: 'done', items: [] }],
    }
    await applyImport(parseBackup(old))
    expect(await state('rehabCheck')).toBeUndefined()
    expect(await state('rehabMaintenance')).toBeUndefined()
    expect((await state('rehabTherapies')).biceps_lhb.criteria).toBeUndefined()
    expect(await state('rehab')).toBeUndefined()
    expect(await db.rehabLogs.count()).toBe(1)
  })

  it('Wiederherstellen eines Alt-Snapshots löscht veralteten Check-/Erhalt-Zustand', async () => {
    await restoreLocalBackup({ exercises: [{ id: 'squat', name: 'S' }], logs: [], state: [{ key: 'currentWeek', value: 1 }] })
    expect(await state('rehabCheck')).toBeUndefined()
    expect(await state('rehabMaintenance')).toBeUndefined()
    expect(await state('rehabTherapies')).toBeUndefined()
  })

  it('Reset „Fortschritt zurücksetzen“ entfernt Check, Erhalt und Reha-Zustand', async () => {
    await resetProgress()
    for (const k of ['rehab', 'rehabTherapies', 'rehabCheck', 'rehabMaintenance']) expect(await state(k), k).toBeUndefined()
    expect(await db.rehabLogs.count()).toBe(0)
  })
})
