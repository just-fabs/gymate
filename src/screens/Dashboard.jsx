import React, { useEffect, useMemo, useState } from 'react'
import { db, getState, setState } from '../db/database'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  applyDeload, dismissDeload, planEntry, createActiveLogWithSelections, findActiveLog,
  getSwapCandidates, getDaySlots, lastWorkoutTs, pauseDeloadDue, startPauseDeload,
  startManualDeload, PAUSE_DELOAD_DAYS
} from '../logic/autoregulation'
import { exportBackup, backupOverdue, daysSince } from '../logic/backup'
import { formatWeight } from '../logic/equipment'
import { dayName, sessionTargets, allLoaded, PROGRAM_LABELS } from '../logic/program'
import { IconAlert, IconPlay, IconSwap, IconChevronDown, IconChevronUp, IconDownload } from '../components/Icons'

const MUSCLE_GROUP_LABELS = {
  triceps: 'Trizeps',
  biceps: 'Bizeps',
  rear_delts_upper_back: 'Hintere Schulter / oberer Ruecken',
  core: 'Core',
  side_delts: 'Seitliche Schulter',
  calves: 'Waden',
  lats: 'Latissimus',
  chest_triceps: 'Brust / Trizeps',
}
const SWAP_GROUP_LABELS = {
  squat: 'Squat-Familie',
  bench: 'Bench-Familie',
  deadlift: 'Deadlift-Familie',
  press: 'Press-Familie',
  pull: 'Zug-Übungen',
}

function slotGroupLabel(slot) {
  if (slot.type === 'accessory') return MUSCLE_GROUP_LABELS[slot.muscleGroup] ?? 'Assistenz'
  return SWAP_GROUP_LABELS[slot.swapGroup] ?? 'Übung'
}

