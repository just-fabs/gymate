import { db, calcWeight, getState, setState } from '../db/database'
import { pplScheme, countPPLIn } from './program'
import { isDumbbell, dumbbellTotal } from './equipment'
import { daysSince } from './backup'

/**
 * Arbeitsgewicht inkl. Hantel-Raster: Kurzhanteln nur in einstellbaren Stufen.
 * `factor` < 1 senkt temporär die Last (Pausen-Deload), ohne den TM anzufassen.
 */
function workingWeight(exercise, intensity, factor = 1) {
  const weight = calcWeight(exercise.trainingMax * factor, intensity, exercise.rounding)
  return isDumbbell(exercise) ? dumbbellTotal(weight) : weight
}

/**
 * Baut die Übungs-Logs einer Einheit.
 * `counts` = absolvierte PPL-Einheiten je Übungs-ID; steuert für PPL-Haupthebungen
 * den Wechsel zwischen Volumen- (5×3, leichter) und Intensitätseinheit (3×3).
 * `factor` = temporärer Gewichtsfaktor der Deload-Woche (1 = normal).
 */
export function buildExerciseLogs(exercises, program = 'sbs', counts = {}, factor = 1) {
  return exercises.map(e => {
    const scheme = pplScheme(counts[e.id], e, program)
    const intensity = scheme?.intensity ?? e.intensity
    return {
      exerciseId: e.id,
      weight: workingWeight(e, intensity, factor),
      repsPerSet: e.repsPerSet,
      intensity,
      setGoal: scheme?.setGoal ?? e.setGoal,
      setsCompleted: null,
      rirOnLastSet: null,
      lastSetRIRTarget: e.lastSetRIRTarget,
      notes: ''
    }
  })
}

/**
 * Plan-Werte einer Einheit aus einem Logs-Snapshot — eine Quelle für Dashboard-
 * Vorschau, Nachtrag und den Log, der beim Start entsteht.
 * `logs` MUSS der vollständige, geladene Bestand sein: ein Platzhalter-Snapshot
 * (z.B. `[]`, solange useLiveQuery noch lädt) ergibt Parität 0 und damit ein
 * anderes Schema als die Einheit später wirklich bekommt (5×3 statt 3×3).
 */
export function planExerciseLogs(exercises, program = 'sbs', logs = [], factor = 1) {
  const counts = Object.fromEntries(
    exercises.filter(e => e.type === 'main').map(e => [e.id, countPPLIn(logs, e.id)])
  )
  return buildExerciseLogs(exercises, program, counts, factor)
}

// ─── Pausen-Deload (>14 Tage ohne Training) ──────────────────────────────────
// Bewusst getrennt von `deloadSuggestions` (3× TM-Absenkung): andere Ursache,
// andere Semantik. Hier bleibt der TM unangetastet, nur die Last sinkt temporär
// um 10 % — danach geht es automatisch wieder bei 100 % weiter.
export const PAUSE_DELOAD_DAYS = 14
export const PAUSE_DELOAD_FACTOR = 0.9

/** Zeitpunkt der letzten abgeschlossenen Einheit (endedAt, sonst Datum). null wenn keine. */
export function lastWorkoutTs(logs = []) {
  return logs
    .filter(l => l.completed)
    .map(l => l.endedAt ?? Date.parse(l.date))
    .filter(Number.isFinite)
    .sort((a, b) => b - a)[0] ?? null
}

/** Soll eine Deload-Woche vorgeschlagen werden? */
export function pauseDeloadDue(lastTs, promptedFor, activeState) {
  if (activeState || !lastTs || promptedFor === lastTs) return false
  return daysSince(lastTs) > PAUSE_DELOAD_DAYS
}

/** Zählt die Deload-Phase eine Einheit herunter; null = zurück auf 100 %. */
export function tickPauseDeload(state) {
  if (!state) return null
  const left = (state.remainingSessions ?? 0) - 1
  return left > 0 ? { ...state, remainingSessions: left } : null
}

