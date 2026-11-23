/**
 * Reha täglich — reine Auswertung über `rehabLogs` (Schritt B). Serie, Wochenpunkte und
 * Steigerung werden BERECHNET, nie gespeichert (ändert sich ein Schmerzwert nachträglich,
 * stimmt alles ohne Nachpflege). Kein DB-Zugriff; Reha-Logs fließen nirgends in TM, e1RM,
 * Tonnage oder Fortschritts-Charts (die lesen nur `workoutLogs`).
 */
import { DAY_CHANGE_HOUR } from './rehabBlock'

const pad = n => String(n).padStart(2, '0')
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

/** Reha-Tag eines Zeitpunkts: vor 04:00 gilt noch der Vortag. */
export function rehabDay(ts = Date.now()) {
  // Auf der Wanduhr rechnen, nicht „4 Stunden Realzeit abziehen“: an den Zeitumstellungs-Sonntagen
  // (28.03.2027, 31.10.2027 …) wäre der Wechsel sonst um 05:00 bzw. 03:00 (E13-2, B2/S1).
  const d = new Date(ts)
  if (d.getHours() < DAY_CHANGE_HOUR) d.setDate(d.getDate() - 1)
  return ymd(d)
}

/** YYYY-MM-DD ± n Tage (rein kalendarisch, mittags gerechnet → keine Zeitumstellungs-Falle). */
export function addDays(day, n) {
  const [y, m, d] = day.split('-').map(Number)
  return ymd(new Date(y, m - 1, d + n, 12))
}

/** Montag=0 … Sonntag=6 */
export function weekdayIndex(day) {
  const [y, m, d] = day.split('-').map(Number)
  return (new Date(y, m - 1, d, 12).getDay() + 6) % 7
}

export const WEEKDAY_LETTERS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']
const WEEKDAY_NAMES = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag']

/** Logs ohne „Nochmal“-Durchläufe (zählen nicht für Serie und Punkte). */
const primary = logs => (logs ?? []).filter(l => l && !l.extra && l.block === 'daily')

/** 'done' | 'partial' | null — bester Eintrag des Tages. */
export function dayStatus(logs, day) {
  let best = null
  for (const l of primary(logs)) {
    if (l.date !== day) continue
    if (l.status === 'done') return 'done'
    if (l.status === 'partial') best = 'partial'
  }
  return best
}

/** Heutiger Haupt-Eintrag (done bevorzugt, sonst der jüngste partial) oder null. */
export function todayLog(logs, day) {
  const todays = primary(logs).filter(l => l.date === day)
  return todays.find(l => l.status === 'done')
    ?? todays.sort((a, b) => (b.finishedAt ?? 0) - (a.finishedAt ?? 0))[0]
    ?? null
}

/**
 * Serie = aufeinanderfolgende Tage mit komplettem Kern ('done'). Ist heute noch offen,
 * bricht das die Serie nicht (sie zählt ab gestern). 'partial' bricht sie.
 */
export function series(logs, today) {
  let day = dayStatus(logs, today) === 'done' ? today : addDays(today, -1)
  let n = 0
  while (dayStatus(logs, day) === 'done') { n++; day = addDays(day, -1) }
  return n
}

/** „Serie 0 Tage“ nur zeigen, wenn gestern ausgefallen ist (nie am ersten Tag, keine Schuldzuweisung). */
export function showZeroSeries(logs, today) {
  return primary(logs).length > 0 && series(logs, today) === 0 && dayStatus(logs, addDays(today, -1)) !== 'done'
}

/**
 * Wochenpunkte Mo–So der Woche von `today`.
 * state: done | partial | today (offen) | future | missed | before (vor Reha-Start, ohne Punkt)
 */
export function weekDots(logs, today, startDay = null) {
  const mon = addDays(today, -weekdayIndex(today))
  return WEEKDAY_LETTERS.map((letter, i) => {
    const day = addDays(mon, i)
    const st = dayStatus(logs, day)
    let state
    if (st) state = st
    else if (startDay && day < startDay) state = 'before'
    else if (day === today) state = 'today'
    else if (day > today) state = 'future'
    else state = 'missed'
    const label = { done: 'erledigt', partial: 'teilweise', today: 'heute offen', future: 'kommt noch', missed: 'nicht gemacht', before: 'vor Reha-Beginn' }[state]
    return { day, letter, state, isToday: day === today, aria: `${letter}: ${label}` }
  })
}

export const weekdayName = day => WEEKDAY_NAMES[weekdayIndex(day)]

// ─── Steigerung der Rotation (§0a.4, E12) ──────────────────────────────────

export const ROTATION_STEP_S = 5
export const ROTATION_MAX_S = 30
export const ROTATION_AFTER_DAYS = 3

/** Tag zählt für die Steigerung: kompletter Kern UND Schmerz bekannt und ≤ Grenze. */
function qualifies(log, painLimit) {
  return log.status === 'done' && Number.isFinite(log.painDuring) && log.painDuring <= painLimit
}

/**
 * Anzahl Tage in Folge (kalendarisch), die qualifizieren — gezählt rückwärts ab dem letzten
 * Tag mit einem Haupt-Eintrag. Ein Tag mit Schmerz > Grenze, „teilweise“ oder ohne Schmerzwert
 * beendet die Kette (→ 0). Nur Tage NACH `raisedOn` (letzte Änderung der Haltezeit) zählen.
 */
export function qualifyingStreak(logs, painLimit = 3, raisedOn = null) {
  const byDay = new Map()
  for (const l of primary(logs)) {
    if (raisedOn && l.date <= raisedOn) continue
    const prev = byDay.get(l.date)
    // pro Tag zählt der beste Eintrag (done vor partial)
    if (!prev || (l.status === 'done' && prev.status !== 'done')) byDay.set(l.date, l)
  }
  const days = [...byDay.keys()].sort()
  if (!days.length) return 0
  let day = days[days.length - 1]
  let n = 0
  while (byDay.has(day) && qualifies(byDay.get(day), painLimit)
    && dayMaxPain(logs, day) <= painLimit) { n++; day = addDays(day, -1) }
  return n
}

/**
 * Höchster Schmerzwert des Tages über ALLE Läufe, auch „Nochmal“-Läufe (E13-7, B4): ein zweiter
 * Lauf mit Schmerz 7 darf die Steigerung nicht freigeben. -Infinity, wenn kein Wert da ist.
 */
export function dayMaxPain(logs, day) {
  let max = -Infinity
  for (const l of logs ?? []) {
    if (l && l.block === 'daily' && l.date === day && Number.isFinite(l.painDuring)) max = Math.max(max, l.painDuring)
  }
  return max
}

/** nächste Rotations-Haltezeit: +5 s, nie über 30 s. */
export function nextRotationHold(current) {
  return Math.min(ROTATION_MAX_S, current + ROTATION_STEP_S)
}

/**
 * Vorschlag „Rotation auf X s steigern“: nach 3 Tagen in Folge (kompletter Kern, Schmerz ≤ 3),
 * solange die Haltezeit unter 30 s liegt. Liefert null oder { from, to, days }.
 */
export function rotationSuggestion(logs, currentHold, { painLimit = 3, raisedOn = null } = {}) {
  if (currentHold >= ROTATION_MAX_S) return null
  const days = qualifyingStreak(logs, painLimit, raisedOn)
  if (days < ROTATION_AFTER_DAYS) return null
  return { from: currentHold, to: nextRotationHold(currentHold), days }
}
