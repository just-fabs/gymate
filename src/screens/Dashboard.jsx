import React, { useEffect, useState } from 'react'
import { db, calcWeight } from '../db/database'
import { useLiveQuery } from 'dexie-react-hooks'

const DAY_NAMES = { 1: 'Tag A', 2: 'Tag B', 3: 'Tag C' }

export default function Dashboard({ onNavigate }) {
  const [week, setWeek] = useState(6)
  const [day, setDay] = useState(1)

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

  return (
    <div className="screen">
      <div className="screen-content">
        {/* Header */}
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-white mb-1">Guten Training, Fabian 💪</h1>
          <p className="text-slate-400 text-sm">SBS Linear Progression</p>
        </div>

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

          {/* Heutige Übungen Preview */}
          {exercises && exercises.length > 0 && (
            <div className="space-y-2 mb-4">
              {exercises.map(e => (
                <div key={e.id} className="flex justify-between items-center
                                           bg-surface-3 rounded-xl px-3 py-2">
                  <span className="text-sm text-slate-200 font-medium">{e.name}</span>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-primary">
                      {calcWeight(e.trainingMax, e.intensity, e.rounding)} kg
                    </span>
                    <span className="text-xs text-slate-500">
                      {e.repsPerSet}×{e.setGoal}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}

          <button
            className="btn-primary"
            onClick={() => onNavigate('workout')}
          >
            Training starten ▶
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
            <div className="value-lg">
              {recentLogs ? recentLogs.length + ' recent' : '–'}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
