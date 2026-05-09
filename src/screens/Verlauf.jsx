import React, { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/database'

const DAY_NAMES = { 1: 'Tag A', 2: 'Tag B', 3: 'Tag C' }

function formatDuration(ms) {
  if (!ms || ms <= 0) return null
  const totalSecs = Math.floor(ms / 1000)
  const h = Math.floor(totalSecs / 3600)
  const m = Math.floor((totalSecs % 3600) / 60)
  const s = totalSecs % 60
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}min`
  if (m > 0) return `${m}min ${String(s).padStart(2, '0')}s`
  return `${s}s`
}

function RIRDot({ value, target }) {
  if (value === null || value === undefined) return <span className="text-slate-600">–</span>
  const diff = value - target
  const color = diff < 0 ? 'text-red-400' : diff === 0 ? 'text-green-400' : 'text-yellow-400'
  return <span className={`font-bold ${color}`}>{value}</span>
}

function DeleteConfirm({ onConfirm, onCancel }) {
  return (
    <div className="mt-3 border-t border-red-900/40 pt-3 flex items-center justify-between gap-2">
      <span className="text-sm text-red-400">Einheit wirklich löschen?</span>
      <div className="flex gap-2">
        <button
          onClick={onCancel}
          className="px-3 py-1.5 rounded-lg bg-surface-3 text-slate-300 text-sm"
        >
          Abbrechen
        </button>
        <button
          onClick={onConfirm}
          className="px-3 py-1.5 rounded-lg bg-red-700 text-white text-sm font-semibold"
        >
          Löschen
        </button>
      </div>
    </div>
  )
}

export default function Verlauf() {
  const [expandedLog, setExpandedLog] = useState(null)
  const [confirmDelete, setConfirmDelete] = useState(null) // log.id

  const logs = useLiveQuery(async () => {
    const all = await db.workoutLogs.toArray()
    return all
      .filter(l => l.completed)
      .sort((a, b) => (b.week * 10 + b.day) - (a.week * 10 + a.day))
  })

  const exercises = useLiveQuery(async () => {
    const all = await db.exercises.toArray()
    return all.reduce((acc, e) => { acc[e.id] = e; return acc }, {})
  })

  async function deleteLog(id) {
    await db.workoutLogs.delete(id)
    setConfirmDelete(null)
    if (expandedLog === id) setExpandedLog(null)
  }

  // Gruppen nach Woche
  const byWeek = {}
  logs?.forEach(log => {
    if (!byWeek[log.week]) byWeek[log.week] = []
    byWeek[log.week].push(log)
  })
  const sortedWeeks = Object.keys(byWeek).sort((a, b) => b - a).map(Number)

  return (
    <div className="screen">
      <div className="screen-content">
        <h1 className="text-xl font-bold text-white mb-4">Trainingshistorie</h1>

        {sortedWeeks.length === 0 && (
          <div className="text-center text-slate-500 py-12">
            Noch keine abgeschlossenen Einheiten.
          </div>
        )}

        {sortedWeeks.map(week => (
          <div key={week} className="mb-4">
            <div className="flex items-center gap-2 mb-2">
              <div className="h-px flex-1 bg-white/10" />
              <span className="text-xs text-slate-400 uppercase tracking-wider font-medium">
                Woche {week}
              </span>
              <div className="h-px flex-1 bg-white/10" />
            </div>

            {byWeek[week]
              .sort((a, b) => a.day - b.day)
              .map(log => (
                <div key={log.id}
                     className={`card transition-all
                       ${confirmDelete === log.id ? 'border border-red-900/50' : ''}`}>

                  {/* Header-Zeile */}
                  <div className="flex items-center gap-2">
                    <button
                      className="flex-1 flex justify-between items-center"
                      onClick={() => {
                        setExpandedLog(expandedLog === log.id ? null : log.id)
                        setConfirmDelete(null)
                      }}
                    >
                      <div className="text-left">
                        <div className="font-semibold text-white">{DAY_NAMES[log.day]}</div>
                        <div className="text-xs text-slate-500">{log.date}</div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-slate-400">
                          {log.exercises?.length} Übungen
                        </span>
                        {formatDuration(log.endedAt - log.startedAt) && (
                          <span className="text-xs text-slate-500 font-mono">
                            ⏱ {formatDuration(log.endedAt - log.startedAt)}
                          </span>
                        )}
                        <span className="text-slate-500">
                          {expandedLog === log.id ? '▲' : '▼'}
                        </span>
                      </div>
                    </button>

                    {/* Löschen-Button */}
                    <button
                      onClick={() => setConfirmDelete(
                        confirmDelete === log.id ? null : log.id
                      )}
                      className={`ml-2 p-2 rounded-xl transition-all text-lg
                        ${confirmDelete === log.id
                          ? 'bg-red-900/40 text-red-400'
                          : 'text-slate-600 hover:text-red-400 active:scale-90'}`}
                      title="Einheit löschen"
                    >
                      🗑
                    </button>
                  </div>

                  {/* Löschen-Bestätigung */}
                  {confirmDelete === log.id && (
                    <DeleteConfirm
                      onConfirm={() => deleteLog(log.id)}
                      onCancel={() => setConfirmDelete(null)}
                    />
                  )}

                  {/* Detail-Ansicht */}
                  {expandedLog === log.id && exercises && (
                    <div className="mt-3 space-y-2 border-t border-white/10 pt-3">
                      {log.exercises.map(el => {
                        const ex = exercises[el.exerciseId]
                        if (!ex) return null
                        return (
                          <div key={el.exerciseId}
                               className="flex justify-between items-center
                                          bg-surface-3 rounded-xl px-3 py-2">
                            <div>
                              <div className="text-sm text-white font-medium">{ex.name}</div>
                              <div className="text-xs text-slate-500">
                                {el.weight} kg × {el.repsPerSet} Wdh.
                              </div>
                            </div>
                            <div className="text-right">
                              <div className="text-sm">
                                <span className={
                                  el.setsCompleted === el.setGoal ? 'text-green-400' :
                                  el.setsCompleted < el.setGoal ? 'text-red-400' : 'text-white'
                                }>
                                  {el.setsCompleted ?? '–'}
                                </span>
                                <span className="text-slate-500">/{el.setGoal} Sätze</span>
                              </div>
                              <div className="text-xs">
                                RIR: <RIRDot value={el.rirOnLastSet} target={el.lastSetRIRTarget} />
                                <span className="text-slate-600">/{el.lastSetRIRTarget}</span>
                              </div>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
              ))}
          </div>
        ))}
      </div>
    </div>
  )
}
