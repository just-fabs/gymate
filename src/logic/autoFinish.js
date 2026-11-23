import { db, getState, setState } from '../db/database'
import { completeWorkout, closeTiming } from './autoregulation'
import { currentFrequency } from './program'
import { localDate } from './backup'

/** Eine Einheit, die länger als das läuft (ab `startedAt`), wird automatisch abgeschlossen. */
export const AUTO_FINISH_MINUTES = 120
/** Hat Fabian in den letzten Minuten einen Satz eingetragen, trainiert er noch → nicht beenden. */
export const RECENT_SET_GRACE_MINUTES = 15
/** Prüf-Intervall, solange die App offen ist. */
export const AUTO_FINISH_CHECK_MS = 60_000

const MIN = 60_000

/** Summe erledigter Sätze über alle Übungen (null/undefined zählen 0). */
export function setsDone(log) {
  return (log?.exercises ?? []).reduce((n, e) => n + (e.setsCompleted ?? 0), 0)
}

function overdue(log, now) {
  return !!log && !log.completed && typeof log.startedAt === 'number'
    && now - log.startedAt >= AUTO_FINISH_MINUTES * MIN
}

/**
 * Reine Entscheidung: soll diese offene Einheit jetzt automatisch abgeschlossen werden?
 * Nie bei pausierter Einheit (`pausedAt`). Sonst ja, wenn ≥ 120 min seit Start, ≥ 1 erledigter Satz und in den letzten 15 min kein Satz
 * eingetragen wurde (`lastSetAt`; fehlt es bei Alt-Logs, gilt nur die 120-min-Regel).
 */
export function shouldAutoFinish(log, now = Date.now()) {
  if (!overdue(log, now)) return false
  // Pausiert („Pausieren & später fortsetzen“) ist eine bewusste Handlung → nie automatisch beenden (A3).
  if (log.pausedAt) return false
  if (setsDone(log) < 1) return false
  if (typeof log.lastSetAt === 'number' && now - log.lastSetAt < RECENT_SET_GRACE_MINUTES * MIN) return false
  return true
}

/** Offene Einheit > 120 min ohne einen einzigen Satz: wird NICHT automatisch angefasst, nur gemeldet. */
export function isStaleEmpty(log, now = Date.now()) {
  return overdue(log, now) && setsDone(log) < 1
}

/** Endzeit der Auto-Einheit: letzter Satz, sonst Start + 120 min — nie „jetzt“. */
export function autoFinishEnd(log) {
  const fallback = log.startedAt + AUTO_FINISH_MINUTES * MIN
  return typeof log.lastSetAt === 'number' && log.lastSetAt >= log.startedAt ? log.lastSetAt : fallback
}

/** Aktueller Slot der App: Programm + Woche + Tag. */
export async function currentPosition() {
  return {
    program: (await getState('program')) ?? 'sbs',
    week: await getState('currentWeek'),
    day: await getState('currentDay'),
  }
}

/** Gehört der Log zum aktuellen Slot (Programm/Woche/Tag)? Alt-Logs ohne `program` gelten als 'sbs'. */
export function isCurrentSlot(log, pos) {
  return !!log && (log.program ?? 'sbs') === pos.program && log.week === pos.week && log.day === pos.day
}

/** Offene Einheiten, die NICHT zum aktuellen Slot gehören — nur Dashboard-Hinweis, nie automatisch beendet (A4). */
export function otherOpenLogs(logs, pos) {
  return (logs ?? []).filter(l => !l.completed && !isCurrentSlot(l, pos))
}

/**
 * Verwirft eine alte offene Einheit eines ANDEREN Slots (M3: einzige Aktion dafür). Löscht nur diesen Log;
 * Position (Woche/Tag) und Trainingsmaxima bleiben unberührt. Abgeschlossene oder aktuelle Logs: false.
 */
export async function discardOtherLog(logId) {
  const log = await db.workoutLogs.get(logId)
  if (!log || log.completed || isCurrentSlot(log, await currentPosition())) return false
  await db.workoutLogs.delete(logId)
  return true
}

/**
 * „Fortsetzen“ einer alten leeren Einheit (A5): Startzeit und Datum auf jetzt, Pausen-/Satz-Reste weg —
 * sonst zählt die Dauer ab dem Vortag und das Auto-Ende greift sofort wieder.
 * Nur bei offener Einheit ohne erledigten Satz; liefert true, wenn zurückgesetzt wurde.
 */
export async function restartEmptyLog(logId, now = Date.now()) {
  const log = await db.workoutLogs.get(logId)
  if (!log || log.completed || setsDone(log) > 0) return false
  await db.workoutLogs.update(logId, {
    startedAt: now, date: localDate(new Date(now)),
    pausedAt: null, totalPausedMs: 0, endedAt: null, lastSetAt: null,
  })
  return true
}

let inFlight = null

/**
 * Schließt die fällige offene Einheit des AKTUELLEN Slots über den normalen Pfad `completeWorkout` ab.
 * Idempotent (parallele Aufrufe teilen sich einen Lauf; `completeWorkout` ist atomar + gesperrt und
 * verbucht nie doppelt). Liefert die IDs der abgeschlossenen Logs.
 */
export function runAutoFinish(now = Date.now()) {
  if (!inFlight) {
    inFlight = doRun(now).finally(() => { inFlight = null })
  }
  return inFlight
}

async function doRun(now) {
  const pos = await currentPosition()
  const open = (await db.workoutLogs.toArray()).filter(l => !l.completed && isCurrentSlot(l, pos))
  const finished = []
  for (const candidate of open) {
    // Frisch lesen: zwischen Liste und Abschluss kann Fabian selbst beendet haben.
    const log = await db.workoutLogs.get(candidate.id)
    if (!isCurrentSlot(log, pos) || !shouldAutoFinish(log, now)) continue
    const frequency = await currentFrequency()
    const res = await completeWorkout(log.id, frequency, {
      skipUntouched: true,
      // Letzte Prüfung im Abschluss selbst (frischer Log, in der Transaktion).
      guard: fresh => shouldAutoFinish(fresh, now),
      extra: {
        autoFinished: true,
        // Ein vom „alles erledigt“-Effekt gesetztes endedAt bleibt (completeWorkout respektiert es).
        ...(log.endedAt ? {} : closeTiming(log, autoFinishEnd(log))),
      },
    })
    if (res?.alreadyCompleted || res?.skipped) continue
    await setState('autoFinishNotice', {
      logId: log.id, date: log.date, day: log.day, week: log.week, program: log.program ?? 'sbs',
    })
    finished.push(log.id)
  }
  return finished
}
