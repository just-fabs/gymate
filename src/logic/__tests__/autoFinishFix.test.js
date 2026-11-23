// Fix-Runde PR #8 (A2–A7), Logik-Ebene mit fakeDb (Transaktionen werden dort nur durchgereicht —
// die echte Atomarität prüft completeWorkoutDexie.test.js mit fake-indexeddb).
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { db, EXERCISES_SEED } from '../../db/database'
import { createActiveLogWithSelections, completeWorkout } from '../autoregulation'
import {
  shouldAutoFinish, runAutoFinish, restartEmptyLog, otherOpenLogs, isCurrentSlot, discardOtherLog,
} from '../autoFinish'
import { currentFrequency, resolveFrequency } from '../program'
import { resetFakeDb } from './fakeDb'
import { readFileSync } from 'node:fs'

vi.mock('../../db/database', async importOriginal => (await import('./fakeDb')).mockDatabase(importOriginal))

const MIN = 60_000
const T0 = Date.UTC(2026, 10, 20, 17, 0)
const tm = async id => (await db.exercises.get(id)).trainingMax
const state = async k => (await db.appState.get(k))?.value

async function seed(extra = []) {
  resetFakeDb(db)
  await db.exercises.bulkPut(EXERCISES_SEED.map(e => ({ ...e })))
  await db.appState.bulkPut([
    { key: 'program', value: 'gk' }, { key: 'frequency', value: 2 },
    { key: 'currentWeek', value: 18 }, { key: 'currentDay', value: 1 }, ...extra,
  ])
}
const open = async (week = 18, day = 1, startedAt = T0) => {
  const log = await createActiveLogWithSelections(week, day, {}, 'gk')
  await db.workoutLogs.update(log.id, { startedAt })
  return db.workoutLogs.get(log.id)
}
/** Erste Übung voll erledigt (RIR +3), Rest unberührt. */
const doFirst = async (log, extra = {}) => {
  const exercises = log.exercises.map((e, i) =>
    i === 0 ? { ...e, setsCompleted: e.setGoal, rirOnLastSet: e.lastSetRIRTarget + 3 } : e)
  await db.workoutLogs.update(log.id, { exercises, ...extra })
  return exercises[0]
}

