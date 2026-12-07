import { db, getState, setState } from '../db/database'
import {
  getProtocol, rehabInEffect, applyLoadReduction, changePhase, undoPhaseChange, canReduceLoad, atomic,
  nextReductionFactor, REHAB_KEY, REDUCTION_FACTOR,
} from './rehab'
import { rehabDay, addDays } from './rehabDay'

/**
 * Schmerz-Tracking, Morgenabfrage und Rückstufungs-Vorschlag (6.6, E9 (3), Spec 05/06).
 * Zustand: appState['rehabCheck'] = {
 *   answers: { 'YYYY-MM-DD': { answer: 'better'|'same'|'worse', at } },   // höchstens eine je Reha-Tag
 *   handled: { [suggestionKey]: { choice: 'load'|'phase'|'ack'|'ignore', at } }
 * }
 * Nichts ändert sich automatisch: `applySuggestion` ist der einzige Schreibpfad und wird nur auf Tipp aufgerufen.
 */

export const CHECK_KEY = 'rehabCheck'
export const MORNING_ANSWERS = ['better', 'same', 'worse']
/** Ältere Auslöser lösen kein Banner mehr aus (z. B. nach Backup-Import oder langer Pause). */
export const SUGGESTION_MAX_AGE_DAYS = 3

export const normalizeCheck = c => ({ answers: { ...(c?.answers ?? {}) }, handled: { ...(c?.handled ?? {}) } })
export const loadCheck = async () => normalizeCheck(await getState(CHECK_KEY))

// ─── Schmerz nach der GK-Einheit ───────────────────────────────────────────

/** Schmerz beim Training (0–10) an die Einheit hängen; `exerciseId` = betroffene Übung (optional). */
export async function recordGkPain(logId, value, exerciseId = null, now = Date.now()) {
  if (!(Number.isInteger(value) && value >= 0 && value <= 10)) throw new Error('Schmerzwert muss 0–10 sein')
  const log = await db.workoutLogs.get(logId)
  if (!log) throw new Error('Einheit nicht gefunden')
  await db.workoutLogs.update(logId, { rehabPain: { value, exerciseId, at: now } })
  return value
}

// ─── Ereignisse ────────────────────────────────────────────────────────────

const logTs = l => l.endedAt ?? l.finishedAt ?? Date.parse(l.date)
const logDay = l => rehabDay(logTs(l))

/** Reha-GK-Einheiten (abgeschlossen, mit Reha-Marker) */
const rehabWorkouts = logs => (logs ?? []).filter(l => l?.completed && l.rehab)

/** Reha-Tage, an denen gestern „Last“ lag: GK-Einheit oder Belastungsblock. */
function loadedOn(day, workoutLogs, rehabLogs) {
  return rehabWorkouts(workoutLogs).some(l => logDay(l) === day)
    || (rehabLogs ?? []).some(l => l?.block === 'load' && !l.extra && l.date === day)
}

// ─── Rückstufungs-Vorschlag (Banner, Spec 06) ──────────────────────────────

/**
 * Alle Auslöser (Schmerz > Grenze beim Üben oder „schlechter“ am Morgen), neueste zuerst.
 * { key, source: 'daily'|'load'|'gk'|'morning', day, at, pain?, exerciseId? }
 */
export function painTriggers({ rehab, workoutLogs, rehabLogs, check }) {
  const limit = getProtocol(rehab)?.painLimit ?? 3
  const since = rehab?.phaseStartedAt ?? 0
  const out = []
  for (const l of rehabLogs ?? []) {
    if (!l || (l.block !== 'daily' && l.block !== 'load')) continue
    if (!Number.isFinite(l.painDuring) || l.painDuring <= limit) continue
    const at = l.finishedAt ?? new Date(`${l.date}T12:00:00`).getTime()
    out.push({ key: `${l.block}:${l.id ?? l.date}:${at}`, source: l.block, day: l.date, at, pain: l.painDuring, exerciseId: null })
  }
  for (const l of rehabWorkouts(workoutLogs)) {
    const p = l.rehabPain
    if (!p || !Number.isFinite(p.value) || p.value <= limit) continue
    out.push({ key: `gk:${l.id}:${p.at ?? logTs(l)}`, source: 'gk', day: logDay(l), at: p.at ?? logTs(l), pain: p.value, exerciseId: p.exerciseId ?? null })
  }
  for (const [day, a] of Object.entries(normalizeCheck(check).answers)) {
    if (a?.answer !== 'worse') continue
    out.push({ key: `morning:${day}`, source: 'morning', day, at: a.at ?? new Date(`${day}T08:00:00`).getTime(), pain: null, exerciseId: null })
  }
  return out.filter(t => t.at >= since).sort((a, b) => b.at - a.at)
}

