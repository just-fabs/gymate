import React, { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/database'
import { planEntry } from '../logic/autoregulation'
import {
  Chart as ChartJS, LineElement, PointElement, LinearScale, BarElement,
  CategoryScale, Tooltip, Legend, Filler
} from 'chart.js'
import { Line, Bar } from 'react-chartjs-2'
import HistoryView from '../components/HistoryView'
import ExerciseHistory from '../components/ExerciseHistory'
import { calcE1RM, sessionE1RM, countPRs, latestE1RM } from '../logic/e1rm'
import PageHeader from '../components/PageHeader'
import { StatGrid, StatTile } from '../components/StatTile'
import { chartOptions, lineStyle, LINE, BAR } from '../components/chartTheme'
import { IconBarbell, IconChart, IconFlame, IconList, IconTrendUp, IconTrophy } from '../components/Icons'
import { dayName } from '../logic/program'
import { weeklyTonnage, setsByMuscleGroup } from '../logic/stats'

ChartJS.register(LineElement, PointElement, LinearScale, BarElement, CategoryScale, Tooltip, Legend, Filler)

const MAIN_LIFTS = [
  { id: 'squat',       label: 'Squat' },
  { id: 'bench_press', label: 'Bench Press' },
  { id: 'deadlift',    label: 'Deadlift' },
  { id: 'push_press',  label: 'Push Press' },
]

const KG_OPTIONS = chartOptions('kg')

const CHART_MODES = [
  { key: 'weight', label: 'Gewicht' },
  { key: 'tm',     label: 'Training Max' },
  { key: 'e1rm',   label: 'Est. 1RM' },
]

export default function Fortschritt({ onNavigate }) {
  const [selectedLift, setSelectedLift] = useState('squat')
  const [chartMode, setChartMode]       = useState('weight')
  const [historyFor, setHistoryFor]     = useState(null)

  const logs = useLiveQuery(async () => {
    const all = await db.workoutLogs.toArray()
    return all.filter(l => l.completed).sort((a, b) =>
      (a.week * 10 + a.day) - (b.week * 10 + b.day)
    )
  })

  const exercises = useLiveQuery(async () => {
    const all = await db.exercises.toArray()
    return all.reduce((acc, e) => { acc[e.id] = e; return acc }, {})
  })
  const liftGoals = useLiveQuery(async () => (await db.appState.get('liftGoals'))?.value ?? {})
  const weightLog = useLiveQuery(async () => (await db.appState.get('weightLog'))?.value ?? [])
  const bodyData = useLiveQuery(async () => (await db.appState.get('bodyData'))?.value)
  const program = useLiveQuery(async () => (await db.appState.get('program'))?.value ?? 'sbs')
  const pauseDeload = useLiveQuery(async () => (await db.appState.get('pauseDeload'))?.value ?? null)

  const chartData = React.useMemo(() => {
      if (!logs || !exercises) return null

      const liftLogs = logs
        .map(log => {
          const el = log.exercises.find(e => e.exerciseId === selectedLift)
          if (!el) return null
          // Reha: lastreduzierte Einheiten (Faktor) sähen wie ein Leistungseinbruch aus
          if (el.rehabFactor != null) return null
          let value
          if (chartMode === 'weight') {
            value = el.weight
          } else if (chartMode === 'tm') {
            value = el.newTrainingMax ?? null
          } else {
            value = sessionE1RM(el) ?? calcE1RM(el.weight, el.repsPerSet)
          }
          if (value === null) return null
          // Echte Kalenderzeit statt nur Programm-Woche: startedAt als Zeitbasis,
          // daraus kurzes Datums-Label für eine zeitlich korrekte Fortschrittskurve.
          const ts = log.endedAt ?? log.startedAt ?? Date.parse(log.date)
          // "Tag " weglassen hält das Achsen-Label kurz: W3 A (SBS) bzw. W3 Push (PPL)
          const dn = dayName(log.day, log.program ?? 'sbs').replace('Tag ', '')
          return { week: log.week, day: log.day, value, date: log.date, ts, wlabel: `W${log.week} ${dn}` }
        })
        .filter(Boolean)
        .sort((a, b) => (a.ts || 0) - (b.ts || 0))

      if (liftLogs.length === 0) return null

      const lift = MAIN_LIFTS.find(l => l.id === selectedLift)
      const modeLabel = chartMode === 'weight' ? 'Arbeitsgewicht (kg)'
        : chartMode === 'tm' ? 'Training Max (kg)'
        : 'Est. 1RM (kg)'

      return {
        labels: liftLogs.map(l => l.date ? `${l.wlabel} · ${String(l.date).slice(5)}` : l.wlabel),
        datasets: [{
          label: `${lift.label} — ${modeLabel}`,
          data: liftLogs.map(l => l.value),
          ...lineStyle,
        }]
      }
    }, [logs, exercises, selectedLift, chartMode])

  const currentWeights = MAIN_LIFTS.map(lift => {
    const ex = exercises?.[lift.id]
    if (!ex) return { ...lift, weight: null, tm: null, e1rm: null, goal: null, goalPct: null }
    // Gleiche Quelle wie Dashboard/Einheit (PPL-Schema, Deload-Faktor) — erst wenn alles geladen ist
    const weight = logs && program !== undefined && pauseDeload !== undefined
      ? planEntry(ex, program, logs, pauseDeload?.factor ?? 1).weight
      : null
    const e1rm = (logs ? latestE1RM(logs, lift.id) : null) ?? calcE1RM(weight, ex.repsPerSet)
    const goal = liftGoals?.[lift.id] ?? null
    return {
      ...lift,
      weight,
      tm:   Math.round(ex.trainingMax * 10) / 10,
      e1rm,
      goal,
      goalPct: goal && e1rm ? Math.min(100, Math.round((e1rm / goal) * 100)) : null,
    }
  })

  // Körpergewichts-Verlauf
  const lastWeight = weightLog?.length ? weightLog[weightLog.length - 1].weightKg : bodyData?.weightKg ?? null
  const weightChartData = weightLog?.length >= 2 ? {
    labels: weightLog.map(e => e.date.slice(5)),
    datasets: [{
      label: 'Körpergewicht (kg)',
      data: weightLog.map(e => e.weightKg),
      ...lineStyle,
    }]
  } : null

  const totalSessions = logs?.length ?? 0
  const totalPRs = logs ? countPRs(logs, exercises) : 0

  // Volumen & Satzverteilung
  const currentWeek = useLiveQuery(async () => (await db.appState.get('currentWeek'))?.value ?? null)
  const tonnage = React.useMemo(() => weeklyTonnage(logs ?? []).slice(-8), [logs])
  const weekSets = React.useMemo(
    () => (currentWeek != null ? setsByMuscleGroup(logs ?? [], exercises ?? {}, currentWeek) : []),
    [logs, exercises, currentWeek]
  )
  const lastTonnage = tonnage[tonnage.length - 1]
  const maxSets = weekSets[0]?.sets ?? 0
  const tonnageData = tonnage.length > 0 ? {
    labels: tonnage.map(t => `W${t.week}`),
    datasets: [{
      label: 'Volumen (kg)',
      data: tonnage.map(t => t.tonnage),
      backgroundColor: tonnage.map((_, i) => i === tonnage.length - 1 ? LINE : BAR),
      borderWidth: 0,
      borderRadius: 4,
    }]
  } : null

  const selectedLiftData = MAIN_LIFTS.find(l => l.id === selectedLift)
  const chartTitle = `${selectedLiftData?.label} — ${
    chartMode === 'weight' ? 'Arbeitsgewicht' :
    chartMode === 'tm'     ? 'Training Max'   : 'Geschätzter 1RM'
  }`

  return (
    <div className="screen">
      <div className="screen-content">
        <PageHeader
          active="fortschritt" onNavigate={onNavigate} title="Fortschritt"
          summary={!logs ? 'Daten werden geladen…' : totalSessions === 0
            ? 'Noch keine abgeschlossene Einheit.'
            : `${totalSessions} ${totalSessions === 1 ? 'Einheit' : 'Einheiten'} abgeschlossen, ${totalPRs} ${totalPRs === 1 ? 'Rekord' : 'Rekorde'} erreicht.`}
        />

        <StatGrid>
          <StatTile Icon={IconBarbell} value={totalSessions} label="Einheiten gesamt" />
          <StatTile Icon={IconTrophy} value={totalPRs} label="Rekorde" />
          <StatTile Icon={IconChart} value={lastTonnage ? (lastTonnage.tonnage / 1000).toLocaleString('de-DE', { maximumFractionDigits: 1 }) : '–'}
            unit={lastTonnage ? 't' : null} label={lastTonnage ? `Volumen Woche ${lastTonnage.week}` : 'Volumen'} />
          <StatTile Icon={IconFlame} value={lastWeight ? lastWeight.toLocaleString('de-DE') : '–'} unit={lastWeight ? 'kg' : null} label="Körpergewicht" />
        </StatGrid>

        {/* Ab 897 px zwei Spalten; darunter eine, mit der Historie zuerst */}
        <div className="flex flex-col wide:grid wide:grid-cols-2 wide:gap-5 wide:items-start">
        <div className="contents wide:block wide:min-w-0">
        {/* Aktuelle TMs */}
        <div className="grid grid-cols-2 gap-3 mb-5">
          {currentWeights.map(lift => (
            <div
              key={lift.id}
              role="button" tabIndex={0} aria-pressed={selectedLift === lift.id}
              className={`card cursor-pointer transition-colors !mb-0 ${selectedLift === lift.id ? '!border-primary !bg-primary/10' : ''}`}
              onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelectedLift(lift.id) } }}
              onClick={() => setSelectedLift(lift.id)}
            >
              <div className="label-sm">{lift.label}</div>
              <div className="text-xl font-bold text-white num">
                {lift.weight ?? '–'} kg
              </div>
              <div className="text-xs text-faint">TM: {lift.tm ?? '–'} kg</div>
              <div className="text-xs text-faint">1RM~ {lift.e1rm ?? '–'} kg</div>
              {lift.goalPct !== null && (
                <div className="mt-2">
                  <div className="bar-track">
                    <div
                      className="bar-fill"
                      style={{ width: `${lift.goalPct}%` }}
                    />
                  </div>
                  <div className={`text-xs mt-0.5 ${lift.goalPct >= 100 ? 'text-positive' : 'text-faint'}`}>
                    {lift.goalPct} % von {lift.goal} kg
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>

        {/* Chart */}
        <div className="card">
          <h2 className="card-title mb-3"><IconTrendUp size={18} /> {chartTitle}</h2>

          {/* Modus-Toggle */}
          <div className="flex gap-5 border-b border-rule mb-3" role="tablist">
            {CHART_MODES.map(({ key, label }) => (
              <button
                key={key}
                role="tab"
                aria-selected={chartMode === key}
                onClick={() => setChartMode(key)}
                className={`min-h-[44px] -mb-px text-sm font-medium border-b-2 transition-colors
                  ${chartMode === key ? 'text-primary-light border-primary' : 'text-faint border-transparent'}`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="h-52">
            {chartData ? (
              <Line data={chartData} options={KG_OPTIONS} />
            ) : (
              <div className="flex items-center justify-center h-full text-faint text-sm">
                {chartMode === 'tm'
                  ? 'Noch keine TM-Daten (erst nach dem ersten abgeschlossenen Workout verfügbar).'
                  : 'Noch keine Daten für diese Übung.'}
              </div>
            )}
          </div>

          <button
            onClick={() => setHistoryFor(selectedLift)}
            className="btn-secondary w-full mt-3 h-11 text-sm"
          >
            Übungs-Historie & Notizen
          </button>
        </div>

        {/* Körpergewicht */}
        {(weightChartData || lastWeight) && (
          <div className="card">
            <div className="flex justify-between items-baseline mb-3">
              <h2 className="card-title"><IconFlame size={18} /> Körpergewicht</h2>
              {lastWeight && (
                <span className="text-sm font-semibold text-muted">{lastWeight} kg</span>
              )}
            </div>
            {weightChartData ? (
              <div className="h-40">
                <Line data={weightChartData} options={KG_OPTIONS} />
              </div>
            ) : (
              <div className="text-xs text-faint">
                Noch zu wenige Einträge für eine Kurve — nach jeder Woche fragt der Abschluss-Screen einmal nach deinem Gewicht.
              </div>
            )}
            {lastWeight && currentWeights.find(l => l.id === selectedLift)?.e1rm && (
              <div className="mt-3 text-xs text-muted bg-raised rounded-xl px-3 py-2">
                Relative Kraft ({selectedLiftData?.label}):{' '}
                <span className="text-white font-semibold">
                  {Math.round((currentWeights.find(l => l.id === selectedLift).e1rm / lastWeight) * 100) / 100}× Körpergewicht
                </span>
              </div>
            )}
          </div>
        )}

        {/* RIR Übersicht */}
        {logs && logs.length > 0 && exercises && (
          <div className="card">
            <h2 className="card-title mb-3"><IconList size={18} /> RIR-Übersicht (letzte 5 Einheiten)</h2>
            <div className="space-y-2">
              {logs.slice(-5).reverse().map(log => {
                const ex = log.exercises.find(e => e.exerciseId === selectedLift)
                if (!ex) return null
                const rirDiff = ex.rirOnLastSet !== null
                  ? ex.rirOnLastSet - ex.lastSetRIRTarget
                  : null
                return (
                  <div key={log.id} className="flex justify-between items-center
                                                bg-raised rounded-xl px-3 py-2">
                    <span className="text-sm text-muted">
                      W{log.week} {dayName(log.day, log.program ?? 'sbs')} — {log.date}
                    </span>
                    <div className="flex items-center gap-3 text-sm">
                      <span className="text-muted">
                        {ex.setsCompleted ?? '–'}/{ex.setGoal} Sätze
                      </span>
                      <span className={
                        rirDiff === null ? 'text-faint' :
                        rirDiff < 0 ? 'text-negative' :
                        rirDiff === 0 ? 'text-positive' : 'text-warning'
                      }>
                        RIR {ex.rirOnLastSet ?? '–'}
                      </span>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        </div>
        <div className="contents wide:block wide:min-w-0">
        <div className="order-first wide:order-none"><HistoryView /></div>

        {/* Trainingsvolumen pro Woche */}
        {tonnageData && (
          <div className="card">
            <div className="flex justify-between items-baseline mb-3">
              <h2 className="card-title"><IconChart size={18} /> Volumen pro Woche</h2>
              <span className="text-xs text-faint">Gewicht × Sätze × Wdh.</span>
            </div>
            <div className="h-40">
              <Bar data={tonnageData} options={KG_OPTIONS} />
            </div>
          </div>
        )}

        {/* Sätze je Muskelgruppe (laufende Woche) */}
        {weekSets.length > 0 && (
          <div className="card">
            <div className="flex justify-between items-baseline mb-3">
              <h2 className="card-title"><IconBarbell size={18} /> Sätze je Muskelgruppe</h2>
              <span className="text-xs text-faint">Woche {currentWeek}</span>
            </div>
            <div className="space-y-2">
              {weekSets.map(g => (
                <div key={g.group}>
                  <div className="flex justify-between text-xs mb-0.5">
                    <span className="text-muted">{g.label}</span>
                    <span className="text-muted font-semibold">{g.sets}</span>
                  </div>
                  <div className="bar-track">
                    <div
                      className="bar-fill"
                      style={{ width: `${maxSets ? (g.sets / maxSets) * 100 : 0}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        </div>
        </div>

        {historyFor && (
          <ExerciseHistory
            exercises={Object.values(exercises ?? {})}
            logs={logs}
            initialId={historyFor}
            onClose={() => setHistoryFor(null)}
          />
        )}
      </div>
    </div>
  )
}
