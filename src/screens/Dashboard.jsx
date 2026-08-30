import React, { useEffect, useMemo, useState } from 'react'
import { db, calcWeight, getState, setState } from '../db/database'
import { useLiveQuery } from 'dexie-react-hooks'
import { applyDeload, createActiveLogWithSelections, findActiveLog, getSwapCandidates, getDaySlots } from '../logic/autoregulation'
import { exportBackup, backupOverdue, daysSince } from '../logic/backup'
import { formatWeight } from '../logic/equipment'
import { dayName, PROGRAM_LABELS } from '../logic/program'
import ProgramSwitch from '../components/ProgramSwitch'
import { IconAlert, IconPlay, IconSwap, IconChevronDown, IconChevronUp, IconDownload, IconTrendDown, IconTrendUp } from '../components/Icons'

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
  const [week, setWeek] = useState(6)
  const [day, setDay] = useState(1)
  const [selections, setSelections] = useState({})
  const [showCustomize, setShowCustomize] = useState(false)
  const [starting, setStarting] = useState(false)
  const [startError, setStartError] = useState(null)

  useEffect(() => {
    async function loadState() {
      const w = await db.appState.get('currentWeek')
      const d = await db.appState.get('currentDay')
      if (w) setWeek(w.value)
      if (d) setDay(d.value)
    }
    loadState()
  }, [])

  const allExercises = useLiveQuery(() => db.exercises.toArray())
  const program = useLiveQuery(async () => (await db.appState.get('program'))?.value ?? 'sbs') ?? 'sbs'
  const deloadSuggestions = useLiveQuery(async () => {
    const entry = await db.appState.get('deloadSuggestions')
    return entry?.value ?? []
  })
  const activeLog = useLiveQuery(() => findActiveLog(week, day), [week, day])
  const recentLogs = useLiveQuery(async () => {
    const all = await db.workoutLogs.toArray()
    return all
      .filter(l => l.completed)
      .sort((a, b) => (b.week * 10 + b.day) - (a.week * 10 + a.day))
  })
  const lastBackupAt = useLiveQuery(async () => (await db.appState.get('lastBackupAt'))?.value ?? null)
  const showBackupBanner = backupOverdue(lastBackupAt, recentLogs?.length ?? 0)

  const slots = useMemo(
    () => (allExercises ? getDaySlots(allExercises, day, program) : []),
    [allExercises, day, program]
  )
  const exerciseById = useMemo(
    () => Object.fromEntries((allExercises ?? []).map(e => [e.id, e])),
    [allExercises]
  )

  // ─── Feature: Stall-Warnung pro Haupthebung ───────────────────────────────
  // Zeigt pro Main-Lift den TM-Trend der letzten 3 Einheiten an; warnt, wenn der
  // Training Max 2× in Folge gefallen ist (frühes Signal vor dem Deload-Vorschlag).
  const MAIN_LIFT_IDS = ['squat', 'bench_press', 'deadlift', 'push_press']
  const liftTrends = useMemo(() => {
    if (!recentLogs || recentLogs.length === 0 || !allExercises) return []
    const completed = [...recentLogs].sort((a, b) => (a.week * 10 + a.day) - (b.week * 10 + b.day))
    return MAIN_LIFT_IDS.map(id => {
      const vals = []
      for (const log of completed) {
        const el = log.exercises.find(e => e.exerciseId === id)
        if (!el || el.newTrainingMax == null) continue
        vals.push(el.newTrainingMax)
        if (vals.length === 3) break // letzte 3 ausreichend
      }
      const rule = exerciseById[id]
      // 2× in Folge gesunken
      const trend = vals.length >= 3
        ? (vals[2] < vals[1] && vals[1] < vals[0] ? 'down' : (vals[2] > vals[1] ? 'up' : 'flat'))
        : 'flat'
      return { id, name: rule?.name ?? id, trend, last: vals[vals.length - 1] ?? null }
    })
  }, [recentLogs, exerciseById])

  // Programm-spezifischer Schlüssel: SBS behält den alten Number-Key
  const selKey = program === 'ppl' ? 'ppl' + day : day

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

  // Log-Reihenfolge ist bereits korrekt (per slotIndex gespeichert) — nicht nachsortieren:
  // `exercise.order` fehlt den PPL-Übungen (nur `pplOrder`) und ergäbe NaN.
  const workoutPreview = activeLog
    ? activeLog.exercises
      .map(exLog => {
        const exercise = exerciseById[exLog.exerciseId]
        if (!exercise) return null
        return {
          id: exLog.exerciseId,
          name: exercise.name,
          exercise,
          weight: exLog.weight,
          repsPerSet: exLog.repsPerSet,
          setGoal: exLog.setGoal,
        }
      })
      .filter(Boolean)
    : slots.map(slot => {
        const chosen = exerciseById[selections[slot.id]] ?? slot
        return {
          id: slot.id,
          name: chosen.name,
          order: slot.order,
          exercise: chosen,
          weight: calcWeight(chosen.trainingMax, chosen.intensity, chosen.rounding),
          repsPerSet: chosen.repsPerSet,
          setGoal: chosen.setGoal,
        }
      })

  async function handleConfirmDeload() {
    const ids = deloadSuggestions.map(s => s.exerciseId)
    await applyDeload(ids)
  }

  async function handleIgnoreDeload() {
    await db.appState.put({ key: 'deloadSuggestions', value: [] })
  }

  async function handleStartWorkout() {
    if (starting) return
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

  async function handleProgramChange(next) {
    await setState('program', next)
    if (next === 'ppl') {
      await setState('frequency', 3)
      if (day > 3) { await setState('currentDay', 3); setDay(3) }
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

        {/* Deload-Banner */}
        {deloadSuggestions?.length > 0 && (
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

        {/* Trend-Warnung je Haupthebung */}
        {liftTrends.length > 0 && (
          <div className="grid grid-cols-2 gap-2 mb-4">
            {liftTrends.map(lift => (
              <div key={lift.id} className={`card mb-0 ${lift.trend === 'down' ? 'border border-red-700/50 bg-red-950/20' : ''}`}>
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-slate-200">{lift.name}</span>
                  {lift.trend === 'down' && <IconTrendDown size={15} className="text-red-400" />}
                  {lift.trend === 'up' && <IconTrendUp size={15} className="text-green-400" />}
                </div>
                <div className={`text-xs mt-0.5 ${lift.trend === 'down' ? 'text-red-400' : 'text-slate-500'}`}>
                  {lift.last != null ? `TM ${Math.round(lift.last * 10) / 10} kg` : 'keine Daten'}
                </div>
                {lift.trend === 'down' && (
                  <div className="text-[10px] text-red-400/80 mt-1">
                    TM 2× gefallen — erwäge Deload
                  </div>
                )}
              </div>
            ))}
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

        {/* Programmwahl */}
        <div className="mb-3">
          <ProgramSwitch program={program} onChange={handleProgramChange} disabled={!!activeLog} />
          {activeLog && (
            <div className="text-[10px] text-slate-500 mt-1 text-center">
              Programmwechsel erst nach Abschluss/Verwerfen der aktiven Einheit
            </div>
          )}
        </div>

        {/* Aktuelle Einheit */}
        <div className="card border border-primary/30 bg-gradient-to-br from-orange-950/40 to-surface-2">
          <div className="flex justify-between items-start mb-4">
            <div>
              <div className="label-sm">Nächste Einheit</div>
              <div className="text-3xl font-bold text-white">
                Woche {week} — {dayName(day, activeLog?.program ?? program)}
              </div>
            </div>
            <div className="bg-primary/20 rounded-xl px-3 py-2 text-center">
              <div className="text-xs text-orange-300">Woche</div>
              <div className="text-2xl font-bold text-primary">{week}</div>
            </div>
          </div>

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

          <button className="btn-primary flex items-center justify-center gap-2"
            onClick={handleStartWorkout} disabled={starting}>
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
          {!activeLog && swappableSlots.length > 0 && (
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
                            return (
                              <option key={option.id} value={option.id} disabled={chosenElsewhere && !isCurrent}>
                                {option.name} — {formatWeight(option, calcWeight(option.trainingMax, option.intensity, option.rounding))} · {option.repsPerSet}×{option.setGoal}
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
            <div className="value-lg">{week}</div>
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
