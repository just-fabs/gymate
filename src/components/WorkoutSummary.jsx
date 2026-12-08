import React, { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/database'
import { collectPRs, strengthGainPct, latestE1RM, weeklyE1RMGain } from '../logic/e1rm'
import { calcWorkoutCalories } from '../logic/calories'
import { autoBackup, localDate } from '../logic/backup'
import { activeDurationMs } from '../logic/stats'
import { IconTrophy, IconStar, IconTrendUp, IconFlame, IconCheck } from './Icons'
import { rehabInEffect } from '../logic/rehab'
import { buildPlan, durationLabel } from '../logic/rehabBlock'
import { cardState } from '../logic/rehabStore'
import { primeAudio } from '../logic/pause'
import { useRehabDaily, useRehabDay } from './RehabTodayCard'
import { GkPainCard } from './RehabCheck'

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
export default function WorkoutSummary({ logId, onDone, onStartRehab }) {
  const [attachLater, setAttachLater] = useState(false)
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
  // Reha: Karte „Kurzblock jetzt anhängen?“ (nur wenn Reha an und der Kurzblock heute noch offen ist)
  const rehabCtx = useLiveQuery(async () => ({
    program: (await db.appState.get('program'))?.value ?? 'sbs',
    rehab: (await db.appState.get('rehab'))?.value ?? null,
  }))
  const rehabDaily = useRehabDaily()
  const rehabToday = useRehabDay()

  if (!log || !allLogs || !exercises) {
    return (
      <div className="screen items-center justify-center">
        <div className="text-faint">Speichere...</div>
      </div>
    )
  }

  const prs = collectPRs(allLogs, log, exercises)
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
    const entry = { date: localDate(), weightKg: num }
    const list = (weightLog ?? []).filter(e => e.date !== entry.date)
    list.push(entry)
    await db.appState.put({ key: 'weightLog', value: list })
    await db.appState.put({ key: 'bodyData', value: { ...(bodyData ?? {}), weightKg: num } })
    setWeightDone(true)
  }

  async function handleDone(then = onDone) {
    if (finishing) return
    setFinishing(true)
    try {
      if (autoBackupEnabled) await autoBackup()
    } catch (e) { console.error('Auto-Backup fehlgeschlagen', e) }
    then()
  }

  const attachRehab = !attachLater && rehabCtx && rehabDaily && onStartRehab
    && rehabInEffect(rehabCtx.program, rehabCtx.rehab)
    && ['open', 'partial'].includes(cardState({ logs: rehabDaily.logs, session: rehabDaily.session, today: rehabToday }))

  return (
    <div className="screen">
      <div className="screen-content">
        <div className="text-center pt-6 pb-4">
          <div className="w-14 h-14 rounded-full bg-primary mx-auto flex items-center justify-center text-black">
            <IconTrophy size={28} />
          </div>
          <h2 className="text-2xl font-semibold text-white mt-3">Stark, Fabian.</h2>
          <p className="text-sm text-muted">
            Einheit abgeschlossen{duration ? ` · ${duration}` : ''}
          </p>
          {calories !== null && (
            <div className="mt-2 inline-flex items-center gap-1.5 text-sm font-semibold text-muted bg-raised px-3 py-1.5 rounded-full">
              <IconFlame size={14} /> ~{calories} kcal verbrannt
            </div>
          )}
          {calories === null && durationMs && (
            <p className="mt-2 text-xs text-faint">
              Für eine Kalorienschätzung Körperdaten in den Einstellungen ergänzen.
            </p>
          )}
        </div>

        {/* Reha: Schmerz beim Training (Spec 17) — speist Rückstufungs-Banner und Morgenabfrage */}
        {log.rehab && <GkPainCard log={log} exercises={exercises} />}

        {attachRehab && (
          <div className="card" data-testid="reha-attach">
            <div className="text-base font-medium text-white">Kurzblock jetzt anhängen?</div>
            <div className="text-xs text-faint mt-0.5">
              Heute noch offen · {durationLabel(buildPlan(rehabCtx.rehab, rehabDaily.prefs, rehabDaily.prefs.optionalToday?.day === rehabToday ? rehabDaily.prefs.optionalToday.id : null))} · du bist warm
            </div>
            <div className="flex gap-2 mt-3">
              <button
                className="flex-1 h-11 rounded-full bg-white text-black text-sm font-semibold active:scale-[.98] transition-transform"
                disabled={finishing}
                onClick={() => { primeAudio(); handleDone(onStartRehab) }}
              >Jetzt starten</button>
              <button className="btn-secondary h-11 px-5" onClick={() => setAttachLater(true)}>Später</button>
            </div>
          </div>
        )}

        {log.deload && (
          <div className="card bg-raised text-xs text-muted">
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
                 className={`card flex justify-between items-center ${pr ? 'border' : ''}`}>
              <div>
                <div className="text-sm text-white font-semibold">{ex.name}</div>
                <div className="text-xs text-faint">
                  {tmLine(ex, exLog)}
                  {pr ? ` · e1RM ${pr} kg` : ''}
                </div>
              </div>
              <div className="flex items-center gap-2">
                {pr && (
                  <span className="flex items-center gap-1 text-xs font-semibold text-amber-300 bg-raised px-2 py-1 rounded-full">
                    <IconStar size={11} /> Rekord
                  </span>
                )}
                {pct !== null && (
                  <span className={`text-sm font-semibold ${
                    pct > 0 ? 'text-positive' : pct < 0 ? 'text-muted' : 'text-muted'
                  }`}>
                    {pct > 0 ? '+' : ''}{pct} %
                  </span>
                )}
              </div>
            </div>
          )
        })}

        {skippedCount > 0 && (
          <div className="text-center text-xs text-faint mb-2">
            {skippedCount} Übung{skippedCount > 1 ? 'en' : ''} ohne Wertung übersprungen
          </div>
        )}

        {gain !== null && gain > 0 && (
          <div className="card bg-raised border border-primary/30 text-center">
            <span className="text-sm text-muted inline-flex items-center gap-2">
              <IconTrendUp size={16} /> {gain} % stärker seit deiner ersten Einheit
            </span>
          </div>
        )}

        {/* Kraftziele */}
        {goalLines.map(g => (
          <div key={g.id} className="card">
            <div className="flex justify-between items-baseline mb-1.5">
              <span className="text-sm text-white font-semibold">{g.name} — Ziel {g.goal} kg</span>
              <span className={`text-sm font-semibold ${g.pct >= 100 ? 'text-positive' : 'text-muted'}`}>
                {g.pct} %
              </span>
            </div>
            <div className="h-2 bg-raised rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${g.pct >= 100 ? "bg-positive" : "bg-[#8a8784]"}`}
                style={{ width: `${g.pct}%` }}
              />
            </div>
            <div className="text-xs text-faint mt-1.5">
              {g.pct >= 100
                ? 'Ziel erreicht — Zeit für ein neues!'
                : `e1RM ${g.current} kg${g.weeksLeft && g.weeksLeft <= 52 ? ` · bei aktuellem Tempo ≈ noch ${g.weeksLeft} Woche${g.weeksLeft > 1 ? 'n' : ''}` : ''}`}
            </div>
          </div>
        ))}

        {/* Wöchentlicher Gewichts-Check */}
        {askWeight && (
          <div className="card border border-rule">
            <div className="text-sm text-white font-semibold mb-1">Wöchentlicher Check</div>
            <div className="text-xs text-faint mb-3">Aktuelles Körpergewicht? Fließt in Kalorien und relative Kraft ein.</div>
            <div className="flex gap-2 items-center">
              <input
                type="number"
                value={weightInput}
                onChange={e => setWeightInput(e.target.value)}
                placeholder={bodyData?.weightKg ? String(bodyData.weightKg) : 'kg'}
                className="flex-1 bg-raised text-white text-center px-3 py-2 rounded-xl
                           border border-rule outline-none focus:border-white/40"
                step="0.1"
                min="0"
              />
              <span className="text-faint text-sm">kg</span>
              <button
                onClick={saveWeight}
                className="px-4 py-2 rounded-xl bg-white text-black text-sm font-semibold active:scale-95 transition-all flex items-center gap-1.5"
              >
                <IconCheck size={13} /> Speichern
              </button>
              <button
                onClick={() => setWeightDone(true)}
                className="px-3 py-2 rounded-xl bg-raised text-muted text-sm active:scale-95 transition-all"
              >
                Später
              </button>
            </div>
          </div>
        )}

        <button className="btn-primary mt-2" onClick={() => handleDone()} disabled={finishing}>
          {finishing ? '...' : 'Fertig'}
        </button>
      </div>
    </div>
  )
}