describe('A2 · Sperre auf Modulebene (manuell + Auto-Ende teilen sie)', () => {
  /** Szenario: Pausen-Deload-Zähler 2, Einheit fällig. `runner` startet die konkurrierenden Abschlüsse. */
  async function scenario(runner) {
    await seed([{ key: 'pauseDeload', value: { factor: 0.9, remainingSessions: 2, startedAt: 1 } }])
    // Deload-Faktor würde TM einfrieren → für den TM-Nachweis ohne Deload; Zähler separat unten
    await db.appState.delete('pauseDeload')
    const log = await open()
    const first = await doFirst(log, { lastSetAt: T0 + 80 * MIN })
    const before = await tm(first.exerciseId)
    await runner(log.id)
    return { before, after: await tm(first.exerciseId), id: first.exerciseId, logId: log.id }
  }

  /**
   * Überlappung erzwingen: Übungs-Lesen dauert 10 ms → der zweite Abschluss prüft „completed?“, während
   * der erste noch rechnet (so wie zwei Tabs / Knopf + Tick). Zählt die Abschluss-Schreibvorgänge.
   */
  async function overlapping(runner) {
    const origGet = db.exercises.get.bind(db.exercises)
    const slow = vi.spyOn(db.exercises, 'get').mockImplementation(async k => { await new Promise(r => setTimeout(r, 10)); return origGet(k) })
    const origUpdate = db.workoutLogs.update.bind(db.workoutLogs)
    let completions = 0
    const count = vi.spyOn(db.workoutLogs, 'update').mockImplementation(async (k, patch) => { if (patch?.completed) completions++; return origUpdate(k, patch) })
    try { return { ...(await scenario(runner)), completions: () => completions } } finally { slow.mockRestore(); count.mockRestore() }
  }

  it('parallel Promise.all([completeWorkout, runAutoFinish]) → Abschluss/TM genau einmal', async () => {
    const single = await scenario(id => completeWorkout(id, 2))
    expect(single.after).toBeGreaterThan(single.before)
    const both = await overlapping(id => Promise.all([completeWorkout(id, 2), runAutoFinish(T0 + 121 * MIN)]))
    expect(both.completions()).toBe(1)
    expect(both.after).toBe(single.after) // nicht ein zweites Mal angehoben
  })

  it('parallel Promise.all([runAutoFinish, completeWorkout]) → Abschluss/TM genau einmal', async () => {
    const single = await scenario(id => completeWorkout(id, 2))
    const both = await overlapping(id => Promise.all([runAutoFinish(T0 + 121 * MIN), completeWorkout(id, 2)]))
    expect(both.completions()).toBe(1)
    expect(both.after).toBe(single.after)
  })

  it('zwei gleichzeitige manuelle Abschlüsse → einer verbucht, der andere alreadyCompleted', async () => {
    const single = await scenario(id => completeWorkout(id, 2))
    let results
    const both = await scenario(async id => { results = await Promise.all([completeWorkout(id, 2), completeWorkout(id, 2)]) })
    expect(both.after).toBe(single.after)
    expect(results.filter(r => r.alreadyCompleted)).toHaveLength(1)
  })

  it('parallel: Deload-Zähler tickt nur einmal (2 → 1), Position rückt einmal vor', async () => {
    await seed([{ key: 'pauseDeload', value: { factor: 0.9, remainingSessions: 3, startedAt: 1 } }])
    const log = await open()
    await doFirst(log, { lastSetAt: T0 + 80 * MIN })
    await Promise.all([completeWorkout(log.id, 2), runAutoFinish(T0 + 121 * MIN), completeWorkout(log.id, 2)])
    expect((await state('pauseDeload')).remainingSessions).toBe(2)
    expect(await state('currentDay')).toBe(2)
  })

  it('fehlgeschlagener Abschluss blockiert die Sperre nicht (Nachfolger läuft trotzdem)', async () => {
    await seed()
    const log = await open()
    await doFirst(log)
    const spy = vi.spyOn(db.appState, 'put').mockRejectedValueOnce(new Error('boom'))
    const [a, b] = await Promise.allSettled([completeWorkout(log.id, 2), completeWorkout(log.id, 2)])
    spy.mockRestore()
    expect(a.status).toBe('rejected')
    expect(b.status).toBe('fulfilled')
  })
})

describe('A3 · pausierte Einheiten werden nie automatisch beendet', () => {
  it('rein: pausedAt → false, ohne pausedAt → true', () => {
    const log = { completed: false, startedAt: T0, exercises: [{ setsCompleted: 3 }] }
    expect(shouldAutoFinish({ ...log, pausedAt: T0 + 30 * MIN }, T0 + 180 * MIN)).toBe(false)
    expect(shouldAutoFinish({ ...log, pausedAt: null }, T0 + 180 * MIN)).toBe(true)
  })

  it('Pause nach 30 min, Prüfung nach 180 min → bleibt offen, kein Vorschub; nach Fortsetzen → beendet', async () => {
    await seed()
    const log = await open()
    await doFirst(log, { lastSetAt: T0 + 25 * MIN, pausedAt: T0 + 30 * MIN, totalPausedMs: 0 })
    expect(await runAutoFinish(T0 + 180 * MIN)).toEqual([])
    const after = await db.workoutLogs.get(log.id)
    expect(after.completed).toBe(false)
    expect(after.autoFinished).toBeUndefined()
    expect(await state('currentDay')).toBe(1)
    expect(await state('autoFinishNotice')).toBeUndefined()
    await db.workoutLogs.update(log.id, { pausedAt: null })
    expect(await runAutoFinish(T0 + 181 * MIN)).toEqual([log.id])
  })

  it('Guard im Abschluss: pausiert zwischen Entscheidung und Schreiben → nicht beendet', async () => {
    await seed()
    const log = await open()
    await doFirst(log)
    const res = await completeWorkout(log.id, 2, {
      guard: () => false, // simuliert: frischer Log erfüllt die Auto-Bedingung nicht mehr
    })
    expect(res.skipped).toBe(true)
    expect((await db.workoutLogs.get(log.id)).completed).toBe(false)
    expect(await state('currentDay')).toBe(1)
  })
})

