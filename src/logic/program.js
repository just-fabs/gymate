import { db, getState, setState } from '../db/database'

export const PROGRAMS = ['sbs', 'ppl', 'gk']

export const PROGRAM_LABELS = {
  sbs: 'SBS Linear Progression',
  ppl: 'Push / Pull / Legs',
  gk: 'Ganzkörper'
}

/** Kurzform für Umschalter, wo drei Segmente nebeneinander passen müssen. */
export const PROGRAM_SHORT_LABELS = {
  sbs: 'SBS',
  ppl: 'PPL',
  gk: 'Ganzkörper'
}

const DAY_NAMES = {
  sbs: { 1: 'Tag A', 2: 'Tag B', 3: 'Tag C' },
  ppl: { 1: 'Push', 2: 'Pull', 3: 'Legs' },
  gk: { 1: 'Ganzkörper A', 2: 'Ganzkörper B' }
}

/** Anzeigename eines Trainingstags im jeweiligen Programm. */
export function dayName(day, program = 'sbs') {
  return DAY_NAMES[program]?.[day] ?? `Tag ${day}`
}

/**
 * Alle Ladequellen da? useLiveQuery liefert `undefined`, solange eine Abfrage läuft —
 * erst dann darf ein Plan gezeigt bzw. ein Log angelegt werden (sonst Defaults statt Daten).
 */
export function allLoaded(...sources) {
  return sources.every(s => s !== undefined)
}

/** Vorbelegungs-Schlüssel des Nachtrag-Sheets: null solange etwas lädt, sonst Programm+Tag. */
export function prefillKey({ loaded, allExercises, allLogs, program, day }) {
  return loaded && allLoaded(allExercises, allLogs) ? `${program}:${day}` : null
}

// ─── Frequenz: nur Tage anbieten, die auch Übungen haben ─────────────────────
const FREQUENCY_OPTIONS = [3, 4, 5, 6]

/** Anzahl lückenlos belegter SBS-Tage ab Tag 1 (Tausch-Optionen zählen nicht, vgl. getDaySlots). */
export function sbsDayCount(exercises) {
  const used = new Set(
    exercises
      .filter(e => !(e.type === 'accessory' && e.isSwapOption))
      .flatMap(e => e.dayAssignment ?? [])
  )
  let n = 0
  while (used.has(n + 1)) n++
  return n
}

/**
 * Wählbare Frequenzen — PPL kennt nur 3, Ganzkörper hat zwei definierte Tage (A/B),
 * SBS so viele, wie Tage belegt sind.
 */
export function allowedFrequencies(exercises, program = 'sbs') {
  if (program === 'ppl') return [3]
  // GK: immer 2 Slots. Bei einer Einheit pro Woche läuft nextSlot trotzdem weiter,
  // sodass sich A und B Woche für Woche abwechseln — genau das gewünschte Muster.
  if (program === 'gk') return [2]
  const n = sbsDayCount(exercises)
  const opts = FREQUENCY_OPTIONS.filter(f => f <= n)
  return opts.length ? opts : [3]
}

/**
 * Frequenz und aktuellen Tag auf einen gültigen Stand bringen: Frequenz nur aus den
 * belegten Tagen, currentDay ≤ Frequenz. Läuft beim Start (Selbstheilung) und nach
 * jedem Programm-/Frequenzwechsel. Gibt die gültige Frequenz zurück.
 */
export async function normalizeSchedule() {
  const program = (await getState('program')) ?? 'sbs'
  const allowed = allowedFrequencies(await db.exercises.toArray(), program)
  const frequency = resolveFrequency(await getState('frequency'), allowed)
  if (frequency !== (await getState('frequency'))) await setState('frequency', frequency)
  if (((await getState('currentDay')) ?? 1) > frequency) await setState('currentDay', frequency)
  return frequency
}

/** Gespeicherte Frequenz, sofern erlaubt — sonst die höchste erlaubte (einzige Quelle für den Default). */
export function resolveFrequency(stored, allowed) {
  return allowed.includes(stored) ? stored : allowed[allowed.length - 1]
}

/**
 * Aktuell gültige Frequenz zum Weiterschalten (completeWorkout/skip/Deload) — liest nur, schreibt nichts.
 * Ersetzt das verstreute `?? 3` (falsch für GK = 2, PPL = 3).
 */
export async function currentFrequency() {
  const program = (await getState('program')) ?? 'sbs'
  const allowed = allowedFrequencies(await db.exercises.toArray(), program)
  return resolveFrequency(await getState('frequency'), allowed)
}

// ─── PPL: 5×3 ↔ 3×3 Wechsel der Haupthebungen ────────────────────────────────
// Jede PPL-Einheit einer Haupthebung wechselt zwischen Volumen (5 Sätze, leichter)
// und Intensität (3 Sätze, volles Arbeitsgewicht). Gezählt werden absolvierte
// Einheiten der Übung, nicht Kalenderwochen — Pausen verschieben den Rhythmus nicht.
export const PPL_VOLUME_SET_GOAL = 5
export const PPL_INTENSITY_SET_GOAL = 3

/** Faktor der Volumenwoche auf die Intensität (leichteres Gewicht, mehr Sätze). */
const PPL_VOLUME_FACTOR = 0.94

/**
 * Satz-/Intensitätsschema für die nächste Einheit — `null`, wenn die Übung
 * dem Standard folgt (alles außer PPL-Haupthebungen).
 */
export function pplScheme(count, exercise, program = 'sbs') {
  if (program !== 'ppl' || exercise?.type !== 'main') return null
  const volume = (count ?? 0) % 2 === 0
  return {
    setGoal: volume ? PPL_VOLUME_SET_GOAL : PPL_INTENSITY_SET_GOAL,
    intensity: volume
      ? Math.round(exercise.intensity * PPL_VOLUME_FACTOR * 100) / 100
      : exercise.intensity,
  }
}

/**
 * Soll-Werte einer laufenden Übung: IMMER die beim Start im Log eingefrorenen Werte.
 * Live nachgerechnet würde das Schema mitten in der Einheit springen (5×3 ↔ 3×3),
 * sobald sich die Historie ändert. Die Übung dient nur als Fallback für Alt-Logs,
 * die setGoal/repsPerSet noch nicht mitspeichern.
 */
export function sessionTargets(exLog, exercise) {
  return {
    setGoal: exLog?.setGoal ?? exercise?.setGoal,
    repsPerSet: exLog?.repsPerSet ?? exercise?.repsPerSet,
  }
}

/** Anzahl abgeschlossener PPL-Einheiten, in denen die Übung vorkam (= Paritätszähler). */
export async function countCompletedPPL(exerciseId) {
  const logs = await db.workoutLogs.toArray()
  return countPPLIn(logs, exerciseId)
}

/** Zählt in einer bereits geladenen Log-Liste (spart pro Übung eine DB-Abfrage). */
export function countPPLIn(logs, exerciseId) {
  return logs.filter(l =>
    l.completed &&
    (l.program ?? 'sbs') === 'ppl' &&
    (l.exercises || []).some(e => e.exerciseId === exerciseId)
  ).length
}
