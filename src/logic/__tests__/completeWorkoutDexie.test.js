// Echte Dexie-Transaktion (fake-indexeddb, devDependency) — NICHT der Durchreich-Fake aus fakeDb.js.
import 'fake-indexeddb/auto'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { db, EXERCISES_SEED } from '../../db/database'
import { createActiveLogWithSelections, completeWorkout } from '../autoregulation'
import { runAutoFinish } from '../autoFinish'

const MIN = 60_000
const T0 = Date.UTC(2026, 10, 20, 17, 0)
const tm = async id => (await db.exercises.get(id)).trainingMax

async function setup() {
  await Promise.all([db.exercises.clear(), db.workoutLogs.clear(), db.appState.clear()])
  await db.exercises.bulkPut(EXERCISES_SEED.map(e => ({ ...e })))
  await db.appState.bulkPut([
    { key: 'program', value: 'gk' }, { key: 'frequency', value: 2 },
    { key: 'currentWeek', value: 18 }, { key: 'currentDay', value: 1 },
  ])
  const log = await createActiveLogWithSelections(18, 1, {}, 'gk')
  const exercises = log.exercises.map((e, i) =>
    i === 0 ? { ...e, setsCompleted: e.setGoal, rirOnLastSet: e.lastSetRIRTarget + 3 } : e)
  await db.workoutLogs.update(log.id, { exercises, startedAt: T0, lastSetAt: T0 + 80 * MIN })
  return { logId: log.id, exId: exercises[0].exerciseId }
}

describe('completeWorkout mit echter Dexie-Transaktion (fake-indexeddb)', () => {
  beforeEach(async () => { await db.open() })

  it('Abschluss funktioniert in der Transaktion (TM, Log, Position)', async () => {
    const { logId, exId } = await setup()
    const before = await tm(exId)
    const res = await completeWorkout(logId, 2)
    expect(res).toMatchObject({ nextWeek: 18, nextDay: 2 })
    expect(await tm(exId)).toBeGreaterThan(before)
    expect((await db.workoutLogs.get(logId)).completed).toBe(true)
  })

  it('parallel Promise.all([completeWorkout, runAutoFinish]) → TM genau einmal', async () => {
    const a = await setup()
    await completeWorkout(a.logId, 2)
    const once = await tm(a.exId)

    const b = await setup()
    await Promise.all([completeWorkout(b.logId, 2), runAutoFinish(T0 + 121 * MIN)])
    expect(await tm(b.exId)).toBe(once)
    expect((await db.appState.get('currentDay')).value).toBe(2)
  })

  it('Abbruch mitten im Schreiben → Rollback: kein TM, Log offen, Position unverändert', async () => {
    const { logId, exId } = await setup()
    const before = await tm(exId)
    // Position wird als LETZTES geschrieben (nach TM + Log) → Fehler dort muss alles zurückdrehen
    const orig = db.appState.put.bind(db.appState)
    const spy = vi.spyOn(db.appState, 'put').mockImplementation(async obj => {
      if (obj.key === 'currentDay') throw new Error('Schreibfehler')
      return orig(obj)
    })
    await expect(completeWorkout(logId, 2)).rejects.toThrow('Schreibfehler')
    spy.mockRestore()
    expect(await tm(exId)).toBe(before)
    expect((await db.workoutLogs.get(logId)).completed).toBeFalsy()
    expect((await db.appState.get('currentDay')).value).toBe(1)
    // und der Folgeversuch geht durch
    await completeWorkout(logId, 2)
    expect((await db.workoutLogs.get(logId)).completed).toBe(true)
  })
})
