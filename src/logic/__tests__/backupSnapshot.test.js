import { describe, it, expect, vi, beforeEach } from 'vitest'
import { db } from '../../db/database'
import { autoBackup, collectSnapshot, getLocalBackup, restoreLocalBackup } from '../backup'
import { resetFakeDb } from './fakeDb'

vi.mock('../../db/database', async importOriginal => (await import('./fakeDb')).mockDatabase(importOriginal))

const state = async key => (await db.appState.get(key))?.value

beforeEach(async () => {
  resetFakeDb(db)
  await db.exercises.put({ id: 'squat', trainingMax: 100 })
  await db.workoutLogs.put({ id: 1, week: 1, day: 1, completed: true, exercises: [] })
  await db.appState.bulkPut([{ key: 'currentWeek', value: 1 }, { key: 'lastBackupAt', value: null }])
})

describe('Auto-Backup (Fund 3 + 7)', () => {
  it('setzt lastBackupAt NICHT, aber lastLocalSnapshotAt', async () => {
    await autoBackup()
    expect(await state('lastBackupAt')).toBeNull()
    expect(await state('lastLocalSnapshotAt')).toBeTypeOf('number')
  })

  it('Snapshot enthält keine Backup-Buchhaltung — auch nach zwei Läufen nicht verschachtelt', async () => {
    await autoBackup()
    const size1 = JSON.stringify(await getLocalBackup()).length
    await autoBackup()
    const snap = await getLocalBackup()
    const keys = snap.state.map(s => s.key)
    expect(keys).not.toContain('localBackup')
    expect(keys).not.toContain('lastBackupAt')
    expect(keys).not.toContain('lastLocalSnapshotAt')
    expect(JSON.stringify(snap).length).toBe(size1)
    expect((await collectSnapshot()).state.map(s => s.key)).toEqual(['currentWeek'])
  })

  it('restoreLocalBackup stellt einen neuen Snapshot wieder her, Buchhaltung bleibt', async () => {
    await autoBackup()
    const snap = await getLocalBackup()
    await db.exercises.update('squat', { trainingMax: 50 })
    await db.workoutLogs.clear()
    await db.appState.put({ key: 'currentWeek', value: 9 })
    await restoreLocalBackup(snap)
    expect((await db.exercises.get('squat')).trainingMax).toBe(100)
    expect(await db.workoutLogs.toArray()).toHaveLength(1)
    expect(await state('currentWeek')).toBe(1)
    expect(await getLocalBackup()).not.toBeNull()
  })
})
