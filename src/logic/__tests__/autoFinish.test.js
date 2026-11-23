import { describe, it, expect, vi, beforeEach } from 'vitest'
import { db, EXERCISES_SEED } from '../../db/database'
import { createActiveLogWithSelections, completeWorkout } from '../autoregulation'
import {
  shouldAutoFinish, isStaleEmpty, autoFinishEnd, runAutoFinish, setsDone, AUTO_FINISH_MINUTES,
} from '../autoFinish'
import { resetFakeDb } from './fakeDb'

vi.mock('../../db/database', async importOriginal => (await import('./fakeDb')).mockDatabase(importOriginal))

const MIN = 60_000
const T0 = Date.UTC(2026, 10, 20, 17, 0)
const mkLog = (over = {}) => ({
  completed: false, startedAt: T0,
  exercises: [{ exerciseId: 'a', setsCompleted: 3, rirOnLastSet: null }], ...over,
})

describe('shouldAutoFinish (rein)', () => {
  it('Konstante ist 120', () => expect(AUTO_FINISH_MINUTES).toBe(120))
  it('119 min → nein, 120/121 min mit Sätzen → ja', () => {
    expect(shouldAutoFinish(mkLog(), T0 + 119 * MIN)).toBe(false)
    expect(shouldAutoFinish(mkLog(), T0 + 120 * MIN)).toBe(true)
    expect(shouldAutoFinish(mkLog(), T0 + 121 * MIN)).toBe(true)
  })
  it('ohne erledigten Satz → nie (auch nach 10 h)', () => {
    const log = mkLog({ exercises: [{ exerciseId: 'a', setsCompleted: null }, { exerciseId: 'b', setsCompleted: 0 }] })
    expect(setsDone(log)).toBe(0)
    expect(shouldAutoFinish(log, T0 + 600 * MIN)).toBe(false)
    expect(isStaleEmpty(log, T0 + 121 * MIN)).toBe(true)
    expect(isStaleEmpty(log, T0 + 119 * MIN)).toBe(false)
  })
  it('letzter Satz < 15 min her → nein, ≥ 15 min → ja', () => {
    const log = mkLog({ lastSetAt: T0 + 125 * MIN })
    expect(shouldAutoFinish(log, T0 + 135 * MIN)).toBe(false)
    expect(shouldAutoFinish(log, T0 + 140 * MIN)).toBe(true)
  })
  it('abgeschlossene Einheit / ohne startedAt → nein', () => {
    expect(shouldAutoFinish(mkLog({ completed: true }), T0 + 999 * MIN)).toBe(false)
    expect(shouldAutoFinish(mkLog({ startedAt: undefined }), T0 + 999 * MIN)).toBe(false)
  })
  it('Endzeit: letzter Satz, sonst Start + 120 min', () => {
    expect(autoFinishEnd(mkLog({ lastSetAt: T0 + 95 * MIN }))).toBe(T0 + 95 * MIN)
    expect(autoFinishEnd(mkLog())).toBe(T0 + 120 * MIN)
  })
})

