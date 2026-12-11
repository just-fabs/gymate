import { describe, it, expect, vi, beforeEach } from 'vitest'
import { db } from '../../db/database'
import { resetFakeDb } from './fakeDb'
import {
  collectSnapshot, autoBackup, getLocalBackup, restoreLocalBackup, parseBackup, applyImport, resetProgress,
} from '../backup'

vi.mock('../../db/database', async importOriginal => (await import('./fakeDb')).mockDatabase(importOriginal))

const state = async key => (await db.appState.get(key))?.value
const REHAB_LOGS = [
  { id: 1, block: 'daily', date: '2026-11-22', status: 'done', painDuring: 2, items: [{ id: 'rehab_iso_biceps', status: 'done', doneSets: 5 }] },
  { id: 2, block: 'daily', date: '2026-11-23', status: 'partial', painDuring: null, items: [] },
]
const PREFS = { seenIntro: { rehab_iso_biceps: true }, holdSec: { rehab_iso_er_ir: 15 }, tempoSec: 4, tipsShown: 1, rotationRaisedOn: '2026-11-23' }

async function seed() {
  resetFakeDb(db)
  await db.exercises.bulkPut([{ id: 'squat', name: 'Squat', trainingMax: 100 }])
  await db.workoutLogs.put({ id: 1, week: 1, day: 1, completed: true, exercises: [] })
  await db.rehabLogs.bulkPut(REHAB_LOGS)
  await db.appState.bulkPut([
    { key: 'currentWeek', value: 3 },
    { key: 'rehab', value: { active: true, phase: 1 } },
    { key: 'rehabPrefs', value: PREFS },
    { key: 'rehabSession', value: { date: '2026-11-23', idx: 4 } },
  ])
}

beforeEach(seed)

describe('Backup enthält Reha täglich', () => {
  it('Snapshot: rehabLogs + rehabPrefs, aber NICHT der Fortsetzungs-Stand', async () => {
    const snap = await collectSnapshot()
    expect(snap.rehabLogs).toEqual(REHAB_LOGS)
    expect(snap.state.find(s => s.key === 'rehabPrefs').value).toEqual(PREFS)
    expect(snap.state.map(s => s.key)).not.toContain('rehabSession')
  })

  it('Roundtrip Export → JSON → Import in leere App stellt alles wieder her', async () => {
    const json = JSON.parse(JSON.stringify(await collectSnapshot()))
    resetFakeDb(db)
    await applyImport(parseBackup(json))
    expect(await db.rehabLogs.toArray()).toEqual(REHAB_LOGS)
    expect(await state('rehabPrefs')).toEqual(PREFS)
    // Der Altstand `rehab` aus dem Backup kommt als Therapie `biceps_lhb` an (Migration), der alte Schlüssel ist weg
    expect((await state('rehabTherapies')).biceps_lhb).toMatchObject({ active: true, phase: 1, protocol: 'biceps_lhb' })
    expect(await state('rehab')).toBeUndefined()
    expect(await db.workoutLogs.count()).toBe(1)
    expect(await state('rehabSession')).toBeUndefined()
  })

  it('Import ersetzt vorhandene Reha-Logs/-Prefs/-Session (kein Mischbestand)', async () => {
    const json = JSON.parse(JSON.stringify(await collectSnapshot()))
    await db.rehabLogs.put({ id: 9, block: 'daily', date: '2026-12-01', status: 'done', items: [] })
    await db.appState.put({ key: 'rehabSession', value: { date: 'heute' } })
    await applyImport(parseBackup(json))
    expect((await db.rehabLogs.toArray()).map(l => l.id)).toEqual([1, 2])
    expect(await state('rehabSession')).toBeUndefined()
  })

  it('alter Backup-Import (ohne rehabLogs/rehabPrefs) ist gültig und leert die Reha-Daten', async () => {
    const old = {
      exercises: [{ id: 'squat', name: 'Squat', trainingMax: 90 }],
      logs: [{ id: 5, week: 2, day: 1, exercises: [] }],
      state: [{ key: 'currentWeek', value: 7 }],
      exportDate: '2026-11-01T00:00:00.000Z',
    }
    const parsed = parseBackup(old)
    expect(parsed.rehabLogs).toEqual([])
    await applyImport(parsed)
    expect(await db.rehabLogs.count()).toBe(0)
    expect(await state('rehabPrefs')).toBeUndefined()
    expect((await db.exercises.get('squat')).trainingMax).toBe(90)
    expect(await state('currentWeek')).toBe(7)
  })

  it('kaputte rehabLogs im Backup werden abgelehnt, bevor etwas angefasst wird', async () => {
    const snap = JSON.parse(JSON.stringify(await collectSnapshot()))
    snap.rehabLogs = [{ date: 5 }]
    expect(() => parseBackup(snap)).toThrow('Ungültiges Backup-Format')
    snap.rehabLogs = 'kaputt'
    expect(() => parseBackup(snap)).toThrow('Ungültiges Backup-Format')
  })

  it('Auto-Snapshot enthält Reha-Logs; Wiederherstellen bringt sie zurück', async () => {
    await autoBackup()
    const snap = await getLocalBackup()
    expect(snap.rehabLogs).toHaveLength(2)
    await db.rehabLogs.clear()
    await db.appState.delete('rehabPrefs')
    await restoreLocalBackup(snap)
    expect(await db.rehabLogs.toArray()).toEqual(REHAB_LOGS)
    expect(await state('rehabPrefs')).toEqual(PREFS)
    expect(await state('rehabSession')).toBeUndefined()
  })

  it('Wiederherstellen eines Alt-Snapshots ohne Reha-Daten lässt keine veralteten Reha-Daten stehen', async () => {
    const snap = { exercises: [{ id: 'squat', name: 'S' }], logs: [], state: [{ key: 'currentWeek', value: 1 }] }
    await restoreLocalBackup(snap)
    expect(await db.rehabLogs.count()).toBe(0)
    expect(await state('rehabPrefs')).toBeUndefined()
    expect(await state('rehabTherapies')).toBeUndefined()
  })
})

describe('Reset', () => {
  it('„Fortschritt zurücksetzen“ löscht rehabLogs, rehabPrefs und den Fortsetzungs-Stand', async () => {
    await resetProgress()
    expect(await db.rehabLogs.count()).toBe(0)
    expect(await state('rehabPrefs')).toBeUndefined()
    expect(await state('rehabSession')).toBeUndefined()
    expect(await state('rehabTherapies')).toBeUndefined()
  })
})
