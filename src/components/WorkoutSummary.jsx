import React, { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/database'
import { collectPRs, strengthGainPct, latestE1RM, weeklyE1RMGain } from '../logic/e1rm'
import { calcWorkoutCalories } from '../logic/calories'
import { autoBackup } from '../logic/backup'
import { IconTrophy, IconStar, IconTrendUp, IconFlame, IconCheck } from './Icons'

function activeDurationMs(log) {
  if (!log?.startedAt || !log?.endedAt) return null
  const ms = log.endedAt - log.startedAt - (log.totalPausedMs ?? 0)
  return ms > 0 ? ms : null
}

function round1(v) { return Math.round(v * 10) / 10 }

/** TM-Zeile: bei Körpergewichtsübungen ist der TM das Zusatzgewicht, nicht die Last. */
function tmLine(ex, exLog) {
  if (ex.equipment !== 'bodyweight') {
    return `TM ${round1(exLog.prevTrainingMax)} → ${round1(exLog.newTrainingMax)} kg`
  }
  return exLog.newTrainingMax > 0 || exLog.prevTrainingMax > 0
    ? `Körpergewicht · Zusatz ${round1(exLog.prevTrainingMax)} → ${round1(exLog.newTrainingMax)} kg`
    : 'Körpergewicht · ohne Zusatzgewicht'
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
  const [weightInput, setWeightInput] = useState('')
  const [weightDone, setWeightDone] = useState(false)
  const [finishing, setFinishing] = useState(false)

  const log = useLiveQuery(() => db.workoutLogs.get(logId), [logId])
  const allLogs = useLiveQuery(() => db.workoutLogs.toArray())
  const exercises = useLiveQuery(async () => {
    const all = await db.exercises.toArray()
    return all.reduce((acc, e) => { acc[e.id] = e; return acc }, {})
  })
  const bodyData = useLiveQuery(async () => (await db.appState.get('bodyData'))?.value)
  const weightLog = useLiveQuery(async () => (await db.appState.get('weightLog'))?.value ?? [])
  const liftGoals = useLiveQuery(async () => (await db.appState.get('liftGoals'))?.value ?? {})
  const autoBackupEnabled = useLiveQuery(async () => (await db.appState.get('autoBackupEnabled'))?.value ?? false)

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

  // Kraftziele: Fortschritt der Haupthebungen dieser Einheit
  const goalLines = log.exercises
    .map(exLog => {
      const ex = exercises[exLog.exerciseId]
      const goal = liftGoals?.[exLog.exerciseId]
      if (!ex || ex.type !== 'main' || !goal) return null
      const current = latestE1RM(allLogs, exLog.exerciseId)
      if (!current) return null
      const pct = Math.min(100, Math.round((current / goal) * 100))
      const rate = weeklyE1RMGain(allLogs, exLog.exerciseId)
      const weeksLeft = rate && rate > 0 && current < goal
        ? Math.ceil((goal - current) / rate)
        : null
      return { id: exLog.exerciseId, name: ex.name, goal, current, pct, weeksLeft }
    })
    .filter(Boolean)

  // Wöchentlicher Gewichts-Check: fragen wenn kein Eintrag oder älter als 7 Tage
  const lastWeightEntry = weightLog?.[weightLog.length - 1]
  const askWeight = weightLog != null && !weightDone && (
    !lastWeightEntry ||
    Date.now() - new Date(lastWeightEntry.date).getTime() > 7 * 86400000
  )

  async function saveWeight() {
    const num = parseFloat(weightInput !== '' ? weightInput : bodyData?.weightKg)
    if (isNaN(num) || num <= 0) return
    const entry = { date: new Date().toISOString().split('T')[0], weightKg: num }
    const list = (weightLog ?? []).filter(e => e.date !== entry.date)
    list.push(entry)
    await db.appState.put({ key: 'weightLog', value: list })
    await db.appState.put({ key: 'bodyData', value: { ...(bodyData ?? {}), weightKg: num } })
    setWeightDone(true)
  }

  async function handleDone() {
    if (finishing) return
    setFinishing(true)
    try {
      if (autoBackupEnabled) await autoBackup()
    } catch (e) { console.error('Auto-Backup fehlgeschlagen', e) }
    onDone()
  }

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

        {log.deload && (
          <div className="card border border-sky-700/40 bg-sky-950/20 text-xs text-sky-200">
            Deload-Einheit — Gewichte um 10 % reduziert, Training Max bleibt unverändert (±0 %).
          </div>
        )}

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
                  {tmLine(ex, exLog)}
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
          <div className="card bg-orange-900/20 border border-primary/30 text-center">
            <span className="text-sm text-orange-200 inline-flex items-center gap-2">
              <IconTrendUp size={16} /> {gain} % stärker seit deiner ersten Einheit
            </span>
          </div>
        )}

        {/* Kraftziele */}
        {goalLines.map(g => (
          <div key={g.id} className="card">
            <div className="flex justify-between items-baseline mb-1.5">
              <span className="text-sm text-white font-semibold">{g.name} — Ziel {g.goal} kg</span>
              <span className={`text-sm font-semibold ${g.pct >= 100 ? 'text-green-400' : 'text-orange-300'}`}>
                {g.pct} %
              </span>
            </div>
            <div className="h-2 bg-surface-3 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${g.pct >= 100 ? 'bg-green-500' : 'bg-primary'}`}
                style={{ width: `${g.pct}%` }}
              />
            </div>
            <div className="text-xs text-slate-500 mt-1.5">
              {g.pct >= 100
                ? 'Ziel erreicht — Zeit für ein neues!'
                : `e1RM ${g.current} kg${g.weeksLeft && g.weeksLeft <= 52 ? ` · bei aktuellem Tempo ≈ noch ${g.weeksLeft} Woche${g.weeksLeft > 1 ? 'n' : ''}` : ''}`}
            </div>
          </div>
        ))}

        {/* Wöchentlicher Gewichts-Check */}
        {askWeight && (
          <div className="card border border-white/10">
            <div className="text-sm text-white font-semibold mb-1">Wöchentlicher Check</div>
            <div className="text-xs text-slate-500 mb-3">Aktuelles Körpergewicht? Fließt in Kalorien und relative Kraft ein.</div>
            <div className="flex gap-2 items-center">
              <input
                type="number"
                value={weightInput}
                onChange={e => setWeightInput(e.target.value)}
                placeholder={bodyData?.weightKg ? String(bodyData.weightKg) : 'kg'}
                className="flex-1 bg-surface-3 text-white text-center px-3 py-2 rounded-xl
                           border border-white/10 outline-none focus:border-primary/50"
                step="0.1"
                min="0"
              />
              <span className="text-slate-500 text-sm">kg</span>
              <button
                onClick={saveWeight}
                className="px-4 py-2 rounded-xl bg-primary text-white text-sm font-semibold active:scale-95 transition-all flex items-center gap-1.5"
              >
                <IconCheck size={13} /> Speichern
              </button>
              <button
                onClick={() => setWeightDone(true)}
                className="px-3 py-2 rounded-xl bg-surface-3 text-slate-400 text-sm active:scale-95 transition-all"
              >
                Später
              </button>
            </div>
          </div>
        )}

        <button className="btn-primary mt-2" onClick={handleDone} disabled={finishing}>
          {finishing ? '...' : 'Fertig'}
        </button>
      </div>
    </div>
  )
}