/**
 * C2-M1: Was ändert „Last −10 %“ am geplanten Gewicht? Eine Rechnung für Banner, Toast und Plan: dasselbe
 * `weightOf(exercise, rehab)` (= `planEntry(...).weight`, nach Rundung) einmal mit dem heutigen Stand und einmal
 * mit der nächsten Stufe. `changes` ist nur wahr, wenn das Plangewicht danach wirklich niedriger ist
 * (Kurzhanteln in 5-kg-Schritten, Körpergewicht und Faktor 0 ändern sich nicht).
 * → { weight, newWeight, changes } oder null (Übung unbekannt / kein Gewicht).
 */
export function loadEffect({ exercise, rehab, weightOf, now = Date.now() }) {
  if (!exercise || typeof weightOf !== 'function') return null
  const weight = weightOf(exercise, rehab)
  const next = {
    ...rehab,
    loadReductions: { ...(rehab.loadReductions ?? {}), [exercise.id]: { factor: nextReductionFactor(rehab, exercise.id), since: now } },
  }
  const newWeight = weightOf(exercise, next)
  if (!Number.isFinite(weight) || !Number.isFinite(newWeight)) return null
  return { weight, newWeight, changes: newWeight < weight }
}

/**
 * Offener Rückstufungs-Vorschlag oder null. Nur der jüngste noch nicht bearbeitete Auslöser der letzten
 * `SUGGESTION_MAX_AGE_DAYS` Reha-Tage zählt. Optionen: Phase 1 nur `load` (Last −10 %, nur mit Übungsbezug und echter Gewichtsänderung);
 * ab Phase 2 zusätzlich `phase` (eine Phase zurück). `ignore` ist immer möglich.
 */
export function rehabSuggestion({ program = 'gk', rehab, workoutLogs, rehabLogs, check, now = Date.now(), effectOf = null }) {
  if (!rehabInEffect(program, rehab)) return null
  const handled = normalizeCheck(check).handled
  const today = rehabDay(now)
  const oldest = addDays(today, -SUGGESTION_MAX_AGE_DAYS)
  const trig = painTriggers({ rehab, workoutLogs, rehabLogs, check }).find(t => !handled[t.key] && t.day >= oldest)
  if (!trig) return null
  const phase = rehab.phase ?? 1
  const options = []
  // C-M2: „Last −10 %“ nur, solange die Stufe wirkt (Untergrenze 0,7 des kumulierten Faktors)
  // C2-M1: und nur, wenn sich das Plangewicht nach der Rundung wirklich ändert (`effectOf(exerciseId)` → loadEffect)
  const effect = trig.exerciseId && canReduceLoad(rehab, trig.exerciseId) && effectOf ? effectOf(trig.exerciseId) : null
  const canLoad = !!trig.exerciseId && canReduceLoad(rehab, trig.exerciseId) && (effectOf ? !!effect?.changes : true)
  if (canLoad) options.push('load')
  if (phase >= 2) options.push('phase')
  return {
    ...trig,
    painLimit: getProtocol(rehab)?.painLimit ?? 3,
    phase,
    loadFactor: REDUCTION_FACTOR,
    effect: canLoad ? effect : null,
    // Ohne Übungsbezug (Block, „schlechter am Morgen“) oder Last schon an der Untergrenze: Hinweistext, kein Gewichts-Eingriff
    general: !canLoad,
    options,
  }
}

/**
 * Auf Tipp: 'load' (Last −10 % der Übung ab der nächsten Einheit), 'phase' (eine Phase zurück),
 * 'ack' (nur zur Kenntnis, bei allgemeinem Hinweis), 'ignore' (Ignorieren — bis zur nächsten Einheit).
 * Ohne diesen Aufruf bleibt jeder Zustand unverändert.
 */
const inflight = new Set()
export async function applySuggestion(suggestion, choice, { now = Date.now() } = {}) {
  if (!suggestion) return null
  // Doppeltipp-Schutz: ein Vorschlag wirkt genau einmal (läuft schon / ist schon bearbeitet → null)
  if (inflight.has(suggestion.key)) return null
  inflight.add(suggestion.key)
  try {
    return await atomic(() => applyOnce(suggestion, choice, now)) // K6: lesen → ändern → schreiben atomar
  } finally {
    inflight.delete(suggestion.key)
  }
}