export default function Dashboard({ onNavigate }) {
  const [selections, setSelections] = useState({})
  const [showCustomize, setShowCustomize] = useState(false)
  const [starting, setStarting] = useState(false)
  const [startError, setStartError] = useState(null)

  const allExercises = useLiveQuery(() => db.exercises.toArray())
  // Kein Lade-Notfallwert: solange `program` undefined ist, steht der Plan nicht (planReady)
  const program = useLiveQuery(async () => (await db.appState.get('program'))?.value ?? 'sbs')
  const deloadSuggestions = useLiveQuery(async () => {
    const entry = await db.appState.get('deloadSuggestions')
    return entry?.value ?? []
  })
  // Woche/Tag und aktiver Log in EINER Abfrage: getrennt (useState-Defaults 6/1 + Effekt,
  // activeLog an [week, day]) war das Gate schon mit dem Ergebnis für (6,1) erfüllt.
  const session = useLiveQuery(async () => {
    const week = (await getState('currentWeek')) ?? 6
    const day = (await getState('currentDay')) ?? 1
    return { week, day, activeLog: await findActiveLog(week, day) }
  })
  const { week, day, activeLog } = session ?? {}
  const recentLogs = useLiveQuery(async () => {
    const all = await db.workoutLogs.toArray()
    return all
      .filter(l => l.completed)
      .sort((a, b) => (b.week * 10 + b.day) - (a.week * 10 + a.day))
  })
  const lastBackupAt = useLiveQuery(async () => (await db.appState.get('lastBackupAt'))?.value ?? null)
  const showBackupBanner = backupOverdue(lastBackupAt, recentLogs?.length ?? 0)

  // Pausen-Deload: Vorschlag nach >14 Tagen ohne Training bzw. Status der laufenden Phase
  const pauseDeload = useLiveQuery(async () => (await db.appState.get('pauseDeload'))?.value ?? null)
  const deloadPromptedFor = useLiveQuery(async () => (await db.appState.get('pauseDeloadPromptedFor'))?.value ?? null)
  const lastTs = useMemo(() => lastWorkoutTs(recentLogs ?? []), [recentLogs])
  const showPauseDeloadPrompt =
    session != null && !activeLog && recentLogs != null && pauseDeloadDue(lastTs, deloadPromptedFor, pauseDeload)
  const deloadFactor = pauseDeload?.factor ?? 1

  const slots = useMemo(
    () => (allExercises && program && day ? getDaySlots(allExercises, day, program) : []),
    [allExercises, day, program]
  )
  const exerciseById = useMemo(
    () => Object.fromEntries((allExercises ?? []).map(e => [e.id, e])),
    [allExercises]
  )

  // Programm-spezifischer Schlüssel: SBS behält den alten Number-Key,
  // jedes weitere Programm bekommt sein eigenes Präfix (sonst überschreiben
  // sich die zuletzt gewählten Übungen zwischen PPL und Ganzkörper)
  const selKey = program === 'sbs' ? day : program + day

  // Auswahl initialisieren: zuletzt verwendete Auswahl für diesen Tag übernehmen
  useEffect(() => {
    if (!allExercises || slots.length === 0) return
    let cancelled = false
    async function init() {
      const saved = (await getState('lastSelections')) ?? {}
      const daySaved = saved[selKey] ?? {}
      if (cancelled) return
      const next = {}
      const used = new Set()
      for (const slot of slots) {
        const candidates = getSwapCandidates(slot, allExercises)
        const wanted = candidates.find(e => e.id === daySaved[slot.id] && !used.has(e.id))
        const resolved = wanted ?? (!used.has(slot.id) ? slot : candidates.find(e => !used.has(e.id)) ?? slot)
        next[slot.id] = resolved.id
        used.add(resolved.id)
      }
      setSelections(next)
    }
    init()
    return () => { cancelled = true }
  }, [selKey, allExercises, slots])

  // Der Plan wird erst gezeigt, wenn ALLE Quellen geladen sind. Rechnet die Vorschau
  // mit Platzhaltern (noch keine Logs = Parität 0, kein Deload = Faktor 1), zeigt sie
  // ein anderes Schema als der Log, der beim Start entsteht — genau das sah aus wie
  // ein Wechsel von 3×3 auf 5×3 während der Einheit.
  const planReady = allLoaded(allExercises, recentLogs, pauseDeload, program, session)

  // Log-Reihenfolge ist bereits korrekt (per slotIndex gespeichert) — nicht nachsortieren:
  // `exercise.order` fehlt den PPL-Übungen (nur `pplOrder`) und ergäbe NaN.
  const workoutPreview = !planReady
    ? []
    : activeLog
    ? activeLog.exercises
      .map(exLog => {
        const exercise = exerciseById[exLog.exerciseId]
        if (!exercise) return null
        return {
          id: exLog.exerciseId,
          name: exercise.name,
          exercise,
          weight: exLog.weight,
          ...sessionTargets(exLog, exercise),
        }
      })
      .filter(Boolean)
    : slots.map(slot => {
        const chosen = exerciseById[selections[slot.id]] ?? slot
        const preview = planEntry(chosen, program, recentLogs, deloadFactor)
        return {
          id: slot.id,
          name: chosen.name,
          order: slot.order,
          exercise: chosen,
          weight: preview.weight,
          repsPerSet: preview.repsPerSet,
          setGoal: preview.setGoal,
        }
      })

  async function handleConfirmDeload() {
    const ids = deloadSuggestions.map(s => s.exerciseId)
    await applyDeload(ids)
  }

  async function handleIgnoreDeload() {
    await dismissDeload(deloadSuggestions.map(s => s.exerciseId))
  }

  async function handleStartPauseDeload() {
    const freq = (await getState('frequency')) ?? 3
    await startPauseDeload(freq)
  }

  /** "Nein danke" merkt sich das letzte Training — beim nächsten echten Training fragt die App wieder. */
  async function handleDeclinePauseDeload() {
    await setState('pauseDeloadPromptedFor', lastTs)
  }

  /** Selbst gewählter Wiedereinstieg nach Pause (Krankheit o. Ä.) — EINE Einheit mit −25 %. */
  async function handleStartManualDeload() {
    await startManualDeload()
  }


  async function handleStartWorkout() {
    if (starting || !planReady) return
    setStarting(true)
    try {
      const currentActiveLog = await findActiveLog(week, day)
      if (!currentActiveLog) {
        // Auswahl für das nächste Mal merken
        const saved = (await getState('lastSelections')) ?? {}
        await setState('lastSelections', { ...saved, [selKey]: selections })
        const created = await createActiveLogWithSelections(week, day, selections, program)
        if (!created) {
          setStartError(`Für ${dayName(day, program)} sind keine Übungen hinterlegt. Prüfe Programm und Frequenz in den Einstellungen.`)
          return
        }
      }
      setStartError(null)
      onNavigate('workout')
    } finally {
      setStarting(false)
    }
  }

  function handleSelectionChange(slotId, nextId) {
    setSelections(prev => ({ ...prev, [slotId]: nextId }))
  }

  const swappableSlots = slots.filter(
    slot => allExercises && getSwapCandidates(slot, allExercises).length > 1
  )

  return (
    <div className="screen">
      <div className="screen-content">
        {/* Header */}
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-white mb-1">Gutes Training, Fabian</h1>
          <p className="text-slate-400 text-sm">{PROGRAM_LABELS[program]}</p>
        </div>

        {/* Pausen-Deload: Vorschlag nach langer Trainingspause */}
        {showPauseDeloadPrompt && (
          <div className="card border border-sky-700/50 bg-sky-950/30 mb-4">
            <div className="flex items-start gap-3">
              <span className="text-sky-400 flex-shrink-0 mt-0.5"><IconAlert size={20} /></span>
              <div className="flex-1">
                <div className="text-sky-300 font-semibold text-sm mb-1">
                  {daysSince(lastTs)} Tage Pause erkannt
                </div>
                <div className="text-xs text-slate-400 mb-3">
                  Nach mehr als {PAUSE_DELOAD_DAYS} Tagen ohne Training empfiehlt sich eine Deload-Woche
                  mit −10 % Gewicht. Dein Training Max bleibt gespeichert, danach geht es automatisch
                  wieder bei 100 % weiter.
                </div>
                <div className="flex gap-2">
                  <button
                    className="flex-1 py-2 rounded-xl bg-sky-700 text-white text-sm font-semibold active:scale-95 transition-all"
                    onClick={handleStartPauseDeload}
                  >
                    Deload-Woche starten
                  </button>
                  <button
                    className="py-2 px-4 rounded-xl bg-surface-3 text-slate-400 text-sm active:scale-95 transition-all"
                    onClick={handleDeclinePauseDeload}
                  >
                    Nein danke
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Laufende Deload-Woche (automatisch nach Pause ODER manuell gewählt) */}
        {pauseDeload && (
          <div className="card border border-sky-700/40 bg-sky-950/20 mb-4 text-xs text-sky-200">
            {pauseDeload.manual ? 'Wiedereinstiegs-Deload aktiv' : 'Deload-Woche aktiv'} — noch {pauseDeload.remainingSessions} Einheit
            {pauseDeload.remainingSessions === 1 ? '' : 'en'} mit
            {' '}−{Math.round((1 - pauseDeload.factor) * 100)} % Gewicht. Training Max ist eingefroren.
          </div>
        )}

        {/* Deload-Banner */}
        {!showPauseDeloadPrompt && deloadSuggestions?.length > 0 && (
          <div className="card border border-amber-700/50 bg-amber-950/30 mb-4">
            <div className="flex items-start gap-3">
              <span className="text-amber-400 flex-shrink-0 mt-0.5"><IconAlert size={20} /></span>
              <div className="flex-1">
                <div className="text-amber-300 font-semibold text-sm mb-1">Deload empfohlen</div>
                <div className="text-xs text-slate-400 mb-3">
                  <span className="font-medium text-slate-300">
                    {deloadSuggestions.map(s => s.exerciseName).join(', ')}
                  </span>
                  {' '}zeigt 2× hintereinander TM-Absenkung. Ein Deload (−10% TM) kann helfen.
                </div>
                <div className="flex gap-2">
                  <button
                    className="flex-1 py-2 rounded-xl bg-amber-700 text-white text-sm font-semibold active:scale-95 transition-all"
                    onClick={handleConfirmDeload}
                  >
                    Deload durchführen (−10%)
                  </button>
                  <button
                    className="py-2 px-4 rounded-xl bg-surface-3 text-slate-400 text-sm active:scale-95 transition-all"
                    onClick={handleIgnoreDeload}
                  >
                    Ignorieren
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Backup-Hinweis */}
        {showBackupBanner && (
          <div className="card border border-slate-600/50 bg-surface-2 mb-4">
            <div className="flex items-center gap-3">
              <span className="text-slate-400 flex-shrink-0"><IconDownload size={18} /></span>
              <div className="flex-1 text-xs text-slate-400">
                {daysSince(lastBackupAt) === null
                  ? 'Deine Trainingsdaten wurden noch nie gesichert.'
                  : `Letztes Backup vor ${daysSince(lastBackupAt)} Tagen.`}
                {' '}Ein Backup schützt vor Datenverlust im Browser.
              </div>
              <button
                onClick={() => exportBackup()}
                className="px-3 py-2 rounded-xl bg-surface-3 text-slate-200 text-xs font-semibold active:scale-95 transition-all flex-shrink-0"
              >
                Jetzt sichern
              </button>
            </div>
          </div>
        )}

        {/* Aktuelle Einheit */}
        <div className="card border border-primary/30 bg-gradient-to-br from-orange-950/40 to-surface-2">
          <div className="flex justify-between items-start mb-4">
            <div>
              <div className="label-sm">Nächste Einheit</div>
              <div className="text-3xl font-bold text-white">
                {planReady ? `Woche ${week} — ${dayName(day, activeLog?.program ?? program)}` : '…'}
              </div>
            </div>
            <div className="bg-primary/20 rounded-xl px-3 py-2 text-center">
              <div className="text-xs text-orange-300">Woche</div>
              <div className="text-2xl font-bold text-primary">{week ?? '–'}</div>
            </div>
          </div>

          {!planReady && (
            <div className="mb-4 text-xs text-slate-500">Plan wird geladen…</div>
          )}

          {workoutPreview.length > 0 && (
            <div className="space-y-2 mb-4">
              {workoutPreview.map(e => (
                <div key={e.id} className="flex justify-between items-center
                                           bg-surface-3 rounded-xl px-3 py-2">
                  <span className="text-sm text-slate-200 font-medium">{e.name}</span>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-primary">{formatWeight(e.exercise, e.weight)}</span>
                    <span className="text-xs text-slate-500">
                      {e.repsPerSet}×{e.setGoal}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {activeLog && (
            <div className="mb-4 text-xs text-orange-300 bg-orange-900/20 border border-orange-700/30 rounded-xl px-3 py-2">
              Aktive Einheit erkannt. Beim Starten wird diese Einheit fortgesetzt.
            </div>
          )}

          {/* Manueller Wiedereinstiegs-Deload: nur anbieten, solange keine
              Deload-Phase läuft/vorgeschlagen ist und noch keine Einheit aktiv ist. */}
          {!activeLog && !pauseDeload && !showPauseDeloadPrompt && (
            <button
              className="w-full mb-3 py-2 rounded-xl border border-slate-600 text-slate-300 text-xs font-medium active:scale-95 transition-all"
              onClick={handleStartManualDeload}
            >
              Wiedereinstieg nach Pause? Diese Einheit mit −25 % starten
            </button>
          )}

          <button className="btn-primary flex items-center justify-center gap-2"
            onClick={handleStartWorkout} disabled={starting || !planReady}>
            {starting
              ? 'Training wird gestartet...'
              : <>{activeLog ? 'Training fortsetzen' : 'Training starten'} <IconPlay size={13} /></>}
          </button>

          {startError && (
            <div className="mt-3 text-xs text-red-300 bg-red-950/30 border border-red-700/40 rounded-xl px-3 py-2">
              {startError}
            </div>
          )}

          {/* Übungen anpassen — eingeklappt, Tauschen ist die Ausnahme */}
          {planReady && !activeLog && swappableSlots.length > 0 && (
            <>
              <button
                onClick={() => setShowCustomize(p => !p)}
                className="w-full mt-3 flex items-center justify-center gap-1.5 text-xs text-slate-500 hover:text-slate-300 transition-colors"
              >
                <IconSwap size={12} /> Übungen anpassen
                {showCustomize ? <IconChevronUp size={11} /> : <IconChevronDown size={11} />}
              </button>

              {showCustomize && (
                <div className="mt-3 space-y-2">
                  {swappableSlots.map(slot => {
                    const candidates = getSwapCandidates(slot, allExercises)
                    const selected = selections[slot.id] ?? slot.id
                    return (
                      <div key={slot.id} className="bg-surface-3 rounded-xl px-3 py-2">
                        <div className="text-xs text-slate-500 mb-1">{slotGroupLabel(slot)}</div>
                        <select
                          value={selected}
                          onChange={e => handleSelectionChange(slot.id, e.target.value)}
                          className="w-full bg-surface-2 text-white px-3 py-2 rounded-lg border border-white/10 text-sm outline-none focus:border-primary/50"
                        >
                          {candidates.map(option => {
                            const chosenElsewhere = Object.entries(selections).some(
                              ([sId, id]) => sId !== slot.id && id === option.id
                            )
                            const isCurrent = selected === option.id
                            const preview = previewValues(option, program, recentLogs, deloadFactor)
                            return (
                              <option key={option.id} value={option.id} disabled={chosenElsewhere && !isCurrent}>
                                {option.name} — {formatWeight(option, preview.weight)} · {preview.repsPerSet}×{preview.setGoal}
                              </option>
                            )
                          })}
                        </select>
                      </div>
                    )
                  })}
                </div>
              )}
            </>
          )}
        </div>

        {/* Letzte Einheiten */}
        {recentLogs && recentLogs.length > 0 && (
          <div className="mt-4">
            <h2 className="text-sm font-semibold text-slate-400 uppercase tracking-wider mb-2">
              Letzte Einheiten
            </h2>
            {recentLogs.slice(0, 3).map(log => (
              <div key={log.id} className="card flex justify-between items-center">
                <div>
                  <div className="text-white font-semibold">
                    Woche {log.week} — {dayName(log.day, log.program ?? 'sbs')}
                  </div>
                  <div className="text-xs text-slate-500">{log.date}</div>
                </div>
                <div className="text-green-400 text-sm font-medium">
                  {log.exercises?.filter(e => e.setsCompleted !== null).length} Übungen
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Stats */}
        <div className="grid grid-cols-2 gap-3 mt-4">
          <div className="card text-center">
            <div className="label-sm">Aktuelle Woche</div>
            <div className="value-lg">{week ?? '–'}</div>
          </div>
          <div className="card text-center">
            <div className="label-sm">Einheiten gesamt</div>
            <div className="value-lg">{recentLogs?.length ?? '–'}</div>
          </div>
        </div>
      </div>
    </div>
  )
}
