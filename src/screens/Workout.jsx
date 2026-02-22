import React, { useEffect, useState, useCallback } from 'react'
import { db } from '../db/database'
import { useLiveQuery } from 'dexie-react-hooks'
import WorkoutCard from '../components/WorkoutCard'
import { completeWorkout, getOrCreateActiveLog } from '../logic/autoregulation'

const DAY_NAMES = { 1: 'Tag A', 2: 'Tag B', 3: 'Tag C' }

export default function Workout({ onNavigate }) {
  const [week, setWeek] = useState(6)
  const [day, setDay] = useState(1)
  const [logId, setLogId] = useState(null)
  const [completing, setCompleting] = useState(false)
  const [done, setDone] = useState(false)
  const [refreshTick, setRefreshTick] = useState(0)

  useEffect(() => {
    async function init() {
      const w = await db.appState.get('currentWeek')
      const d = await db.appState.get('currentDay')
      const currentWeek = w?.value ?? 6
      const currentDay = d?.value ?? 1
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

  const allDone = log?.exercises?.every(e =>
    e.setsCompleted !== null && e.rirOnLastSet !== null
  )

  async function handleComplete() {
    if (!logId || completing) return
    setCompleting(true)
    try {
      const freq = (await db.appState.get('frequency'))?.value ?? 3
      const result = await completeWorkout(logId, freq)
      setDone(true)
      // Nach kurzer Pause zu Dashboard navigieren
      setTimeout(() => onNavigate('dashboard'), 2000)
    } catch (e) {
      console.error(e)
    } finally {
      setCompleting(false)
    }
  }

  if (done) {
    return (
      <div className="screen items-center justify-center">
        <div className="text-center px-8">
          <div className="text-6xl mb-4">🎉</div>
          <h2 className="text-2xl font-bold text-white mb-2">Einheit abgeschlossen!</h2>
          <p className="text-slate-400">Training Maxes wurden angepasst.</p>
          <p className="text-slate-500 text-sm mt-2">Weiter zu Dashboard...</p>
        </div>
      </div>
    )
  }

  return (
    <div className="screen">
      {/* Header */}
      <div className="px-4 pt-4 pb-2 flex justify-between items-center">
        <div>
          <h1 className="text-xl font-bold text-white">
            Woche {week} — {DAY_NAMES[day]}
          </h1>
          <p className="text-xs text-slate-500">
            {log?.exercises?.filter(e => e.setsCompleted !== null).length ?? 0} /
            {log?.exercises?.length ?? 0} Übungen eingetragen
          </p>
        </div>
        <div className="text-sm text-slate-400">{log?.date}</div>
      </div>

      {/* Fortschrittsbalken */}
      {log && (
        <div className="px-4 mb-2">
          <div className="h-1 bg-surface-3 rounded-full overflow-hidden">
            <div
              className="h-full bg-primary rounded-full transition-all duration-500"
              style={{
                width: `${log.exercises.length
                  ? (log.exercises.filter(e => e.setsCompleted !== null).length /
                     log.exercises.length * 100)
                  : 0}%`
              }}
            />
          </div>
        </div>
      )}

      {/* Cards */}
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
              />
            ))}

            {/* Abschließen-Button */}
            <div className="mt-2">
              {allDone ? (
                <button
                  className="btn-primary bg-green-600 hover:bg-green-700"
                  onClick={handleComplete}
                  disabled={completing}
                >
                  {completing ? 'Wird gespeichert...' : '✓ Einheit abschließen'}
                </button>
              ) : (
                <div className="text-center text-slate-500 text-sm py-4">
                  Alle Übungen eintragen, um die Einheit abzuschließen.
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