describe('A4 · nur der Log des aktuellen Slots wird automatisch beendet', () => {
  it('alter Log W15T2 + aktueller W18T1 (beide fällig): nur W18T1 beendet, alter Log unverändert, Position vom aktuellen', async () => {
    await seed()
    const old = await open(15, 2)
    await doFirst(old)
    const cur = await open(18, 1)
    await doFirst(cur)
    const oldBefore = await db.workoutLogs.get(old.id)
    const done = await runAutoFinish(T0 + 121 * MIN)
    expect(done).toEqual([cur.id])
    expect(await db.workoutLogs.get(old.id)).toEqual(oldBefore) // unangetastet
    expect((await db.workoutLogs.get(old.id)).completed).toBe(false)
    expect(await state('currentWeek')).toBe(18) // springt NICHT auf W15 zurück
    expect(await state('currentDay')).toBe(2)
    expect((await state('autoFinishNotice')).logId).toBe(cur.id)
  })

  it('nur ein alter fälliger Log, aktueller Slot ohne Log → nichts passiert, Position bleibt', async () => {
    await seed()
    const old = await open(15, 2)
    await doFirst(old)
    expect(await runAutoFinish(T0 + 600 * MIN)).toEqual([])
    expect((await db.workoutLogs.get(old.id)).completed).toBe(false)
    expect(await state('currentWeek')).toBe(18)
    expect(await state('currentDay')).toBe(1)
  })

  it('anderes Programm (ppl-Log, aktuell gk) zählt nicht als aktueller Slot', async () => {
    const pos = { program: 'gk', week: 18, day: 1 }
    const mk = (over = {}) => ({ id: 1, completed: false, week: 18, day: 1, program: 'gk', ...over })
    expect(isCurrentSlot(mk(), pos)).toBe(true)
    expect(isCurrentSlot(mk({ program: 'ppl' }), pos)).toBe(false)
    expect(isCurrentSlot(mk({ program: undefined }), { ...pos, program: 'sbs' })).toBe(true) // Alt-Log = sbs
    expect(otherOpenLogs([mk(), mk({ id: 2, week: 15, day: 2 }), mk({ id: 3, week: 15, day: 2, completed: true })], pos).map(l => l.id)).toEqual([2])
  })
})

describe('A5 · „Fortsetzen“ einer alten leeren Einheit setzt Start und Datum neu', () => {
  it('startedAt = jetzt, date = heute, Pause/endedAt/lastSetAt zurückgesetzt; danach nicht mehr überfällig', async () => {
    await seed()
    const log = await open()
    await db.workoutLogs.update(log.id, { date: '2026-11-20', pausedAt: T0 + MIN, totalPausedMs: 5000, endedAt: T0 + 2 * MIN })
    const now = Date.UTC(2026, 10, 23, 9, 30)
    expect(await restartEmptyLog(log.id, now)).toBe(true)
    const after = await db.workoutLogs.get(log.id)
    expect(after.startedAt).toBe(now)
    expect(after.date).toBe('2026-11-23')
    expect(after.pausedAt).toBeNull()
    expect(after.totalPausedMs).toBe(0)
    expect(after.endedAt).toBeNull()
    // ein Satz danach: nach 2 min nicht fällig (vorher: sofort fällig)
    await doFirst(after, { lastSetAt: now + MIN })
    expect(await runAutoFinish(now + 2 * MIN)).toEqual([])
  })

  it('Einheit MIT Sätzen oder abgeschlossen wird nicht zurückgesetzt', async () => {
    await seed()
    const log = await open()
    await doFirst(log)
    expect(await restartEmptyLog(log.id, T0 + 999 * MIN)).toBe(false)
    expect((await db.workoutLogs.get(log.id)).startedAt).toBe(T0)
  })
})

describe('A6 · manuell vs. Auto bei Übung mit 0 Sätzen + RIR', () => {
  async function zeroSetsScenario() {
    await seed()
    const log = await open()
    const second = log.exercises[1]
    const exercises = log.exercises.map((e, i) =>
      i === 0 ? { ...e, setsCompleted: e.setGoal, rirOnLastSet: e.lastSetRIRTarget }
      : i === 1 ? { ...e, setsCompleted: 0, rirOnLastSet: 0 } : e)
    await db.workoutLogs.update(log.id, { exercises })
    return { log, id: second.exerciseId, before: await tm(second.exerciseId) }
  }

  it('manuelles Beenden: 0 Sätze + RIR → TM −5 %', async () => {
    const { log, id, before } = await zeroSetsScenario()
    await completeWorkout(log.id, 2)
    expect(await tm(id)).toBeCloseTo(before * 0.95, 5)
  })

  it('Auto-Ende: 0 Sätze + RIR → TM unverändert', async () => {
    const { log, id, before } = await zeroSetsScenario()
    await runAutoFinish(T0 + 121 * MIN)
    expect((await db.workoutLogs.get(log.id)).completed).toBe(true)
    expect(await tm(id)).toBe(before)
  })
})

