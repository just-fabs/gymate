import { db } from '../db/database'

export const PROGRAMS = ['sbs', 'ppl']

export const PROGRAM_LABELS = {
  sbs: 'SBS Linear Progression',
  ppl: 'Push / Pull / Legs'
}

const DAY_NAMES = {
  sbs: { 1: 'Tag A', 2: 'Tag B', 3: 'Tag C' },
  ppl: { 1: 'Push', 2: 'Pull', 3: 'Legs' }
}

/** Anzeigename eines Trainingstags im jeweiligen Programm. */
export function dayName(day, program = 'sbs') {
  return DAY_NAMES[program]?.[day] ?? `Tag ${day}`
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