async function applyOnce(suggestion, choice, now) {
  if ((await loadCheck()).handled[suggestion.key]) return null
  let undo = null
  if (choice === 'load') {
    if (!suggestion.exerciseId) throw new Error('Kein Übungsbezug für „Last −10 %“')
    const before = (await getState(REHAB_KEY))?.loadReductions?.[suggestion.exerciseId] ?? null
    await applyLoadReduction(suggestion.exerciseId, now)
    undo = { type: 'load', exerciseId: suggestion.exerciseId, prev: before, since: now }
  } else if (choice === 'phase') {
    const rehab = await getState(REHAB_KEY)
    if ((rehab?.phase ?? 1) < 2) throw new Error('In Phase 1 gibt es keine Phase davor')
    await changePhase((rehab.phase ?? 1) - 1, { now })
    undo = { type: 'phase', changeAt: now }
  } else if (choice !== 'ack' && choice !== 'ignore') {
    throw new Error('Unbekannte Auswahl')
  }
  const check = await loadCheck()
  check.handled[suggestion.key] = { choice, at: now, ...(undo ? { undo } : {}) }
  await setState(CHECK_KEY, check)
  return check
}

/** Zeitfenster für „Rückgängig“ nach „Last −10 %“ / „eine Phase zurück“ (UX Soll 5, gleich lang wie der Toast-Rest). */
export const UNDO_WINDOW_MS = 8000

/**
 * „Rückgängig“ eines Banner-Eintrags (Schlüssel oder Vorschlag): nimmt „Last −10 %“ bzw. „eine Phase
 * zurück“ zurück und macht den Vorschlag wieder offen. Gilt nur innerhalb von 8 s und nur, solange der
 * Zustand noch der des Tipps ist (sonst null, nichts ändert sich). Idempotent: der zweite Aufruf, auch
 * nach einem Doppeltipp, findet den Eintrag nicht mehr → null. Gibt { choice } zurück.
 */
export function undoSuggestion(keyOrSuggestion, { now = Date.now() } = {}) {
  const key = typeof keyOrSuggestion === 'string' ? keyOrSuggestion : keyOrSuggestion?.key
  if (!key) return Promise.resolve(null)
  return atomic(async () => {
    const check = await loadCheck()
    const h = check.handled[key]
    if (!h?.undo || now - h.at > UNDO_WINDOW_MS || now < h.at) return null
    const rehab = await getState(REHAB_KEY)
    if (rehab?.active !== true) return null
    if (h.undo.type === 'load') {
      const cur = rehab.loadReductions?.[h.undo.exerciseId]
      if (!cur || cur.since !== h.undo.since) return null // inzwischen geändert/aufgehoben/Phase gewechselt
      const { [h.undo.exerciseId]: _gone, ...rest } = rehab.loadReductions
      await setState(REHAB_KEY, { ...rehab, loadReductions: h.undo.prev ? { ...rest, [h.undo.exerciseId]: h.undo.prev } : rest })
    } else if (h.undo.type === 'phase') {
      if (rehab.lastChange?.at !== h.undo.changeAt) return null
      await undoPhaseChange()
    } else return null
    delete check.handled[key]
    await setState(CHECK_KEY, check)
    return { choice: h.choice }
  })
}

// ─── Morgenabfrage (Spec 05) ───────────────────────────────────────────────

/**
 * Fragen wir heute Morgen? Genau dann, wenn: Reha aktiv · gestern (Reha-Tag, 04:00-Wechsel) GK-Einheit ODER
 * Belastungsblock · heute noch nicht beantwortet (höchstens eine je Morgen) · KEIN Rückstufungs-Banner offen
 * (Banner hat Vorrang, beide nie gleichzeitig). → { due, reason }
 */
export function morningPoll({ program = 'gk', rehab, workoutLogs, rehabLogs, check, now = Date.now() }) {
  if (!rehabInEffect(program, rehab)) return { due: false, reason: 'inactive' }
  const today = rehabDay(now)
  if (normalizeCheck(check).answers[today]) return { due: false, reason: 'answered' }
  if (rehabSuggestion({ program, rehab, workoutLogs, rehabLogs, check, now })) return { due: false, reason: 'banner' }
  if (!loadedOn(addDays(today, -1), workoutLogs, rehabLogs)) return { due: false, reason: 'no-session' }
  return { due: true, reason: 'due' }
}

/** Antwort besser/gleich/schlechter speichern; zweite Antwort am selben Reha-Tag wird verworfen (null). */
export async function answerMorning(answer, { now = Date.now() } = {}) {
  if (!MORNING_ANSWERS.includes(answer)) throw new Error('Antwort muss besser, gleich oder schlechter sein')
  return atomic(async () => {
    const check = await loadCheck()
    const today = rehabDay(now)
    if (check.answers[today]) return null
    check.answers[today] = { answer, at: now }
    await setState(CHECK_KEY, check)
    return check.answers[today]
  })
}
