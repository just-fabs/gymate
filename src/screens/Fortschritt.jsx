import React, { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, calcWeight } from '../db/database'
import {
  Chart as ChartJS, LineElement, PointElement, LinearScale,
  CategoryScale, Tooltip, Legend, Filler
} from 'chart.js'
import { Line } from 'react-chartjs-2'
import HistoryView from '../components/HistoryView'
import { calcE1RM, sessionE1RM, countPRs } from '../logic/e1rm'
import { IconStar } from '../components/Icons'

ChartJS.register(LineElement, PointElement, LinearScale, CategoryScale, Tooltip, Legend, Filler)

const MAIN_LIFTS = [
  { id: 'squat',       label: 'Squat',       color: '#6366f1' },
  { id: 'bench_press', label: 'Bench Press', color: '#ec4899' },
  { id: 'deadlift',    label: 'Deadlift',    color: '#f59e0b' },
  { id: 'push_press',  label: 'Push Press',  color: '#10b981' },
]

const CHART_MODES = [
  { key: 'weight', label: 'Gewicht' },
  { key: 'tm',     label: 'Training Max' },
  { key: 'e1rm',   label: 'Est. 1RM' },
]

export default function Fortschritt() {
  const [selectedLift, setSelectedLift] = useState('squat')
  const [chartMode, setChartMode]       = useState('weight')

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

  const chartData = React.useMemo(() => {
    if (!logs || !exercises) return null

    const liftLogs = logs
      .map(log => {
        const el = log.exercises.find(e => e.exerciseId === selectedLift)
        if (!el) return null
        let value
        if (chartMode === 'weight') {
          value = el.weight
        } else if (chartMode === 'tm') {
          value = el.newTrainingMax ?? null
        } else {
          value = sessionE1RM(el) ?? calcE1RM(el.weight, el.repsPerSet)
        }
        if (value === null) return null
        return { week: log.week, day: log.day, value, date: log.date }
      })
      .filter(Boolean)

    if (liftLogs.length === 0) return null

    const lift = MAIN_LIFTS.find(l => l.id === selectedLift)
    const modeLabel = chartMode === 'weight' ? 'Arbeitsgewicht (kg)'
      : chartMode === 'tm' ? 'Training Max (kg)'
      : 'Est. 1RM (kg)'

    return {
      labels: liftLogs.map(l => `W${l.week}${['A','B','C'][l.day - 1]}`),
      datasets: [{
        label: `${lift.label} — ${modeLabel}`,
        data: liftLogs.map(l => l.value),
        borderColor: lift.color,
        backgroundColor: lift.color + '20',
        fill: true,
        tension: 0.3,
        pointBackgroundColor: lift.color,
        pointRadius: 5,
        pointHoverRadius: 7,
      }]
    }
  }, [logs, exercises, selectedLift, chartMode])

  const chartOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { display: false },
      tooltip: {
        backgroundColor: '#2a2a3e',
        titleColor: '#e2e8f0',
        bodyColor: '#94a3b8',
        borderColor: '#6366f1',
        borderWidth: 1,
      }
    },
    scales: {
      x: {
        grid: { color: '#ffffff10' },
        ticks: { color: '#64748b', font: { size: 11 } }
      },
      y: {
        grid: { color: '#ffffff10' },
        ticks: {
          color: '#64748b',
          font: { size: 11 },
          callback: v => `${v} kg`
        }
      }
    }
  }

  const currentWeights = MAIN_LIFTS.map(lift => {
    const ex = exercises?.[lift.id]
    if (!ex) return { ...lift, weight: null, tm: null, e1rm: null }
    const weight = calcWeight(ex.trainingMax, ex.intensity, ex.rounding)
    return {
      ...lift,
      weight,
      tm:   Math.round(ex.trainingMax * 10) / 10,
      e1rm: calcE1RM(weight, ex.repsPerSet),
    }
  })

  const totalSessions = logs?.length ?? 0
  const totalPRs = logs ? countPRs(logs) : 0

  const selectedLiftData = MAIN_LIFTS.find(l => l.id === selectedLift)
  const chartTitle = `${selectedLiftData?.label} — ${
    chartMode === 'weight' ? 'Arbeitsgewicht' :
    chartMode === 'tm'     ? 'Training Max'   : 'Geschätzter 1RM'
  }`

  return (
    <div className="screen">
      <div className="screen-content">
        <h1 className="text-xl font-bold text-white mb-4">Fortschritt</h1>

        {/* Kennzahlen */}
        <div className="grid grid-cols-2 gap-3 mb-3">
          <div className="card text-center mb-0">
            <div className="label-sm">Einheiten gesamt</div>
            <div className="value-lg">{totalSessions}</div>
          </div>
          <div className="card text-center mb-0">
            <div className="label-sm">Rekorde</div>
            <div className="value-lg text-amber-400 flex items-center justify-center gap-1.5">
              <IconStar size={18} /> {totalPRs}
            </div>
          </div>
        </div>

        {/* Historie: Kalender / Liste */}
        <HistoryView />

        {/* Aktuelle TMs */}
        <div className="grid grid-cols-2 gap-2 mb-4">
          {currentWeights.map(lift => (
            <div
              key={lift.id}
              className={`card cursor-pointer transition-all border-2 mb-0
                ${selectedLift === lift.id
                  ? 'border-primary shadow-[0_0_12px_rgba(99,102,241,0.3)]'
                  : 'border-transparent'}`}
              onClick={() => setSelectedLift(lift.id)}
            >
              <div className="label-sm">{lift.label}</div>
              <div className="text-xl font-bold" style={{ color: lift.color }}>
                {lift.weight ?? '–'} kg
              </div>
              <div className="text-xs text-slate-500">TM: {lift.tm ?? '–'} kg</div>
              <div className="text-xs text-slate-600">1RM~ {lift.e1rm ?? '–'} kg</div>
            </div>
          ))}
        </div>

        {/* Chart */}
        <div className="card">
          <h2 className="font-semibold text-white mb-3">{chartTitle}</h2>

          {/* Modus-Toggle */}
          <div className="flex gap-1 bg-surface-3 rounded-xl p-1 mb-3">
            {CHART_MODES.map(({ key, label }) => (
              <button
                key={key}
                onClick={() => setChartMode(key)}
                className={`flex-1 py-1.5 rounded-lg text-xs font-semibold transition-all
                  ${chartMode === key ? 'bg-primary text-white shadow' : 'text-slate-400'}`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="h-52">
            {chartData ? (
              <Line data={chartData} options={chartOptions} />
            ) : (
              <div className="flex items-center justify-center h-full text-slate-500 text-sm">
                {chartMode === 'tm'
                  ? 'Noch keine TM-Daten (erst nach dem ersten abgeschlossenen Workout verfügbar).'
                  : 'Noch keine Daten für diese Übung.'}
              </div>
            )}
          </div>
        </div>

        {/* RIR Übersicht */}
        {logs && logs.length > 0 && exercises && (
          <div className="card mt-2">
            <h2 className="font-semibold text-white mb-3">RIR-Übersicht (letzte 5 Einheiten)</h2>
            <div className="space-y-2">
              {logs.slice(-5).reverse().map(log => {
                const ex = log.exercises.find(e => e.exerciseId === selectedLift)
                if (!ex) return null
                const rirDiff = ex.rirOnLastSet !== null
                  ? ex.rirOnLastSet - ex.lastSetRIRTarget
                  : null
                return (
                  <div key={log.id} className="flex justify-between items-center
                                                bg-surface-3 rounded-xl px-3 py-2">
                    <span className="text-sm text-slate-300">
                      W{log.week} Tag {log.day} — {log.date}
                    </span>
                    <div className="flex items-center gap-3 text-sm">
                      <span className="text-slate-400">
                        {ex.setsCompleted ?? '–'}/{ex.setGoal} Sätze
                      </span>
                      <span className={
                        rirDiff === null ? 'text-slate-500' :
                        rirDiff < 0 ? 'text-red-400' :
                        rirDiff === 0 ? 'text-green-400' : 'text-yellow-400'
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
    </div>
  )
}
