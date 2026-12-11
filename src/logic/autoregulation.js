import { db, calcWeight, getState, setState } from '../db/database'
import { pplScheme, countPPLIn } from './program'
import { isDumbbell, dumbbellTotal, isValidWeight } from './equipment'
import { daysSince, localDate } from './backup'
import {
  applyRehabSlots, blockedIds, rehabInEffect, effectiveRule, rehabLogFields, rehabLogMarker,
  inSlot, isRehabOnly, isTmFrozen, getRehabView, statesOf,
} from './rehab'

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
export function buildExerciseLogs(exercises, program = 'sbs', counts = {}, factor = 1, rehab = null, now = Date.now()) {
  const inRehab = rehabInEffect(program, rehab)
  return exercises.map(e => {
    const scheme = pplScheme(counts[e.id], e, program)
    const intensity = scheme?.intensity ?? e.intensity
    // Reha-Lastregeln (Daten in rehabProtocols.js): Faktor, Satzschema, Mindest-RIR.
    const rule = inRehab ? effectiveRule(rehab, e, now) : null
    return {
      exerciseId: e.id,
      // frozenBaseTM: Reha-Rückkehr rechnet vom eingefrorenen TM (frozenTM × pct × Intensität)
      weight: workingWeight(rule?.frozenBaseTM != null ? { ...e, trainingMax: rule.frozenBaseTM } : e,
        intensity, factor * (rule?.factor ?? 1)),
      repsPerSet: rule?.repsPerSet ?? e.repsPerSet,
      intensity,
      setGoal: rule?.setGoal ?? scheme?.setGoal ?? e.setGoal,
      setsCompleted: null,
      rirOnLastSet: null,
      lastSetRIRTarget: Math.max(e.lastSetRIRTarget ?? 0, rule?.minRIR ?? 0),
      notes: '',
      ...rehabLogFields(program, rehab, e, now)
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
export function planExerciseLogs(exercises, program = 'sbs', logs = [], factor = 1, rehab = null, now = Date.now()) {
  const counts = Object.fromEntries(
    exercises.filter(e => e.type === 'main').map(e => [e.id, countPPLIn(logs, e.id)])
  )
  return buildExerciseLogs(exercises, program, counts, factor, rehab, now)
}

/** Plan-Eintrag einer einzelnen Übung (Vorschau, Fortschritt-Kachel) — dieselbe Quelle. */
export function planEntry(exercise, program = 'sbs', logs = [], factor = 1, rehab = null, now = Date.now()) {
  return planExerciseLogs([exercise], program, logs, factor, rehab, now)[0]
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

// ─── Manueller Wiedereinstiegs-Deload (selbst gewählt, z. B. nach Krankheit) ─
// Gleiche Mechanik wie der Pausen-Deload (Faktor auf `trainingMax`, TM bleibt
// eingefroren), aber selbst ausgelöst statt vorgeschlagen, stärker reduziert
// (−25 % statt −10 %, 20–30 % ist der übliche Korridor für Return-after-layoff)
// und bewusst auf GENAU EINE Einheit begrenzt: danach tickt dieselbe
// `pauseDeload`-Logik (completeWorkout/skipWorkout) automatisch auf null —
// die Folgewoche läuft ohne weiteren Schritt wieder normal bei 100 % weiter.
export const MANUAL_DELOAD_FACTOR = 0.75
export const MANUAL_DELOAD_SESSIONS = 1

/** Startet den manuellen Wiedereinstiegs-Deload: EINE Einheit mit −25 % Last. */
export async function startManualDeload() {
  const state = {
    factor: MANUAL_DELOAD_FACTOR,
    remainingSessions: MANUAL_DELOAD_SESSIONS,
    startedAt: Date.now(),
    manual: true,
  }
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
  // Reha: eingefrorene TMs bleiben unangetastet; Ersatzübungen steigen höchstens um tmCapPct.
  if (log.tmFrozen) return exercise.trainingMax
  const next = baseNewTrainingMax(exercise, log)
  return log.tmCapPct != null
    ? Math.min(next, exercise.trainingMax * (1 + log.tmCapPct))
    : next
}

function baseNewTrainingMax(exercise, log) {
  // Accessories: +2,5 kg ab 2 RIR über Ziel, +1,25 kg bei 1 RIR über Ziel.
  // Auf oder unter dem Ziel bleibt der TM stehen — Accessories senken nie ab.
  if (exercise.type === 'accessory') {
    // Zu wenige Sätze → keine Erhöhung, egal wie hoch die RIR (wie bei den Haupthebungen)
    if (log.setsCompleted < log.setGoal) return exercise.trainingMax
    const rirOver = log.rirOnLastSet - log.lastSetRIRTarget
    if (rirOver >= 2) return exercise.trainingMax + 2.5
    if (rirOver === 1) return exercise.trainingMax + 1.25
    return exercise.trainingMax
  }

  const diff = log.setsCompleted - log.setGoal
  const rirDiff = log.rirOnLastSet - log.lastSetRIRTarget

  let adjustment = 0

  // Plus-Zweige bewusst `diff >= 0`, nicht `=== 0`: mehr Sätze als Soll (Stepper erlaubt
  // Soll+2) sind Mehrleistung und dürfen nicht als „±0 %" enden.
  if (diff <= -2) {
    adjustment = -0.05
  } else if (diff === -1 || rirDiff < 0) {
    adjustment = -0.02
  } else if (diff >= 0 && rirDiff === 0) {
    adjustment = 0
  } else if (diff >= 0 && rirDiff === 1) {
    adjustment = 0.01
  } else if (diff >= 0 && rirDiff === 2) {
    adjustment = 0.02
  } else if (diff >= 0 && rirDiff >= 3) {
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

/**
 * TM-Rückschluss nach manuellem Gewichts-Edit im Workout; null = TM nicht anfassen.
 * In einer Deload-Einheit ist das Gewicht TM × 0,9 × Intensität und der TM eingefroren
 * (completeWorkout) — ein Edit gilt dort nur für diese Einheit. Würde man zurückrechnen,
 * stünde der TM nach der Deload-Woche ~10 % zu tief.
 */
export function tmAfterWeightEdit(exercise, exLog, newWeight, deload = false) {
  if (deload) return null
  const intensity = Number(exLog.intensity ?? exercise.intensity)
  const tm = intensity > 0 ? newWeight / intensity : NaN
  return isValidWeight(exercise, tm) ? tm : null
}

/**
 * Zeitfelder zum Abschluss: endedAt = jetzt; läuft gerade eine Pause, wird ihr Anteil
 * auf totalPausedMs aufgeschlagen — sonst zählt die Pausenzeit als Trainingszeit.
 */
export function closeTiming(log, now = Date.now()) {
  const running = log.pausedAt ? Math.max(0, now - log.pausedAt) : 0
  return { endedAt: now, pausedAt: null, totalPausedMs: (log.totalPausedMs ?? 0) + running }
}

/** Nächster Trainingstag/-woche nach einer erledigten oder übersprungenen Einheit. */
export function nextSlot(day, week, frequency) {
  const nextDay = day >= frequency ? 1 : day + 1
  const nextWeek = nextDay === 1 ? week + 1 : week
  return { nextDay, nextWeek }
}

/** Sperre je Log-ID (Modulebene): manuelles Beenden und Auto-Ende laufen nacheinander, nie gleichzeitig. */
const completionLocks = new Map()

/**
 * Schließt eine Trainingseinheit ab:
 * - Aktualisiert Training Maxes aller absolvierten Übungen
 * - Markiert den Log als abgeschlossen
 * - Wechselt zur nächsten Woche/Tag-Kombination
 */
export function completeWorkout(logId, frequency, opts = {}) {
  const prev = completionLocks.get(logId) ?? Promise.resolve()
  // Nachfolger wartet auf den Vorgänger (egal ob erfolgreich) und sieht dann `completed` → alreadyCompleted.
  const run = prev.catch(() => {}).then(() => completeWorkoutAtomic(logId, frequency, opts))
  completionLocks.set(logId, run)
  const release = () => { if (completionLocks.get(logId) === run) completionLocks.delete(logId) }
  run.then(release, release)
  return run
}

/**
 * Eine Dexie-Transaktion über ALLE betroffenen Tabellen: Prüfung „schon abgeschlossen?“ und
 * sämtliche Schreibvorgänge (Log, TMs, Position, Deload-Zähler, Deload-Vorschläge) sind
 * atomar — ein zweiter Tab oder ein paralleler Aufruf sieht entweder den alten oder den
 * fertigen Stand. Innerhalb der Transaktion nur Dexie-Promises (sonst TransactionInactiveError).
 */
function completeWorkoutAtomic(logId, frequency, opts) {
  // Der Callback MUSS `async` sein: Dexie erkennt native async/await nur an einer async-Funktion;
  // mit `() => promise` committet die Transaktion zu früh (PrematureCommitError, per fake-indexeddb belegt).
  return db.transaction('rw', db.exercises, db.workoutLogs, db.appState, async () => completeWorkoutTx(logId, frequency, opts))
}

async function completeWorkoutTx(logId, frequency, opts) {
  const log = await db.workoutLogs.get(logId)
  if (!log) throw new Error('Log not found')

  // Idempotent: eine bereits abgeschlossene Einheit nie ein zweites Mal verbuchen
  // (TM-Anpassung, Tag-Vorschub, Deload-Zähler). Schützt vor dem Rennen zwischen
  // Auto-Ende und dem Beenden-Knopf.
  if (log.completed) {
    const [w, d] = [await getState('currentWeek'), await getState('currentDay')]
    return { nextWeek: w, nextDay: d, alreadyCompleted: true }
  }

  // Erneute Validierung gegen den frischen Log INNERHALB der Transaktion (z. B. Auto-Ende:
  // zwischen Entscheidung und Abschluss pausiert oder einen Satz eingetragen → nicht beenden).
  if (opts.guard && !opts.guard(log)) return { skipped: true }

  // Deload-Woche: TM eingefroren. Mit 10 % weniger Last meldet die Autoregulation
  // systematisch hohe RIR und würde den TM hochziehen — dann käme man nie bei
  // 100 % heraus. Ein Deload ist keine Progressionswoche.
  const pauseDeload = await getState('pauseDeload')
  // Reha-Modus: Freeze (`tmFrozen`) und +1 %-Deckel (`tmCapPct`) stammen NUR aus den Feldern
  // des Übungs-Logs (festgeschrieben beim Start der Einheit, E10/S2) — nie aus dem aktuellen State.

  // Training Maxes updaten
  for (const exerciseLog of log.exercises) {
    if (exerciseLog.setsCompleted === null || exerciseLog.rirOnLastSet === null) continue
    // Auto-Ende: Übungen ohne einen erledigten Satz fassen ihren TM nicht an
    // (sonst wäre „0 Sätze“ eine −5 %-Absenkung durch bloßes Vergessen).
    if (opts.skipUntouched && exerciseLog.setsCompleted < 1) continue
    // Manuell beendete Übungen: TM nur anpassen wenn alle Zielsätze erreicht wurden (SBS-konform)
    if (exerciseLog.manuallyClosed && exerciseLog.setsCompleted < exerciseLog.setGoal) continue

    const exercise = await db.exercises.get(exerciseLog.exerciseId)
    if (!exercise) continue

    if (pauseDeload || exerciseLog.tmFrozen) {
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

  // Log als abgeschlossen markieren. Ein vorhandenes endedAt stammt vom allDone-Effekt
  // (Workout.jsx), der es bei wieder offenen Übungen zurücknimmt — es ist also aktuell.
  await db.workoutLogs.update(logId, {
    completed: true,
    ...(!log.endedAt ? closeTiming(log) : {}),
    ...(opts.extra ?? {}),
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
export function getSwapCandidates(slotExercise, allExercises, rehab = null, program = 'gk') {
  // Reha: gesperrte IDs der Phase (inkl. ersetzter Originale) sind nie Tauschkandidat
  // (der Slot selbst bleibt). Reha-only-Übungen gibt es im Normalplan nicht als Tausch (K6).
  const inRehab = rehabInEffect(program, rehab)
  const blocked = inRehab ? blockedIds(rehab) : new Set()
  const allowed = e => e.id === slotExercise.id
    || (!blocked.has(e.id) && (inRehab || !isRehabOnly(e.id)))
  if (slotExercise.type === 'accessory') {
    return allExercises.filter(e => e.type === 'accessory' && e.muscleGroup === slotExercise.muscleGroup && allowed(e))
  }
  if (!slotExercise.swapGroup) return [slotExercise]
  return allExercises.filter(e => e.type !== 'accessory' && e.swapGroup === slotExercise.swapGroup && allowed(e))
}

/**
 * Die Slots eines Trainingstags: alle zugewiesenen Übungen außer reinen Tausch-Optionen.
 * Im PPL-Programm zählen `pplDays`/`pplOrder` statt `dayAssignment`/`order`,
 * im Ganzkörper-Programm `gkDays`/`gkOrder`. Mit aktivem `rehab` (nur gk) gilt der Reha-Override.
 */
export function getDaySlots(allExercises, day, program = 'sbs', rehab = null, now = Date.now()) {
  const daysOf = e => {
    if (program === 'ppl') return e.pplDays ?? []
    if (program === 'gk') return e.gkDays ?? []
    return e.dayAssignment ?? []
  }
  const ordOf = e => {
    if (program === 'ppl') return e.pplOrder ?? e.order
    if (program === 'gk') return e.gkOrder ?? e.order
    return e.order
  }

  const slots = allExercises
    .filter(e => daysOf(e).includes(day) && !(e.type === 'accessory' && e.isSwapOption))
    .sort((a, b) => ordOf(a) - ordOf(b))

  // Reha-Modus (nur gk): Plan-Override über die Protokolldaten — gleiche Quelle für
  // Vorschau, Nachtrag und Log-Erstellung.
  return rehabInEffect(program, rehab) ? applyRehabSlots(slots, allExercises, day, rehab, now) : slots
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
  const rehab = (await getRehabView()) ?? null
  const slots = getDaySlots(allExercises, day, program, rehab)

  const usedIds = new Set()
  const finalExercises = slots.map((slot, slotIndex) => {
    const candidates = getSwapCandidates(slot, allExercises, rehab, program)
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
    // Der Slot selbst trägt ggf. Reha-Felder (rehabReplaces) — die Kandidatenliste nicht.
    const chosen = inSlot(resolved, slot)
    // Slot-Position statt `slot.order`: getDaySlots sortiert bereits programm-abhängig
    // (PPL nutzt pplOrder), `order` würde die PPL-Reihenfolge wieder zerwürfeln.
    return { exercise: chosen, order: slotIndex, slotId: slot.id }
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

  finalExercises.sort((a, b) => a.order - b.order)
  const exerciseLogs = planExerciseLogs(
    finalExercises.map(f => f.exercise),
    program,
    allLogs,
    factor,
    rehab
  )
  const rehabMarker = rehabLogMarker(program, rehab)
  // C4-M1: Platz je Eintrag speichern (Banner/Plan bei laufender Einheit rechnen mit demselben Platz)
  exerciseLogs.forEach((l, i) => { if (finalExercises[i].slotId !== l.exerciseId) l.slotId = finalExercises[i].slotId })

  const id = await db.workoutLogs.add({
    week,
    day,
    program,
    ...(rehabMarker ? { rehab: rehabMarker } : {}),
    date: localDate(),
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

/** Positionsschlüssel eines Logs — dieselbe Ordnung wie überall (week*10+day), kein Datum (Nachträge). */
const logPos = l => l.week * 10 + l.day

/**
 * Reine Auswertung: Haupthebungen mit 3 aufeinanderfolgenden TM-Absenkungen.
 * `baselines` ({exerciseId: logPos}) legt nach Deload/Ignorieren das alte Fenster still —
 * gezählt werden nur Logs danach, also erst 3 NEUE Abwärts-Logs lösen erneut aus.
 */
export function findDeloadSuggestions(logs, mainExercises, baselines = {}, frozenIds = []) {
  const completedLogs = logs
    .filter(l => l.completed)
    .sort((a, b) => logPos(a) - logPos(b))
  const suggestions = []

  for (const exercise of mainExercises) {
    if (frozenIds.includes(exercise.id)) continue // Reha: eingefrorener TM wird nie gesenkt
    const baseline = baselines[exercise.id] ?? -Infinity
    const exerciseLogs = completedLogs
      .filter(log => logPos(log) > baseline)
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
  return suggestions
}

async function frozenRehabIds() {
  const rehab = await getRehabView()
  // K5: nur wirklich eingefrorene IDs — freigegebene (Phase ≥ 2, Anteil 100 %) werden wieder autoreguliert.
  // Zwei Therapien: die IDs beider Zustände (isTmFrozen prüft jede einzeln).
  const ids = new Set(statesOf(rehab).filter(r => r?.active === true).flatMap(r => Object.keys(r.frozenTMs ?? {})))
  return [...ids].filter(id => isTmFrozen(rehab, id))
}

async function currentDeloadSuggestions() {
  const logs = await db.workoutLogs.toArray()
  const mainExercises = await db.exercises.filter(e => e.type === 'main').toArray()
  return findDeloadSuggestions(
    logs, mainExercises, (await getState('deloadBaseline')) ?? {}, await frozenRehabIds()
  )
}

/**
 * Prüft nach jedem Workout ob eine Haupthebung 2× hintereinander TM-Absenkung hatte.
 * Speichert Vorschläge in appState['deloadSuggestions'].
 */
export async function checkDeloadSuggestions() {
  const suggestions = await currentDeloadSuggestions()
  await setState('deloadSuggestions', suggestions)
  return suggestions
}

/** Deload erledigt/ignoriert: bisherige Logs der Übungen zählen nicht mehr (appState['deloadBaseline']). */
export async function dismissDeload(exerciseIds) {
  const logs = (await db.workoutLogs.toArray()).filter(l => l.completed)
  const pos = Math.max(0, ...logs.map(logPos))
  const baselines = { ...((await getState('deloadBaseline')) ?? {}) }
  for (const id of exerciseIds) baselines[id] = pos
  await setState('deloadBaseline', baselines)
  await setState('deloadSuggestions', [])
}

/**
 * Wendet Deload (−10% TM) auf die angegebenen Übungen an und löscht die Vorschläge.
 * Nur Übungen mit aktuell gültigem Vorschlag — ein zweiter Aufruf auf dasselbe
 * Abwärts-Fenster senkt nichts mehr (sonst 0,9 × 0,9 = −19 %).
 */
export async function applyDeload(exerciseIds) {
  const due = new Set((await currentDeloadSuggestions()).map(s => s.exerciseId))
  for (const id of exerciseIds) {
    if (!due.has(id)) continue
    const exercise = await db.exercises.get(id)
    if (!exercise) continue
    const newTM = Math.round((exercise.trainingMax * 0.9) / exercise.rounding) * exercise.rounding
    await db.exercises.update(id, { trainingMax: newTM })
  }
  await dismissDeload(exerciseIds)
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
