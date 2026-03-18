import React, { useEffect, useState, useCallback } from 'react'
import { db } from '../db/database'
import { useLiveQuery } from 'dexie-react-hooks'
import WorkoutCard from '../components/WorkoutCard'
import PauseTimer from '../components/PauseTimer'
import { completeWorkout, skipWorkout, forceCompleteWorkout, getOrCreateActiveLog } from '../logic/autoregulation'

const DAY_NAMES = { 1: 'Tag A', 2: 'Tag B', 3: 'Tag C' }

export default function Workout({ onNavigate }) {
  const [week, setWeek]           = useState(6)
  const [day, setDay]             = useState(1)
  const [logId, setLogId]         = useState(null)
  const [completing, setCompleting] = useState(false)
  const [done, setDone]           = useState(false)
  const [skipped, setSkipped]     = useState(false)
  const [showSkipConfirm, setShowSkipConfirm] = useState(false)
  const [showForceConfirm, setShowForceConfirm] = useState(false)
  const [refreshTick, setRefreshTick] = useState(0)
  const [activeCardId, setActiveCardId] = useState(null)

  useEffect(() => {
    async function init() {
      const w = await db.appState.get('currentWeek')
      const d = await db.appState.get('currentDay')
      const currentWeek = w?.value ?? 6
      const currentDay  = d?.value ?? 1
      setWeek(currentWeek)
      setDay(currentDay)
      const log = await getOrCreateActiveLog(currentWeek, currentDay)
      setLogId(log.id)
    }
    init()
  }, [])

  const log = useLiveQuery(() => logId ? db.workoutLogs.get(logId) : null, [logId, refreshTick])
  const exercises = useLiveQuery(async () => {
    const all = await db.exercises.toArray()
    return all.reduce((acc, e) => { acc[e.id] = e; return acc }, {})
  })

  const refresh = useCallback(() => setRefreshTick(t => t + 1), [])

  useEffect(() => {
    if (log && !activeCardId) {
      const first = log.exercises.find(e => e.setsCompleted === null || e.rirOnLastSet === null)
      setActiveCardId((first ?? log.exercises[0])?.exerciseId ?? null)
    }
  }, [log])

  const filledCount = log?.exercises?.filter(e => e.setsCompleted !== null && e.rirOnLastSet !== null).length ?? 0
  const totalCount  = log?.exercises?.length ?? 0
  const allDone     = totalCount > 0 && filledCount === totalCount

  async function handleComplete() {
    if (!logId || completing) return
    setCompleting(true)
    try {
      const freq = (await db.appState.get('frequency'))?.value ?? 3
      await completeWorkout(logId, freq)
      setDone(true)
      setTimeout(() => onNavigate('dashboard'), 2000)
    } catch (e) { console.error(e) }
    finally { setCompleting(false) }
  }

  async function handleSkip() {
    const freq = (await db.appState.get('frequency'))?.value ?? 3
    await skipWorkout(week, day, freq)
    setSkipped(true)
    setTimeout(() => onNavigate('dashboard'), 1500)
  }

  async function handleForceComplete() {
    if (!logId || completing) return
    setCompleting(true)
    try {
      const freq = (await db.appState.get('frequency'))?.value ?? 3
      await forceCompleteWorkout(logId, freq)
      setDone(true)
      setTimeout(() => onNavigate('dashboard'), 2000)
    } catch (e) { console.error(e) }
    finally { setCompleting(false) }
  }

  if (done) {
    return (
      <div className="screen items-center justify-center">
        <div className="text-center px-8">
          <div className="text-6xl mb-4">🎉</div>
          <h2 className="text-2xl font-bold text-white mb-2">Einheit abgeschlossen!</h2>
          <p className="text-slate-400">Training Maxes wurden angepasst.</p>
        </div>
      </div>
    )
  }
  if (skipped) {
    return (
      <div className="screen items-center justify-center">
        <div className="text-center px-8">
          <div className="text-6xl mb-4">⏭</div>
          <h2 className="text-2xl font-bold text-white mb-2">Training übersprungen</h2>
          <p className="text-slate-400">Weiter zum nächsten Tag.</p>
        </div>
      </div>
    )
  }

  return (
    <div className="screen">
      <div className="px-4 pt-4 pb-2 flex justify-between items-center">
        <div>
          <h1 className="text-xl font-bold text-white">Woche {week} — {DAY_NAMES[day]}</h1>
          <p className="text-xs text-slate-500">{filledCount}/{totalCount} Übungen eingetragen</p>
        </div>
        <div className="text-sm text-slate-400">{log?.date}</div>
      </div>

      {log && (
        <div className="px-4 mb-2">
          <div className="h-1 bg-surface-3 rounded-full overflow-hidden">
            <div className="h-full bg-primary rounded-full transition-all duration-500"
              style={{ width: `${totalCount ? (filledCount / totalCount * 100) : 0}%` }} />
          </div>
        </div>
      )}

      <PauseTimer />

      <div className="screen-content">
        {log && exercises ? (
          <>
            {log.exercises.map(exLog => (
              <WorkoutCard
                key={exLog.exerciseId}
                exerciseLog={exLog}
                exercise={exercises[exLog.exerciseId]}
                logId={logId}
                onUpdate={refresh}
                isActive={activeCardId === exLog.exerciseId}
                onActivate={() => setActiveCardId(exLog.exerciseId)}
              />
            ))}

            <div className="mt-2 space-y-2 pb-4">
              {allDone && (
                <button className="btn-primary bg-green-600 hover:bg-green-700"
                  onClick={handleComplete} disabled={completing}>
                  {completing ? 'Wird gespeichert...' : '✓ Einheit abschließen'}
                </button>
              )}

              {!allDone && (
                !showForceConfirm ? (
                  <button className="btn-secondary w-full py-3 text-center"
                    onClick={() => setShowForceConfirm(true)}>
                    ☑ Als erledigt abhaken
                  </button>
                ) : (
                  <div className="card border border-amber-800/50">
                    <p className="text-sm text-amber-300 mb-3">
                      Einheit als erledigt markieren? Nicht ausgefüllte Übungen werden für die Autoregulation übersprungen.
                    </p>
                    <div className="flex gap-2">
                      <button className="flex-1 py-2 rounded-xl bg-surface-3 text-slate-300 text-sm"
                        onClick={() => setShowForceConfirm(false)}>Abbrechen</button>
                      <button className="flex-1 py-2 rounded-xl bg-amber-700 text-white text-sm font-semibold"
                        onClick={handleForceComplete} disabled={completing}>
                        {completing ? '...' : 'Abhaken'}
                      </button>
                    </div>
                  </div>
                )
              )}

              {!showSkipConfirm ? (
                <button className="w-full py-2 text-slate-500 text-sm hover:text-slate-300 transition-colors"
                  onClick={() => setShowSkipConfirm(true)}>
                  ⏭ Training überspringen
                </button>
              ) : (
                <div className="card border border-red-900/50">
                  <p className="text-sm text-slate-300 mb-3">
                    Tag überspringen? Woche/Tag rückt vor – ohne TM-Anpassung.
                  </p>
                  <div className="flex gap-2">
                    <button className="flex-1 py-2 rounded-xl bg-surface-3 text-slate-300 text-sm"
                      onClick={() => setShowSkipConfirm(false)}>Abbrechen</button>
                    <button className="flex-1 py-2 rounded-xl bg-red-800 text-white text-sm font-semibold"
                      onClick={handleSkip}>Überspringen</button>
                  </div>
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="flex items-center justify-center h-40">
            <div className="text-slate-500">Lade Training...</div>
          </div>
        )}
      </div>
    </div>
  )
}
