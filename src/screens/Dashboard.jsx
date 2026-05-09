import React, { useEffect, useMemo, useState } from 'react'
import { db, calcWeight } from '../db/database'
import { useLiveQuery } from 'dexie-react-hooks'
import { applyDeload } from '../logic/autoregulation'
import { createActiveLogWithSelections, findActiveLog } from '../logic/autoregulation'

const DAY_NAMES = { 1: 'Tag A', 2: 'Tag B', 3: 'Tag C' }
const MUSCLE_GROUP_LABELS = {
  triceps: 'Trizeps',
  biceps: 'Bizeps',
  rear_delts_upper_back: 'Hintere Schulter / oberer Ruecken',
  core: 'Core',
  side_delts: 'Seitliche Schulter',
}

export default function Dashboard({ onNavigate }) {
  const [week, setWeek] = useState(6)
  const [day, setDay] = useState(1)
  const [selectedAccessories, setSelectedAccessories] = useState([])
  const [starting, setStarting] = useState(false)

  useEffect(() => {
    async function loadState() {
      const w = await db.appState.get('currentWeek')
      const d = await db.appState.get('currentDay')
      if (w) setWeek(w.value)
      if (d) setDay(d.value)
    }
    loadState()
  }, [])

  const exercises = useLiveQuery(async () => {
    const all = await db.exercises.toArray()
    return all
      .filter(e => e.dayAssignment.includes(day))
      .sort((a, b) => a.order - b.order)
  }, [day])

  const recentLogs = useLiveQuery(async () => {
    const all = await db.workoutLogs.toArray()
    return all
      .filter(l => l.completed)
      .sort((a, b) => (b.week * 10 + b.day) - (a.week * 10 + a.day))
      .slice(0, 3)
  })

  const deloadSuggestions = useLiveQuery(async () => {
    const entry = await db.appState.get('deloadSuggestions')
    return entry?.value ?? []
  })
  const activeLog = useLiveQuery(() => findActiveLog(week, day), [week, day])

  const allAccessories = useLiveQuery(async () => {
    const all = await db.exercises.toArray()
    return all
      .filter(e => e.type === 'accessory')
      .sort((a, b) => a.name.localeCompare(b.name))
  }, [day])
  const accessorySlots = exercises?.filter(e => e.type === 'accessory' && !e.isSwapOption) ?? []
  const fixedExercises = exercises?.filter(e => e.type !== 'accessory') ?? []

  useEffect(() => {
    if (!exercises || !allAccessories) return
    const slotIds = accessorySlots.map(e => e.id)
    const accessoryByIdForInit = Object.fromEntries(allAccessories.map(e => [e.id, e]))
    setSelectedAccessories(prev => {
      const next = []
      for (let idx = 0; idx < slotIds.length; idx++) {
        const slotExercise = accessorySlots[idx]
        const current = prev[idx]
        const currentEx = current ? accessoryByIdForInit[current] : null
        if (currentEx && currentEx.muscleGroup === slotExercise.muscleGroup && !next.includes(current)) {
          next.push(current)
          continue
        }
        const fallback = allAccessories.find(opt =>
          opt.muscleGroup === slotExercise.muscleGroup && !next.includes(opt.id)
        )
        next.push(fallback?.id ?? slotExercise.id)
      }
      return next
    })
  }, [day, exercises, allAccessories])

  const accessoryById = Object.fromEntries((allAccessories ?? []).map(e => [e.id, e]))
  const selectedAccessoryExercises = selectedAccessories
    .map(id => accessoryById[id])
    .filter(Boolean)
  const exerciseById = useMemo(
    () => Object.fromEntries((exercises ?? []).map(e => [e.id, e])),
    [exercises]
  )
  const workoutPreview = activeLog
    ? activeLog.exercises
      .map(exLog => {
        const exercise = exerciseById[exLog.exerciseId]
        if (!exercise) return null
        return {
          id: exLog.exerciseId,
          name: exercise.name,
          order: exercise.order,
          weight: exLog.weight,
          repsPerSet: exLog.repsPerSet,
          setGoal: exLog.setGoal
        }
      })
      .filter(Boolean)
      .sort((a, b) => a.order - b.order)
    : [...fixedExercises, ...selectedAccessoryExercises]
      .sort((a, b) => a.order - b.order)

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
        await createActiveLogWithSelections(week, day, selectedAccessories)
      }
      onNavigate('workout')
    } finally {
      setStarting(false)
    }
  }

  function handleAccessoryChange(slotIdx, nextId) {
    setSelectedAccessories(prev => {
      const next = [...prev]
      next[slotIdx] = nextId
      return next
    })
  }

  return (
    <div className="screen">
      <div className="screen-content">
        {/* Header */}
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-white mb-1">Guten Training, Fabian 💪</h1>
          <p className="text-slate-400 text-sm">SBS Linear Progression</p>
        </div>

        {/* Deload-Banner */}
        {deloadSuggestions?.length > 0 && (
          <div className="card border border-amber-700/50 bg-amber-950/30 mb-4">
            <div className="flex items-start gap-3">
              <span className="text-xl flex-shrink-0">⚠️</span>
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

        {/* Aktuelle Einheit */}
        <div className="card border border-primary/30 bg-gradient-to-br from-indigo-950/50 to-surface-2">
          <div className="flex justify-between items-start mb-4">
            <div>
              <div className="label-sm">Nächste Einheit</div>
              <div className="text-3xl font-bold text-white">
                Woche {week} — {DAY_NAMES[day]}
              </div>
            </div>
            <div className="bg-primary/20 rounded-xl px-3 py-2 text-center">
              <div className="text-xs text-indigo-300">Woche</div>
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
                    <span className="text-sm font-bold text-primary">
                      {activeLog ? e.weight : calcWeight(e.trainingMax, e.intensity, e.rounding)} kg
                    </span>
                    <span className="text-xs text-slate-500">
                      {e.repsPerSet}×{e.setGoal}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {activeLog ? (
            <div className="mb-4 text-xs text-indigo-300 bg-indigo-900/20 border border-indigo-700/30 rounded-xl px-3 py-2">
              Aktive Einheit erkannt. Beim Starten wird diese Einheit fortgesetzt.
            </div>
          ) : accessorySlots.length > 0 && (
            <div className="mb-4 space-y-2">
              <div className="text-xs uppercase tracking-wider text-slate-500">Zusatzübungen wählen</div>
              {accessorySlots.map((slotExercise, idx) => {
                const selected = selectedAccessories[idx] ?? ''
                const selectedExercise = accessoryById[selected]
                const groupLabel = MUSCLE_GROUP_LABELS[slotExercise?.muscleGroup] ?? 'Assistenz'
                return (
                  <div key={`slot-${idx}`} className="bg-surface-3 rounded-xl px-3 py-2">
                    <div className="text-xs text-slate-500 mb-1">Slot {idx + 1}: {groupLabel} (Austausch)</div>
                    <select
                      value={selected}
                      onChange={e => handleAccessoryChange(idx, e.target.value)}
                      className="w-full bg-surface-2 text-white px-3 py-2 rounded-lg border border-white/10 text-sm outline-none focus:border-primary/50"
                    >
                      {(allAccessories ?? [])
                        .filter(option => option.muscleGroup === slotExercise.muscleGroup)
                        .map(option => {
                        const chosenElsewhere = selectedAccessories.some((id, idIdx) => idIdx !== idx && id === option.id)
                        const isCurrent = selected === option.id
                        return (
                          <option key={option.id} value={option.id} disabled={chosenElsewhere && !isCurrent}>
                            {option.name}
                          </option>
                        )
                      })}
                    </select>
                  </div>
                )
              })}
            </div>
          )}

          <button className="btn-primary" onClick={handleStartWorkout} disabled={starting}>
            {starting ? 'Training wird gestartet...' : activeLog ? 'Training fortsetzen ▶' : 'Training starten ▶'}
          </button>
        </div>

        {/* Letzte Einheiten */}
        {recentLogs && recentLogs.length > 0 && (
          <div className="mt-4">
            <h2 className="text-sm font-semibold text-slate-400 uppercase tracking-wider mb-2">
              Letzte Einheiten
            </h2>
            {recentLogs.map(log => (
              <div key={log.id} className="card flex justify-between items-center">
                <div>
                  <div className="text-white font-semibold">
                    Woche {log.week} — {DAY_NAMES[log.day]}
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