/** Startet die Deload-Woche: `frequency` Einheiten mit −10 % Last, TM eingefroren. */
export async function startPauseDeload(frequency = 3) {
  const state = { factor: PAUSE_DELOAD_FACTOR, remainingSessions: frequency, startedAt: Date.now() }
  await setState('pauseDeload', state)
  return state
}

export async function findActiveLog(week, day) {
  let log = await db.workoutLogs
    .where('[week+day]')
    .equals([week, day])
    .filter(l => !l.completed)
    .first()
    .catch(() => null)

  // Fallback ohne compound index
  if (!log) {
    const logs = await db.workoutLogs.toArray()
    log = logs.find(l => l.week === week && l.day === day && !l.completed) ?? null
  }

  return log
}

/**
 * Berechnet den neuen Training Max nach einer abgeschlossenen Übung.
 * Exakt gemäß SBS-Spezifikation.
 */
export function calculateNewTrainingMax(exercise, log) {
  // Accessories: +2,5 kg ab 2 RIR über Ziel, +1,25 kg bei 1 RIR über Ziel.
  // Auf oder unter dem Ziel bleibt der TM stehen — Accessories senken nie ab.
  if (exercise.type === 'accessory') {
    const rirOver = log.rirOnLastSet - log.lastSetRIRTarget
    if (rirOver >= 2) return exercise.trainingMax + 2.5
    if (rirOver === 1) return exercise.trainingMax + 1.25
    return exercise.trainingMax
  }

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
 * Vorschau der TM-Anpassung aus einer laufenden Eingabe — dieselbe Rechnung wie
 * beim Abschluss, nur vorgezogen. null, solange Sätze/RIR fehlen.
 */
export function previewTMChange(exercise, exLog) {
  if (!exercise || exLog?.setsCompleted == null || exLog?.rirOnLastSet == null) return null
  const filled = {
    ...exLog,
    setGoal: exLog.setGoal ?? exercise.setGoal,
    lastSetRIRTarget: exLog.lastSetRIRTarget ?? exercise.lastSetRIRTarget,
  }
  const newTM = calculateNewTrainingMax(exercise, filled)
  const delta = Math.round((newTM - exercise.trainingMax) * 100) / 100
  // Auf 3 Nachkommastellen runden: 101/100−1 ergibt sonst 0.010000000000000009
  // und rutscht in getAdjustmentLabel eine Stufe zu hoch.
  const pct = exercise.trainingMax > 0
    ? Math.round((newTM / exercise.trainingMax - 1) * 1000) / 1000
    : 0
  return {
    newTM: Math.round(newTM * 10) / 10,
    delta,
    pct,
    label: exercise.type === 'accessory'
      ? (delta > 0
        ? { text: `+${delta} kg`, color: 'text-green-400' }
        : { text: '±0 kg (Ziel-RIR erreicht)', color: 'text-slate-400' })
      : getAdjustmentLabel(pct),
  }
}

/** Nächster Trainingstag/-woche nach einer erledigten oder übersprungenen Einheit. */
export function nextSlot(day, week, frequency) {
  const nextDay = day >= frequency ? 1 : day + 1
  const nextWeek = nextDay === 1 ? week + 1 : week
  return { nextDay, nextWeek }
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

  // Deload-Woche: TM eingefroren. Mit 10 % weniger Last meldet die Autoregulation
  // systematisch hohe RIR und würde den TM hochziehen — dann käme man nie bei
  // 100 % heraus. Ein Deload ist keine Progressionswoche.
  const pauseDeload = await getState('pauseDeload')

  // Training Maxes updaten
  for (const exerciseLog of log.exercises) {
    if (exerciseLog.setsCompleted === null || exerciseLog.rirOnLastSet === null) continue
    // Manuell beendete Übungen: TM nur anpassen wenn alle Zielsätze erreicht wurden (SBS-konform)
    if (exerciseLog.manuallyClosed && exerciseLog.setsCompleted < exerciseLog.setGoal) continue

    const exercise = await db.exercises.get(exerciseLog.exerciseId)
    if (!exercise) continue

    if (pauseDeload) {
      // Werte trotzdem eintragen, damit die Zusammenfassung "±0 %" statt einer Lücke zeigt
      exerciseLog.prevTrainingMax = exercise.trainingMax
      exerciseLog.newTrainingMax = exercise.trainingMax
      continue
    }

    const newTM = calculateNewTrainingMax(exercise, exerciseLog)
    const newWeight = workingWeight({ ...exercise, trainingMax: newTM }, exercise.intensity)

    await db.exercises.update(exerciseLog.exerciseId, {
      trainingMax: newTM
    })

    // Update weight in log for reference
    exerciseLog.prevTrainingMax = exercise.trainingMax
    exerciseLog.newTrainingMax = newTM
    exerciseLog.nextWeight = newWeight
  }

  // Log als abgeschlossen markieren
  // endedAt nur setzen wenn noch nicht gesetzt (allDone-Effect setzt es früher)
  await db.workoutLogs.update(logId, {
    completed: true,
    ...(!log.endedAt ? { endedAt: Date.now() } : {}),
    exercises: log.exercises
  })

  // Nächsten Tag/Woche berechnen
  const { nextDay, nextWeek } = nextSlot(log.day, log.week, frequency)

  await db.appState.put({ key: 'currentWeek', value: nextWeek })
  await db.appState.put({ key: 'currentDay', value: nextDay })

  if (pauseDeload) await setState('pauseDeload', tickPauseDeload(pauseDeload))

  await checkDeloadSuggestions()

  return { nextWeek, nextDay }
}

/**
 * Liefert alle tauschbaren Alternativen für einen Übungs-Slot:
 * Accessories über die Muskelgruppe, Haupt-/Variationsübungen über die swapGroup.
 */
export function getSwapCandidates(slotExercise, allExercises) {
  if (slotExercise.type === 'accessory') {
    return allExercises.filter(e => e.type === 'accessory' && e.muscleGroup === slotExercise.muscleGroup)
  }
  if (!slotExercise.swapGroup) return [slotExercise]
  return allExercises.filter(e => e.type !== 'accessory' && e.swapGroup === slotExercise.swapGroup)
}

/**
 * Die Slots eines Trainingstags: alle zugewiesenen Übungen außer reinen Tausch-Optionen.
 * Im PPL-Programm zählen `pplDays`/`pplOrder` statt `dayAssignment`/`order`.
 */
export function getDaySlots(allExercises, day, program = 'sbs') {
  const days = e => (program === 'ppl' ? e.pplDays : e.dayAssignment) ?? []
  const ord  = e => (program === 'ppl' ? (e.pplOrder ?? e.order) : e.order)

  return allExercises
    .filter(e => days(e).includes(day) && !(e.type === 'accessory' && e.isSwapOption))
    .sort((a, b) => ord(a) - ord(b))
}

/**
 * Erstellt den Log für eine Einheit. `selections` ist eine Map
 * Slot-Übungs-ID → gewählte Übungs-ID (jede Übung ist tauschbar).
 * Die getauschte Übung nutzt ihren eigenen TM / Intensität / Schema,
 * behält aber die Position des Slots im Tagesplan.
 */
export async function createActiveLogWithSelections(week, day, selections = {}, program = 'sbs') {
  const existing = await findActiveLog(week, day)
  if (existing) return existing

  const allExercises = await db.exercises.toArray()
  const slots = getDaySlots(allExercises, day, program)

  const usedIds = new Set()
  const finalExercises = slots.map((slot, slotIndex) => {
    const candidates = getSwapCandidates(slot, allExercises)
    const wanted = candidates.find(e => e.id === selections[slot.id] && !usedIds.has(e.id))
    // Reihenfolge der Fallbacks KORREKT: nur unbenutzte Übungen wählen. Der frühere
    // finale `?? slot`-Fallback konnte eine bereits vergebene Übung duplizieren
    // (→ TM-Anpassung doppelt angewandt in completeWorkout). Stattdessen: wenn kein
    // freier Kandidat übrig, Slot leer lassen statt zu duplizieren.
    const resolved =
      wanted ??
      (!usedIds.has(slot.id) ? slot : null) ??
      candidates.find(e => !usedIds.has(e.id)) ??
      null
    if (!resolved) return null
    usedIds.add(resolved.id)
    // Slot-Position statt `slot.order`: getDaySlots sortiert bereits programm-abhängig
    // (PPL nutzt pplOrder), `order` würde die PPL-Reihenfolge wieder zerwürfeln.
    return { exercise: resolved, order: slotIndex }
  }).filter(Boolean)

  // Ohne Übungen keinen Log anlegen: ein leerer Log liesse sich nie abschliessen
  // (allDone wird nie wahr) und blockierte den Tag dauerhaft.
  if (finalExercises.length === 0) return null

  // Parität der PPL-Haupthebungen: wie oft wurde die Übung im PPL bereits absolviert?
  const allLogs = await db.workoutLogs.toArray()

  // Läuft eine Deload-Woche, werden die Gewichte hier einmal mit dem Faktor
  // gerechnet und im Log festgeschrieben (wie jede andere Einheit auch).
  const pauseDeload = await getState('pauseDeload')
  const factor = pauseDeload?.factor ?? 1

  const exerciseLogs = planExerciseLogs(
    finalExercises.sort((a, b) => a.order - b.order).map(f => f.exercise),
    program,
    allLogs,
    factor
  )

  const id = await db.workoutLogs.add({
    week,
    day,
    program,
    date: new Date().toISOString().split('T')[0],
    startedAt: Date.now(),
    exercises: exerciseLogs,
    ...(factor !== 1 ? { deload: true } : {}),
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

  const { nextDay, nextWeek } = nextSlot(day, week, frequency)

  await db.appState.put({ key: 'currentWeek', value: nextWeek })
  await db.appState.put({ key: 'currentDay',  value: nextDay })

  // Auch ein übersprungener Tag zählt für die Deload-Phase — sonst hängt sie fest.
  const pauseDeload = await getState('pauseDeload')
  if (pauseDeload) await setState('pauseDeload', tickPauseDeload(pauseDeload))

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
 * Prüft nach jedem Workout ob eine Haupthebung 2× hintereinander TM-Absenkung hatte.
 * Speichert Vorschläge in appState['deloadSuggestions'].
 */
export async function checkDeloadSuggestions() {
  const allLogs = await db.workoutLogs.toArray()
  const completedLogs = allLogs
    .filter(l => l.completed)
    .sort((a, b) => (a.week * 10 + a.day) - (b.week * 10 + b.day))

  const mainExercises = await db.exercises.filter(e => e.type === 'main').toArray()
  const suggestions = []

  for (const exercise of mainExercises) {
    const exerciseLogs = completedLogs
      .map(log => log.exercises.find(e => e.exerciseId === exercise.id))
      .filter(el => el?.newTrainingMax != null)

    if (exerciseLogs.length < 3) continue

    const last     = exerciseLogs[exerciseLogs.length - 1]
    const prev     = exerciseLogs[exerciseLogs.length - 2]
    const prevPrev = exerciseLogs[exerciseLogs.length - 3]

    if (last.newTrainingMax < prev.newTrainingMax && prev.newTrainingMax < prevPrev.newTrainingMax) {
      suggestions.push({
        exerciseId:   exercise.id,
        exerciseName: exercise.name,
        suggestedTM:  Math.round((exercise.trainingMax * 0.9) / exercise.rounding) * exercise.rounding,
      })
    }
  }

  await db.appState.put({ key: 'deloadSuggestions', value: suggestions })
  return suggestions
}

/**
 * Wendet Deload (−10% TM) auf die angegebenen Übungen an und löscht die Vorschläge.
 */
export async function applyDeload(exerciseIds) {
  for (const id of exerciseIds) {
    const exercise = await db.exercises.get(id)
    if (!exercise) continue
    const newTM = Math.round((exercise.trainingMax * 0.9) / exercise.rounding) * exercise.rounding
    await db.exercises.update(id, { trainingMax: newTM })
  }
  await db.appState.put({ key: 'deloadSuggestions', value: [] })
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
