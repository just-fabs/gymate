// Aggregationen für den Fortschritt-Tab: Trainingsvolumen und Satzverteilung.

export const MUSCLE_GROUP_LABELS = {
  legs: 'Beine',
  chest: 'Brust',
  posterior_chain: 'Rücken / Beinrückseite',
  shoulders: 'Schultern',
  back: 'Rücken (Zug)',
  lats: 'Latissimus',
  chest_triceps: 'Brust / Trizeps',
  triceps: 'Trizeps',
  biceps: 'Bizeps',
  rear_delts_upper_back: 'Hintere Schulter / oberer Rücken',
  side_delts: 'Seitliche Schulter',
  core: 'Core',
  calves: 'Waden',
}

/** Volumen eines Log-Eintrags: Gewicht × Sätze × Wiederholungen (0 bei fehlenden Daten). */
function entryTonnage(el) {
  const sets = el.setsCompleted ?? 0
  const reps = el.repsActual ?? el.repsPerSet ?? 0
  return (el.weight ?? 0) * sets * reps
}

/**
 * Tonnage je Programmwoche über alle abgeschlossenen Einheiten, aufsteigend.
 * Körpergewichtsübungen ohne Zusatzgewicht zählen mit 0 kg — sie haben keine Last im Log.
 */
export function weeklyTonnage(logs = []) {
  const byWeek = new Map()
  for (const log of logs) {
    if (!log.completed) continue
    const sum = (log.exercises ?? []).reduce((acc, el) => acc + entryTonnage(el), 0)
    byWeek.set(log.week, (byWeek.get(log.week) ?? 0) + sum)
  }
  return [...byWeek.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([week, tonnage]) => ({ week, tonnage: Math.round(tonnage) }))
}

/**
 * Harte Sätze je Muskelgruppe — optional auf eine Woche eingegrenzt.
 * Übungen ohne `muscleGroup` werden ignoriert (statt in einem "sonstige"-Topf zu landen).
 */
export function setsByMuscleGroup(logs = [], exercisesById = {}, week = null) {
  const byGroup = {}
  for (const log of logs) {
    if (!log.completed) continue
    if (week != null && log.week !== week) continue
    for (const el of log.exercises ?? []) {
      const group = exercisesById[el.exerciseId]?.muscleGroup
      if (!group || !el.setsCompleted) continue
      byGroup[group] = (byGroup[group] ?? 0) + el.setsCompleted
    }
  }
  return Object.entries(byGroup)
    .map(([group, sets]) => ({ group, label: MUSCLE_GROUP_LABELS[group] ?? group, sets }))
    .sort((a, b) => b.sets - a.sets)
}

/** Aktive Dauer einer Einheit in ms (ohne Pausen); null ohne Start/Ende. */
export function activeDurationMs(log) {
  if (!log?.startedAt || !log?.endedAt) return null
  const ms = log.endedAt - log.startedAt - (log.totalPausedMs ?? 0)
  return ms > 0 ? ms : null
}

/**
 * Dauer der letzten abgeschlossenen Einheit desselben Tags UND Programms —
 * PPL-"Push" (Tag 1) ist nicht SBS-"Tag A". null wenn keine.
 */
export function lastSessionDurationMs(logs, log) {
  const program = log.program ?? 'sbs'
  const prev = logs
    .filter(l => l.day === log.day && (l.program ?? 'sbs') === program &&
      l.completed && l.startedAt && l.endedAt && l.id !== log.id)
    .sort((a, b) => b.startedAt - a.startedAt)[0]
  return prev ? Math.max(0, prev.endedAt - prev.startedAt - (prev.totalPausedMs ?? 0)) : null
}
