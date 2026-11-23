import React, { useMemo, useState } from 'react'
import { Line } from 'react-chartjs-2'
import { sessionE1RM } from '../logic/e1rm'
import { formatWeight } from '../logic/equipment'
import { dayName } from '../logic/program'
import { IconX } from './Icons'

/** Alle Einträge einer Übung über die abgeschlossenen Einheiten, chronologisch. */
export function exerciseTimeline(logs, exerciseId) {
  return (logs ?? [])
    .filter(l => l.completed)
    .map(log => {
      const el = log.exercises?.find(e => e.exerciseId === exerciseId)
      if (!el) return null
      return {
        id: log.id,
        date: log.date,
        ts: log.endedAt ?? log.startedAt ?? Date.parse(log.date) ?? 0,
        week: log.week,
        day: log.day,
        program: log.program ?? 'sbs',
        // Reha: lastreduzierte Einheiten (Faktor) nicht als Leistungseinbruch zeigen
        e1rm: el.rehabFactor != null ? null : sessionE1RM(el),
        rehab: log.rehab ?? null,
        weight: el.weight,
        setsCompleted: el.setsCompleted,
        setGoal: el.setGoal,
        rir: el.rirOnLastSet,
        notes: el.notes,
      }
    })
    .filter(Boolean)
    .sort((a, b) => (a.ts || 0) - (b.ts || 0))
}

const chartOptions = {
  responsive: true,
  maintainAspectRatio: false,
  plugins: { legend: { display: false } },
  scales: {
    x: { grid: { color: '#ffffff10' }, ticks: { color: '#64748b', font: { size: 10 } } },
    y: { grid: { color: '#ffffff10' }, ticks: { color: '#64748b', font: { size: 10 }, callback: v => `${v} kg` } },
  },
}

/**
 * Bottom-Sheet: e1RM-Verlauf und Notiz-Timeline einer beliebigen Übung.
 * Liest ausschließlich vorhandene Logs — keine neue Eingabe, keine DB-Änderung.
 */
export default function ExerciseHistory({ exercises, logs, initialId, onClose }) {
  const [exerciseId, setExerciseId] = useState(initialId ?? exercises?.[0]?.id ?? null)
  const exercise = exercises?.find(e => e.id === exerciseId)
  const rows = useMemo(() => exerciseTimeline(logs, exerciseId), [logs, exerciseId])
  const withE1RM = rows.filter(r => r.e1rm != null)
  const best = withE1RM.length ? Math.max(...withE1RM.map(r => r.e1rm)) : null

  const data = withE1RM.length >= 2 ? {
    labels: withE1RM.map(r => String(r.date ?? '').slice(5)),
    datasets: [{
      label: 'Est. 1RM (kg)',
      data: withE1RM.map(r => r.e1rm),
      borderColor: '#f97316',
      backgroundColor: '#f9731620',
      fill: true,
      tension: 0.3,
      pointBackgroundColor: '#f97316',
      pointRadius: 4,
    }]
  } : null

  return (
    <div className="fixed inset-0 z-[60]">
      <div className="absolute inset-0 bg-black/60" onClick={onClose} />
      <div className="absolute bottom-0 left-0 right-0 max-w-lg mx-auto bg-surface-2 border-t border-x border-rule
                      rounded-t-3xl max-h-[88vh] overflow-y-auto safe-bottom ">
        <div className="sticky top-0 bg-surface-2 px-4 pt-3 pb-2 z-10 border-b border-rule">
          <div className="w-10 h-1 bg-raised rounded-full mx-auto mb-2" />
          <div className="flex justify-between items-center gap-2">
            <h3 className="text-white font-semibold text-lg truncate">Übungs-Historie</h3>
            <button onClick={onClose} className="p-2 text-faint hover:text-white active:scale-90 transition-all">
              <IconX size={16} />
            </button>
          </div>
          <select
            value={exerciseId ?? ''}
            onChange={e => setExerciseId(e.target.value)}
            className="w-full mt-2 mb-1 bg-raised text-white px-3 py-2 rounded-xl border border-rule text-sm outline-none focus:border-white/40"
          >
            {(exercises ?? []).map(e => <option key={e.id} value={e.id}>{e.name}</option>)}
          </select>
        </div>

        <div className="px-4 py-4 space-y-4">
          {rows.length === 0 ? (
            <div className="text-center text-faint text-sm py-8">
              Für diese Übung gibt es noch keine abgeschlossenen Einheiten.
            </div>
          ) : (
            <>
              <div className="flex gap-2">
                <div className="card flex-1 text-center mb-0">
                  <div className="label-sm">Einheiten</div>
                  <div className="value-lg">{rows.length}</div>
                </div>
                <div className="card flex-1 text-center mb-0">
                  <div className="label-sm">Bester e1RM</div>
                  <div className="value-lg">{best ?? '–'}{best ? ' kg' : ''}</div>
                </div>
              </div>

              {data ? (
                <div className="card mb-0">
                  <div className="h-40"><Line data={data} options={chartOptions} /></div>
                </div>
              ) : (
                <div className="text-xs text-faint">
                  Für eine Kurve braucht es mindestens zwei Einheiten mit Sätzen und RIR.
                </div>
              )}

              <div className="space-y-2">
                {[...rows].reverse().map(r => (
                  <div key={`${r.id}-${r.date}`} className="bg-raised rounded-xl px-3 py-2">
                    <div className="flex justify-between items-baseline gap-2">
                      <span className="text-sm text-white font-medium">
                        {r.date} · W{r.week} {dayName(r.day, r.program)}
                      </span>
                      <span className="text-xs text-amber-300 font-semibold">
                        {r.e1rm ? `e1RM ${r.e1rm} kg` : ''}
                      </span>
                    </div>
                    <div className="text-xs text-muted">
                      {formatWeight(exercise, r.weight)} · {r.setsCompleted ?? '–'}/{r.setGoal} Sätze · RIR {r.rir ?? '–'}
                    </div>
                    {r.notes && <div className="text-xs italic text-faint mt-1">„{r.notes}"</div>}
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
