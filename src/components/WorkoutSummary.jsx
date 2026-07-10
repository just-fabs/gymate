import React from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/database'
import { collectPRs, strengthGainPct } from '../logic/e1rm'
import { calcWorkoutCalories } from '../logic/calories'
import { IconTrophy, IconStar, IconTrendUp, IconFlame } from './Icons'

function activeDurationMs(log) {
  if (!log?.startedAt || !log?.endedAt) return null
  const ms = log.endedAt - log.startedAt - (log.totalPausedMs ?? 0)
  return ms > 0 ? ms : null
}

function tmChangePct(exLog) {
  if (exLog.prevTrainingMax == null || exLog.newTrainingMax == null || exLog.prevTrainingMax === 0) return null
  return Math.round((exLog.newTrainingMax / exLog.prevTrainingMax - 1) * 1000) / 10
}

/**
 * Abschluss-Screen nach einer Einheit: TM-Änderungen, e1RM-Rekorde
 * und der Gesamtfortschritt seit der ersten Einheit.
 */
export default function WorkoutSummary({ logId, onDone }) {
  const log = useLiveQuery(() => db.workoutLogs.get(logId), [logId])
  const allLogs = useLiveQuery(() => db.workoutLogs.toArray())
  const exercises = useLiveQuery(async () => {
    const all = await db.exercises.toArray()
    return all.reduce((acc, e) => { acc[e.id] = e; return acc }, {})
  })
  const bodyData = useLiveQuery(async () => (await db.appState.get('bodyData'))?.value)

  if (!log || !allLogs || !exercises) {
    return (
      <div className="screen items-center justify-center">
        <div className="text-slate-500">Speichere...</div>
      </div>
    )
  }

  const prs = collectPRs(allLogs, log)
  const gain = strengthGainPct(allLogs, exercises)
  const durationMs = activeDurationMs(log)
  const duration = durationMs ? `${Math.max(1, Math.round(durationMs / 60000))} min` : null
  const calories = calcWorkoutCalories(bodyData ?? {}, durationMs)
  const rows = log.exercises.filter(e => e.newTrainingMax != null)
  const skippedCount = log.exercises.length - rows.length

  return (
    <div className="screen">
      <div className="screen-content">
        <div className="text-center pt-6 pb-4">
          <div className="w-14 h-14 rounded-full bg-primary/20 mx-auto flex items-center justify-center text-primary">
            <IconTrophy size={28} />
          </div>
          <h2 className="text-2xl font-bold text-white mt-3">Stark, Fabian.</h2>
          <p className="text-sm text-slate-400">
            Einheit abgeschlossen{duration ? ` · ${duration}` : ''}
          </p>
          {calories !== null && (
            <div className="mt-2 inline-flex items-center gap-1.5 text-sm font-semibold text-orange-300 bg-orange-900/25 px-3 py-1.5 rounded-full">
              <IconFlame size={14} /> ~{calories} kcal verbrannt
            </div>
          )}
          {calories === null && durationMs && (
            <p className="mt-2 text-xs text-slate-600">
              Für eine Kalorienschätzung Körperdaten in den Einstellungen ergänzen.
            </p>
          )}
        </div>

        {rows.map(exLog => {
          const ex = exercises[exLog.exerciseId]
          if (!ex) return null
          const pct = tmChangePct(exLog)
          const pr = prs[exLog.exerciseId]
          return (
            <div key={exLog.exerciseId}
                 className={`card flex justify-between items-center ${pr ? 'border border-amber-600/40' : ''}`}>
              <div>
                <div className="text-sm text-white font-semibold">{ex.name}</div>
                <div className="text-xs text-slate-500">
                  TM {Math.round(exLog.prevTrainingMax * 10) / 10} → {Math.round(exLog.newTrainingMax * 10) / 10} kg
                  {pr ? ` · e1RM ${pr} kg` : ''}
                </div>
              </div>
              <div className="flex items-center gap-2">
                {pr && (
                  <span className="flex items-center gap-1 text-xs font-semibold text-amber-400 bg-amber-900/30 px-2 py-1 rounded-full">
                    <IconStar size={11} /> Rekord
                  </span>
                )}
                {pct !== null && (
                  <span className={`text-sm font-semibold ${
                    pct > 0 ? 'text-green-400' : pct < 0 ? 'text-orange-400' : 'text-slate-400'
                  }`}>
                    {pct > 0 ? '+' : ''}{pct} %
                  </span>
                )}
              </div>
            </div>
          )
        })}

        {skippedCount > 0 && (
          <div className="text-center text-xs text-slate-600 mb-2">
            {skippedCount} Übung{skippedCount > 1 ? 'en' : ''} ohne Wertung übersprungen
          </div>
        )}

        {gain !== null && gain > 0 && (
          <div className="card bg-indigo-900/20 border border-primary/30 text-center">
            <span className="text-sm text-indigo-200 inline-flex items-center gap-2">
              <IconTrendUp size={16} /> {gain} % stärker seit deiner ersten Einheit
            </span>
          </div>
        )}

        <button className="btn-primary mt-2" onClick={onDone}>
          Fertig
        </button>
      </div>
    </div>
  )
}