describe('A7 / K3 · Frequenz-Default aus gemeinsamer Quelle', () => {
  beforeEach(() => seed())
  it('GK ohne gespeicherte Frequenz → 2 (nicht 3)', async () => {
    await db.appState.delete('frequency')
    expect(await currentFrequency()).toBe(2)
  })
  it('PPL ohne/mit ungültiger Frequenz → 3', async () => {
    await db.appState.put({ key: 'program', value: 'ppl' })
    await db.appState.put({ key: 'frequency', value: 2 })
    expect(await currentFrequency()).toBe(3)
  })
  it('gültig gespeicherter Wert bleibt; resolveFrequency rein', async () => {
    await db.appState.put({ key: 'program', value: 'sbs' })
    await db.appState.put({ key: 'frequency', value: 3 })
    expect(await currentFrequency()).toBe(3)
    expect(resolveFrequency(undefined, [2])).toBe(2)
    expect(resolveFrequency(4, [2, 3])).toBe(3)
    expect(resolveFrequency(2, [2, 3])).toBe(2)
  })
  it('Auto-Ende nutzt sie: GK ohne gespeicherte Frequenz springt 1 → 2 (nicht über 3 hinaus)', async () => {
    await db.appState.delete('frequency')
    const log = await open(18, 2) // Tag 2 = letzter GK-Tag → nextSlot muss auf Woche 19 / Tag 1
    await db.appState.put({ key: 'currentDay', value: 2 })
    await doFirst(log)
    await runAutoFinish(T0 + 121 * MIN)
    expect(await state('currentDay')).toBe(1)
    expect(await state('currentWeek')).toBe(19)
  })
})

describe('M3 · alte offene Einheit eines anderen Slots: nur Verwerfen, nie Position zurücksetzen (Probe P4)', () => {
  it('W18T1 + offene W15T2 mit 1 Satz: Position bleibt, alter Log unverändert/offen bis Verwerfen, danach nur er weg, TMs gleich', async () => {
    await seed()
    const old = await open(15, 2)
    await doFirst(old)
    const oldBefore = await db.workoutLogs.get(old.id)
    const tmsBefore = (await db.exercises.toArray()).map(e => [e.id, e.trainingMax])

    // „Tick“ lange nach dem Start: alter Slot ≠ aktueller Slot → kein Auto-Abschluss, keine Positionsänderung
    expect(await runAutoFinish(T0 + 600 * MIN)).toEqual([])
    expect(await db.workoutLogs.get(old.id)).toEqual(oldBefore)
    expect(await state('currentWeek')).toBe(18)
    expect(await state('currentDay')).toBe(1)

    // aktueller Slot unangetastet: Verwerfen des aktuellen Logs wird abgelehnt
    const cur = await open(18, 1)
    expect(await discardOtherLog(cur.id)).toBe(false)
    expect(await db.workoutLogs.get(cur.id)).toBeTruthy()

    expect(await discardOtherLog(old.id)).toBe(true)
    expect(await db.workoutLogs.get(old.id)).toBeUndefined()
    expect(await db.workoutLogs.get(cur.id)).toBeTruthy()
    expect(await state('currentWeek')).toBe(18)
    expect(await state('currentDay')).toBe(1)
    expect((await db.exercises.toArray()).map(e => [e.id, e.trainingMax])).toEqual(tmsBefore)
  })

  it('UI bietet für andere Slots kein „Fortsetzen“/Positionssetzen (Quell-Guard auf AutoFinishNotices)', () => {
    const src = readFileSync(new URL('../../components/AutoFinishNotices.jsx', import.meta.url), 'utf8')
    const others = src.slice(src.indexOf('others?.logs'))
    expect(src).not.toMatch(/resumeOther|setState\(\s*'current(Week|Day)'/)
    expect(others).not.toMatch(/Fortsetzen|restartEmptyLog|setState/)
    expect(others).toMatch(/discardOtherLog/)
  })
})
