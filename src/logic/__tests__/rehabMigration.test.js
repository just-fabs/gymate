// Echte Dexie-Migration v2 → v3 (fake-indexeddb): bestehende Daten bleiben, rehabLogs kommt dazu.
import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { describe, it, expect } from 'vitest'

describe('Dexie-Schema v3 (rehabLogs)', () => {
  it('v2-Datenbank mit Daten wird ohne Verlust auf v3 gehoben', async () => {
    const old = new Dexie('SBSLinearProgression')
    old.version(1).stores({ exercises: 'id, type, mainLift', workoutLogs: '++id, week, day, date, completed', appState: 'key' })
    old.version(2).stores({ exercises: 'id, type, mainLift', workoutLogs: '++id, week, day, date, completed, [week+day]', appState: 'key' })
    await old.open()
    expect(old.verno).toBe(2)
    await old.table('exercises').put({ id: 'squat', name: 'Squat', type: 'main', trainingMax: 123 })
    await old.table('workoutLogs').add({ week: 18, day: 1, date: '2026-11-20', completed: true, exercises: [] })
    await old.table('appState').put({ key: 'program', value: 'gk' })
    expect(old.tables.map(t => t.name)).not.toContain('rehabLogs')
    old.close()

    const { db } = await import('../../db/database')
    await db.open()
    expect(db.verno).toBe(3)
    expect(db.tables.map(t => t.name).sort()).toEqual(['appState', 'exercises', 'rehabLogs', 'workoutLogs'])
    // alte Daten unverändert
    expect((await db.exercises.get('squat')).trainingMax).toBe(123)
    expect(await db.workoutLogs.count()).toBe(1)
    expect((await db.workoutLogs.where('[week+day]').equals([18, 1]).first()).date).toBe('2026-11-20')
    expect((await db.appState.get('program')).value).toBe('gk')
    // neue Tabelle funktioniert, Index auf date
    expect(await db.rehabLogs.count()).toBe(0)
    await db.rehabLogs.bulkAdd([
      { block: 'daily', date: '2026-11-22', status: 'done', items: [] },
      { block: 'daily', date: '2026-11-23', status: 'partial', items: [] },
    ])
    expect((await db.rehabLogs.where('date').equals('2026-11-23').toArray())).toHaveLength(1)
    db.close()
  })
})
