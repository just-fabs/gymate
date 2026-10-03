/**
 * Geschätztes 1RM (Epley) inkl. RIR: die effektiven Wiederholungen sind
 * die absolvierten Wdh. plus die noch möglichen (RIR).
 */
export function calcE1RM(weight, reps, rir = 0) {
  if (!weight || !reps) return null
  const effReps = reps + Math.max(0, rir ?? 0)
  if (effReps <= 1) return Math.round(weight * 10) / 10
  return Math.round(weight * (1 + effReps / 30) * 10) / 10
}

/** e1RM einer Übung aus einem Workout-Log-Eintrag (null wenn keine Daten). */
export function sessionE1RM(exLog) {
  if (exLog.setsCompleted == null || exLog.rirOnLastSet == null) return null
  // Ist-Reps bevorzugen, falls erfasst (korrekte e1RM); sonst Soll-Reps als Fallback.
  const reps = exLog.repsActual ?? exLog.repsPerSet
  return calcE1RM(exLog.weight, reps, exLog.rirOnLastSet)
}

const logKey = l => l.week * 10 + l.day

// Körpergewichtsübungen: im Log steht nur das Zusatzgewicht — dessen e1RM ist kein
// Kraftwert (1,25 → 2,5 kg ergäbe einen „Rekord"), also keine Rekorde.
const isBodyweight = (exercisesById, id) => exercisesById?.[id]?.equipment === 'bodyweight'

/**
 * Findet Übungen, die in `log` einen neuen e1RM-Bestwert aufgestellt haben.
 * Nur Übungen mit mindestens einer früheren Einheit zählen (die erste
 * Einheit ist kein Rekord). Gibt eine Map exerciseId → e1RM zurück.
 */
export function collectPRs(allLogs, log, exercisesById = {}) {
  const prs = {}
  if (!log) return prs
  const earlier = allLogs.filter(l => l.completed && l.id !== log.id && logKey(l) <= logKey(log))
  for (const exLog of log.exercises) {
    if (isBodyweight(exercisesById, exLog.exerciseId)) continue
    const current = sessionE1RM(exLog)
    if (current == null) continue
    const previous = earlier
      .map(l => l.exercises.find(e => e.exerciseId === exLog.exerciseId))
      .map(e => (e ? sessionE1RM(e) : null))
      .filter(v => v != null)
    if (previous.length > 0 && current > Math.max(...previous)) prs[exLog.exerciseId] = current
  }
  return prs
}

/**
 * Zählt alle Rekord-Ereignisse über die gesamte Historie
 * (jede Einheit, in der eine Übung ihren bisherigen e1RM-Bestwert übertraf).
 */
export function countPRs(allLogs, exercisesById = {}) {
  const completed = allLogs.filter(l => l.completed).sort((a, b) => logKey(a) - logKey(b))
  const best = {}
  let count = 0
  for (const log of completed) {
    for (const exLog of log.exercises) {
      if (isBodyweight(exercisesById, exLog.exerciseId)) continue
      const v = sessionE1RM(exLog)
      if (v == null) continue
      const prev = best[exLog.exerciseId]
      if (prev != null && v > prev) count++
      if (prev == null || v > prev) best[exLog.exerciseId] = v
    }
  }
  return count
}

/** Jüngster e1RM-Wert einer Übung über alle abgeschlossenen Einheiten. */
export function latestE1RM(allLogs, exerciseId) {
  const completed = allLogs.filter(l => l.completed).sort((a, b) => logKey(b) - logKey(a))
  for (const log of completed) {
    const el = log.exercises.find(e => e.exerciseId === exerciseId)
    if (el) {
      const v = sessionE1RM(el)
      if (v != null) return v
    }
  }
  return null
}

/**
 * e1RM-Zuwachs in kg pro Programmwoche (erste bis letzte Einheit).
 * null bei weniger als 2 Datenpunkten oder ohne Wochenabstand.
 */
export function weeklyE1RMGain(allLogs, exerciseId) {
  const completed = allLogs.filter(l => l.completed).sort((a, b) => logKey(a) - logKey(b))
  const points = []
  for (const log of completed) {
    const el = log.exercises.find(e => e.exerciseId === exerciseId)
    if (el) {
      const v = sessionE1RM(el)
      if (v != null) points.push({ week: log.week, v })
    }
  }
  if (points.length < 2) return null
  const first = points[0]
  const last = points[points.length - 1]
  if (last.week <= first.week) return null
  return (last.v - first.v) / (last.week - first.week)
}

/**
 * Durchschnittlicher e1RM-Zuwachs der Haupthebungen in Prozent,
 * von der jeweils ersten bis zur letzten Einheit. null wenn zu wenig Daten.
 */
export function strengthGainPct(allLogs, exercisesById) {
  const completed = allLogs.filter(l => l.completed).sort((a, b) => logKey(a) - logKey(b))
  const first = {}
  const latest = {}
  const sessions = {}
  for (const log of completed) {
    for (const exLog of log.exercises) {
      const ex = exercisesById?.[exLog.exerciseId]
      if (!ex || ex.type !== 'main') continue
      const v = sessionE1RM(exLog)
      if (v == null) continue
      if (first[exLog.exerciseId] == null) first[exLog.exerciseId] = v
      latest[exLog.exerciseId] = v
      sessions[exLog.exerciseId] = (sessions[exLog.exerciseId] ?? 0) + 1
    }
  }
  const gains = Object.keys(first)
    .filter(id => sessions[id] >= 2 && first[id] > 0)
    .map(id => latest[id] / first[id] - 1)
  if (gains.length === 0) return null
  return Math.round((gains.reduce((a, b) => a + b, 0) / gains.length) * 1000) / 10
}