describe('runAutoFinish (Integration, fakeDb)', () => {
  beforeEach(async () => {
    resetFakeDb(db)
    await db.exercises.bulkPut(EXERCISES_SEED.map(e => ({ ...e })))
    await db.appState.bulkPut([
      { key: 'program', value: 'gk' }, { key: 'frequency', value: 2 },
      { key: 'currentWeek', value: 18 }, { key: 'currentDay', value: 1 },
    ])
  })
  const tm = async id => (await db.exercises.get(id)).trainingMax
  const open = async (day = 1, week = 18) => {
    const log = await createActiveLogWithSelections(week, day, {}, 'gk')
    await db.workoutLogs.update(log.id, { startedAt: T0 })
    return (await db.workoutLogs.get(log.id))
  }
  /** Erste Übung voll erledigt (RIR +3), Rest unberührt. */
  const doFirst = async (log, extra = {}) => {
    const exercises = log.exercises.map((e, i) =>
      i === 0 ? { ...e, setsCompleted: e.setGoal, rirOnLastSet: e.lastSetRIRTarget + 3 } : e)
    await db.workoutLogs.update(log.id, { exercises, ...extra })
    return exercises[0]
  }

  it('121 min mit Sätzen → abgeschlossen über completeWorkout: TM steigt, nextSlot, autoFinished, Notice', async () => {
    const log = await open()
    const first = await doFirst(log, { lastSetAt: T0 + 80 * MIN })
    const before = await tm(first.exerciseId)
    const done = await runAutoFinish(T0 + 121 * MIN)
    expect(done).toEqual([log.id])
    const after = await db.workoutLogs.get(log.id)
    expect(after.completed).toBe(true)
    expect(after.autoFinished).toBe(true)
    expect(await tm(first.exerciseId)).toBeGreaterThan(before)
    expect(after.exercises[0].newTrainingMax).toBe(await tm(first.exerciseId))
    expect((await db.appState.get('currentDay')).value).toBe(2)
    expect((await db.appState.get('currentWeek')).value).toBe(18)
    expect((await db.appState.get('autoFinishNotice')).value).toMatchObject({ logId: log.id, day: 1, week: 18 })
  })

  it('Endzeit = letzter Satz, nicht „jetzt“; ohne lastSetAt Start + 120 min', async () => {
    const a = await open()
    await doFirst(a, { lastSetAt: T0 + 80 * MIN })
    await runAutoFinish(T0 + 600 * MIN)
    expect((await db.workoutLogs.get(a.id)).endedAt).toBe(T0 + 80 * MIN)

    await db.appState.put({ key: 'currentDay', value: 2 })
    const b = await open(2)
    await doFirst(b) // Alt-Log-Stil: keine lastSetAt
    await runAutoFinish(T0 + 600 * MIN)
    expect((await db.workoutLogs.get(b.id)).endedAt).toBe(T0 + 120 * MIN)
  })

  it('119 min → bleibt offen', async () => {
    const log = await open()
    await doFirst(log)
    expect(await runAutoFinish(T0 + 119 * MIN)).toEqual([])
    expect((await db.workoutLogs.get(log.id)).completed).toBe(false)
  })

  it('121 min ohne Sätze → bleibt offen, kein Vorschub, kein Notice', async () => {
    const log = await open()
    expect(await runAutoFinish(T0 + 121 * MIN)).toEqual([])
    expect((await db.workoutLogs.get(log.id)).completed).toBe(false)
    expect((await db.appState.get('currentDay')).value).toBe(1)
    expect(await db.appState.get('autoFinishNotice')).toBeUndefined()
  })

  it('letzte Satz-Eingabe < 15 min → nicht beenden', async () => {
    const log = await open()
    await doFirst(log, { lastSetAt: T0 + 125 * MIN })
    expect(await runAutoFinish(T0 + 130 * MIN)).toEqual([])
    expect((await db.workoutLogs.get(log.id)).completed).toBe(false)
  })

  it('doppelter / paralleler Aufruf → genau einmal verbucht', async () => {
    const log = await open()
    const first = await doFirst(log)
    const before = await tm(first.exerciseId)
    const [r1, r2] = await Promise.all([runAutoFinish(T0 + 121 * MIN), runAutoFinish(T0 + 121 * MIN)])
    const r3 = await runAutoFinish(T0 + 122 * MIN)
    expect(r1).toEqual([log.id])
    expect(r2).toBe(r1) // paralleler Aufruf teilt sich den Lauf
    expect(r3).toEqual([]) // zweiter Lauf findet nichts mehr
    const tmOnce = await tm(first.exerciseId)
    expect(tmOnce).toBeGreaterThan(before)
    expect((await db.appState.get('currentDay')).value).toBe(2)
  })

  it('manuelles Beenden danach verbucht nicht doppelt (completeWorkout idempotent)', async () => {
    const log = await open()
    const first = await doFirst(log)
    await runAutoFinish(T0 + 121 * MIN)
    const tmAfterAuto = await tm(first.exerciseId)
    const res = await completeWorkout(log.id, 2)
    expect(res.alreadyCompleted).toBe(true)
    expect(await tm(first.exerciseId)).toBe(tmAfterAuto)
    expect((await db.appState.get('currentDay')).value).toBe(2)
  })

  it('Übung mit 0 Sätzen (aber RIR gesetzt) fasst ihren TM nicht an; manuell wäre es −5 %', async () => {
    const log = await open()
    const second = log.exercises[1]
    const exercises = log.exercises.map((e, i) =>
      i === 0 ? { ...e, setsCompleted: e.setGoal, rirOnLastSet: e.lastSetRIRTarget }
      : i === 1 ? { ...e, setsCompleted: 0, rirOnLastSet: 0 } : e)
    await db.workoutLogs.update(log.id, { exercises })
    const before = await tm(second.exerciseId)
    await runAutoFinish(T0 + 121 * MIN)
    expect(await tm(second.exerciseId)).toBe(before)
  })

  it('Reha-Freeze (tmFrozen im Log) greift wie beim manuellen Beenden', async () => {
    const log = await open()
    const exercises = log.exercises.map((e, i) =>
      i === 0 ? { ...e, tmFrozen: true, setsCompleted: e.setGoal, rirOnLastSet: e.lastSetRIRTarget + 3 } : e)
    await db.workoutLogs.update(log.id, { exercises })
    const before = await tm(log.exercises[0].exerciseId)
    await runAutoFinish(T0 + 121 * MIN)
    expect(await tm(log.exercises[0].exerciseId)).toBe(before)
    expect((await db.workoutLogs.get(log.id)).completed).toBe(true)
  })

  it('Pausen-Deload-Zähler tickt wie beim manuellen Beenden', async () => {
    await db.appState.put({ key: 'pauseDeload', value: { factor: 0.9, remainingSessions: 2, startedAt: 1 } })
    const log = await open()
    await doFirst(log)
    await runAutoFinish(T0 + 121 * MIN)
    expect((await db.appState.get('pauseDeload')).value.remainingSessions).toBe(1)
  })

  it('bereits gesetztes endedAt (alles erledigt) bleibt erhalten', async () => {
    const log = await open()
    await doFirst(log, { endedAt: T0 + 70 * MIN })
    await runAutoFinish(T0 + 600 * MIN)
    expect((await db.workoutLogs.get(log.id)).endedAt).toBe(T0 + 70 * MIN)
  })
})
