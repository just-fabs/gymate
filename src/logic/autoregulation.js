import { db, calcWeight } from '../db/database'

/**
 * Berechnet den neuen Training Max nach einer abgeschlossenen Übung.
 * Exakt gemäß SBS-Spezifikation.
 */
export function calculateNewTrainingMax(exercise, log) {
  // Accessories haben keine Autoregulation
  if (exercise.type === 'accessory') return exercise.trainingMax

  const diff = log.setsCompleted - log.setGoal
  const rirDiff = log.rirOnLastSet - log.lastSetRIRTarget

  let adjustment = 0

  if (diff <= -2) {
    adjustment = -0.05
  } else if (diff === -1 || rirDiff < 0) {
    adjustment = -0.02
  } else if (diff === 0 && rirDiff === 0) {
    adjustment = 0
  } else if (diff === 0 && rirDiff === 1) {
    adjustment = 0.01
  } else if (diff === 0 && rirDiff === 2) {
    adjustment = 0.02
  } else if (diff === 0 && rirDiff >= 3) {
    adjustment = 0.03
  }

  return exercise.trainingMax * (1 + adjustment)
}

/**
 * Schließt eine Trainingseinheit ab:
 * - Aktualisiert Training Maxes aller absolvierten Übungen
 * - Markiert den Log als abgeschlossen
 * - Wechselt zur nächsten Woche/Tag-Kombination
 */
export async function completeWorkout(logId, frequency) {
  const log = await db.workoutLogs.get(logId)
  if (!log) throw new Error('Log not found')

  // Training Maxes updaten
  for (const exerciseLog of log.exercises) {
    if (exerciseLog.setsCompleted === null || exerciseLog.rirOnLastSet === null) continue

    const exercise = await db.exercises.get(exerciseLog.exerciseId)
    if (!exercise || exercise.type === 'accessory') continue

    const newTM = calculateNewTrainingMax(exercise, exerciseLog)
    const newWeight = calcWeight(newTM, exercise.intensity, exercise.rounding)

    await db.exercises.update(exerciseLog.exerciseId, {
      trainingMax: newTM
    })

    // Update weight in log for reference
    exerciseLog.newTrainingMax = newTM
    exerciseLog.nextWeight = newWeight
  }

  // Log als abgeschlossen markieren
  await db.workoutLogs.update(logId, {
    completed: true,
    exercises: log.exercises
  })

  // Nächsten Tag/Woche berechnen
  const currentDay = log.day
  const nextDay = currentDay >= frequency ? 1 : currentDay + 1
  const nextWeek = nextDay === 1 ? log.week + 1 : log.week

  await db.appState.put({ key: 'currentWeek', value: nextWeek })
  await db.appState.put({ key: 'currentDay', value: nextDay })

  return { nextWeek, nextDay }
}

/**
 * Erstellt oder lädt den aktiven Workout-Log für die aktuelle Einheit.
 */
export async function getOrCreateActiveLog(week, day) {
  // Existierenden unvollständigen Log suchen
  let log = await db.workoutLogs
    .where('[week+day]')
    .equals([week, day])
    .filter(l => !l.completed)
    .first()
    .catch(() => null)

  // Fallback: einfache Suche ohne compound index
  if (!log) {
    const logs = await db.workoutLogs.toArray()
    log = logs.find(l => l.week === week && l.day === day && !l.completed)
  }

  if (log) return log

  // Übungen für diesen Tag laden
  const allExercises = await db.exercises.toArray()
  const dayExercises = allExercises
    .filter(e => e.dayAssignment.includes(day))
    .sort((a, b) => a.order - b.order)

  const exerciseLogs = dayExercises.map(e => ({
    exerciseId: e.id,
    weight: calcWeight(e.trainingMax, e.intensity, e.rounding),
    repsPerSet: e.repsPerSet,
    setGoal: e.setGoal,
    setsCompleted: null,
    rirOnLastSet: null,
    lastSetRIRTarget: e.lastSetRIRTarget,
    notes: ''
  }))

  const id = await db.workoutLogs.add({
    week,
    day,
    date: new Date().toISOString().split('T')[0],
    exercises: exerciseLogs,
    completed: false
  })

  return await db.workoutLogs.get(id)
}

/**
 * Überspringt eine Trainingseinheit – rückt Tag/Woche vor, ohne Log zu erstellen.
 * Löscht einen evtl. vorhandenen unfertigen Log für diesen Tag.
 */
export async function skipWorkout(week, day, frequency) {
  // Unfertigen Log löschen falls vorhanden
  const logs = await db.workoutLogs.toArray()
  const existing = logs.find(l => l.week === week && l.day === day && !l.completed)
  if (existing) await db.workoutLogs.delete(existing.id)

  const nextDay  = day >= frequency ? 1 : day + 1
  const nextWeek = nextDay === 1 ? week + 1 : week

  await db.appState.put({ key: 'currentWeek', value: nextWeek })
  await db.appState.put({ key: 'currentDay',  value: nextDay })

  return { nextWeek, nextDay }
}

/**
 * Markiert eine Einheit als erledigt ohne alle Daten ausgefüllt zu haben.
 * Fehlende Werte werden NICHT für die Autoregulation verwendet (übersprungen).
 */
export async function forceCompleteWorkout(logId, frequency) {
  return completeWorkout(logId, frequency) // completeWorkout überspringt bereits null-Werte
}

/**
 * Beschreibung der TM-Anpassung für die UI.
 */
export function getAdjustmentLabel(adjustment) {
  if (adjustment <= -0.05) return { text: '−5% (zu schwer)', color: 'text-red-400' }
  if (adjustment <= -0.02) return { text: '−2% (etwas schwer)', color: 'text-orange-400' }
  if (adjustment === 0) return { text: '±0% (perfekt)', color: 'text-slate-400' }
  if (adjustment <= 0.01) return { text: '+1% (leicht)', color: 'text-green-400' }
  if (adjustment <= 0.02) return { text: '+2% (einfach)', color: 'text-green-400' }
  return { text: '+3% (sehr einfach)', color: 'text-emerald-400' }
}
