import React, { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/database'
import {
  IconCalendar, IconList, IconChevronLeft, IconChevronRight,
  IconChevronDown, IconChevronUp, IconTrash, IconClock
} from './Icons'
import { formatWeight } from '../logic/equipment'
import { dayName } from '../logic/program'
import LogNachtragen from './LogNachtragen'

// Kurzform für das Kalender-Badge — pro Programm, damit PPL nicht als A/B/C erscheint.
const DAY_BADGE = {
  sbs: { 1: 'A', 2: 'B', 3: 'C' },
  ppl: { 1: 'Pu', 2: 'Pl', 3: 'L' }
}
const DAY_COLORS  = { 1: '#6ee7b7', 2: '#2dd4bf', 3: '#a9b5c6' }
const WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']
const MONTH_NAMES = [
  'Januar', 'Februar', 'März', 'April', 'Mai', 'Juni',
  'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'
]

function pad(n) { return String(n).padStart(2, '0') }
function dateKey(y, m, d) { return `${y}-${pad(m + 1)}-${pad(d)}` }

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
  if (value === null || value === undefined) return <span className="text-faint">–</span>
  const diff = value - target
  const color = diff < 0 ? 'text-negative' : diff === 0 ? 'text-positive' : 'text-warning'
  return <span className={`font-semibold ${color}`}>{value}</span>
}

function LogDetailBody({ log, exercises }) {
  return (
    <div className="mt-3 space-y-2 border-t border-rule pt-3">
      {log.exercises.map(el => {
        const ex = exercises[el.exerciseId]
        if (!ex) return null
        return (
          <div key={el.exerciseId}
               className="flex justify-between items-center bg-raised rounded-xl px-3 py-2">
            <div>
              <div className="text-sm text-white font-medium">{ex.name}</div>
              <div className="text-xs text-faint">
                {formatWeight(ex, el.weight)} × {el.repsPerSet} Wdh.
              </div>
            </div>
            <div className="text-right">
              <div className="text-sm">
                <span className={
                  el.setsCompleted === el.setGoal ? 'text-positive' :
                  el.setsCompleted < el.setGoal ? 'text-negative' : 'text-white'
                }>
                  {el.setsCompleted ?? '–'}
                </span>
                <span className="text-faint">/{el.setGoal} Sätze</span>
              </div>
              <div className="text-xs">
                RIR: <RIRDot value={el.rirOnLastSet} target={el.lastSetRIRTarget} />
                <span className="text-faint">/{el.lastSetRIRTarget}</span>
              </div>
            </div>
          </div>
        )
      })}
    </div>
  )
}

function DeleteConfirm({ onConfirm, onCancel }) {
  return (
    <div className="mt-3 border-t pt-3 flex items-center justify-between gap-2">
      <span className="text-sm text-negative">Einheit wirklich löschen?</span>
      <div className="flex gap-2">
        <button onClick={onCancel} className="px-3 min-h-[44px] rounded-ctl bg-raised text-muted text-sm">
          Abbrechen
        </button>
        <button onClick={onConfirm} className="px-3 min-h-[44px] rounded-ctl btn-danger text-sm font-semibold">
          Löschen
        </button>
      </div>
    </div>
  )
}

export default function HistoryView() {
  const today = new Date()
  const [mode, setMode] = useState('calendar')
  const [cursor, setCursor] = useState({ y: today.getFullYear(), m: today.getMonth() })
  const [selectedDate, setSelectedDate] = useState(null)
  const [expandedLog, setExpandedLog] = useState(null)
  const [confirmDelete, setConfirmDelete] = useState(null)
  const [showBackdate, setShowBackdate] = useState(false)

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

  const byDate = useMemo(() => {
    const map = {}
    logs?.forEach(l => {
      if (!l.date) return
      if (!map[l.date]) map[l.date] = []
      map[l.date].push(l)
    })
    return map
  }, [logs])

  async function deleteLog(id) {
    await db.workoutLogs.delete(id)
    setConfirmDelete(null)
    if (expandedLog === id) setExpandedLog(null)
  }

  function shiftMonth(delta) {
    setCursor(({ y, m }) => {
      const next = m + delta
      if (next < 0) return { y: y - 1, m: 11 }
      if (next > 11) return { y: y + 1, m: 0 }
      return { y, m: next }
    })
    setSelectedDate(null)
  }

  // ─── Kalender-Zellen ───────────────────────────────────────────────────────
  const firstWeekday = (new Date(cursor.y, cursor.m, 1).getDay() + 6) % 7 // Mo = 0
  const daysInMonth = new Date(cursor.y, cursor.m + 1, 0).getDate()
  const todayKey = dateKey(today.getFullYear(), today.getMonth(), today.getDate())
  const selectedLogs = selectedDate ? (byDate[selectedDate] ?? []) : []

  return (
    <div className="card">
      <div className="flex justify-between items-center mb-3">
        <h2 className="card-title"><IconCalendar size={18} /> Trainingshistorie</h2>
        <div className="flex gap-1 bg-raised rounded-xl p-1">
          <button
            onClick={() => setMode('calendar')}
            className={`w-11 h-11 flex items-center justify-center rounded-lg transition-colors ${mode === 'calendar' ? 'sel' : 'text-muted'}`}
            title="Kalender"
          >
            <IconCalendar size={14} />
          </button>
          <button
            onClick={() => setMode('list')}
            className={`w-11 h-11 flex items-center justify-center rounded-lg transition-colors ${mode === 'list' ? 'sel' : 'text-muted'}`}
            title="Liste"
          >
            <IconList size={14} />
          </button>
        </div>
      </div>

      <button
        onClick={() => setShowBackdate(true)}
        className="btn-secondary w-full py-2 text-xs mb-3"
      >
        Einheit nachtragen
      </button>

      {showBackdate && <LogNachtragen onClose={() => setShowBackdate(false)} />}

      {(!logs || logs.length === 0) && (
        <div className="text-center text-faint py-8 text-sm">
          Noch keine abgeschlossenen Einheiten.
        </div>
      )}

      {logs && logs.length > 0 && mode === 'calendar' && (
        <>
          {/* Monatsnavigation */}
          <div className="flex justify-between items-center mb-2">
            <button onClick={() => shiftMonth(-1)} className="w-11 h-11 flex items-center justify-center text-muted transition-colors">
              <IconChevronLeft size={16} />
            </button>
            <span className="text-sm font-semibold text-white">
              {MONTH_NAMES[cursor.m]} {cursor.y}
            </span>
            <button onClick={() => shiftMonth(1)} className="w-11 h-11 flex items-center justify-center text-muted transition-colors">
              <IconChevronRight size={16} />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center text-xs text-faint mb-1">
            {WEEKDAYS.map(d => <span key={d}>{d}</span>)}
          </div>

          <div className="grid grid-cols-7 gap-1">
            {Array.from({ length: firstWeekday }).map((_, i) => <div key={`e-${i}`} />)}
            {Array.from({ length: daysInMonth }).map((_, i) => {
              const d = i + 1
              const key = dateKey(cursor.y, cursor.m, d)
              const dayLogs = byDate[key] ?? []
              const hasLogs = dayLogs.length > 0
              const isToday = key === todayKey
              const isSelected = key === selectedDate
              const color = hasLogs ? DAY_COLORS[dayLogs[0].day] ?? '#a9b5c6' : null
              return (
                <button
                  key={key}
                  onClick={() => hasLogs && setSelectedDate(isSelected ? null : key)}
                  disabled={!hasLogs}
                  className={`h-11 rounded-lg flex flex-col items-center justify-center text-xs transition-colors
                    ${isSelected ? 'ring-2 ring-primary' : isToday ? 'ring-1 ring-control' : ''}
                    ${hasLogs ? 'text-white font-semibold' : 'text-faint'}`}
                  style={hasLogs ? { backgroundColor: color + '30' } : undefined}
                >
                  <span>{d}</span>
                  {hasLogs && (
                    <span
                      className="min-w-[1rem] h-4 px-1 rounded-full text-[12px] leading-4 font-semibold text-black mt-0.5"
                      style={{ backgroundColor: color }}
                    >
                      {DAY_BADGE[dayLogs[0].program ?? 'sbs']?.[dayLogs[0].day] ?? '•'}
                    </span>
                  )}
                </button>
              )
            })}
          </div>

          {!selectedDate && (
            <div className="text-center text-xs text-faint mt-3">
              Trainingstag antippen für Details
            </div>
          )}

          {/* Detail zum gewählten Tag */}
          {selectedLogs.map(log => (
            <div key={log.id}
                 className={`mt-3 bg-raised rounded-xl p-3 ${confirmDelete === log.id ? 'border border-negative/50' : ''}`}>
              <div className="flex items-center justify-between">
                <div>
                  <div className="font-semibold text-white text-sm">
                    {dayName(log.day, log.program ?? 'sbs')} — Woche {log.week}{log.rehab ? ' · Reha' : ''}
                  </div>
                  <div className="text-xs text-faint flex items-center gap-1.5">
                    {log.date}
                    {log.autoFinished && <span>· automatisch beendet</span>}
                    {formatDuration(log.endedAt - log.startedAt - (log.totalPausedMs ?? 0)) && (
                      <span className="flex items-center gap-1">
                        · <IconClock size={10} /> {formatDuration(log.endedAt - log.startedAt - (log.totalPausedMs ?? 0))}
                      </span>
                    )}
                  </div>
                </div>
                <button
                  onClick={() => setConfirmDelete(confirmDelete === log.id ? null : log.id)}
                  className={`w-11 h-11 rounded-xl flex-shrink-0 transition-colors
                    ${confirmDelete === log.id ? 'bg-raised text-negative' : 'text-faint hover:text-negative'}`}
                  title="Einheit löschen"
                >
                  <IconTrash size={15} />
                </button>
              </div>
              {confirmDelete === log.id && (
                <DeleteConfirm onConfirm={() => deleteLog(log.id)} onCancel={() => setConfirmDelete(null)} />
              )}
              {exercises && <LogDetailBody log={log} exercises={exercises} />}
            </div>
          ))}
        </>
      )}

      {logs && logs.length > 0 && mode === 'list' && (
        <div>
          {logs.map(log => (
            <div key={log.id}
                 className={`bg-raised rounded-xl p-3 mb-2 transition-colors
                   ${confirmDelete === log.id ? 'border border-negative/50' : ''}`}>
              <div className="flex items-center gap-2">
                <button
                  className="flex-1 flex justify-between items-center"
                  onClick={() => {
                    setExpandedLog(expandedLog === log.id ? null : log.id)
                    setConfirmDelete(null)
                  }}
                >
                  <div className="text-left">
                    <div className="font-semibold text-white text-sm">
                      Woche {log.week} — {dayName(log.day, log.program ?? 'sbs')}{log.rehab ? ' · Reha' : ''}
                    </div>
                    <div className="text-xs text-faint">{log.date}{log.autoFinished && ' · automatisch beendet'}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-muted">
                      {log.exercises?.length} Übungen
                    </span>
                    {formatDuration(log.endedAt - log.startedAt - (log.totalPausedMs ?? 0)) && (
                      <span className="text-xs text-faint num flex items-center gap-1">
                        <IconClock size={10} /> {formatDuration(log.endedAt - log.startedAt - (log.totalPausedMs ?? 0))}
                      </span>
                    )}
                    {expandedLog === log.id ? <IconChevronUp size={13} className="text-faint" /> : <IconChevronDown size={13} className="text-faint" />}
                  </div>
                </button>
                <button
                  onClick={() => setConfirmDelete(confirmDelete === log.id ? null : log.id)}
                  className={`ml-1 w-11 h-11 rounded-xl flex-shrink-0 transition-colors
                    ${confirmDelete === log.id ? 'bg-raised text-negative' : 'text-faint hover:text-negative'}`}
                  title="Einheit löschen"
                >
                  <IconTrash size={15} />
                </button>
              </div>
              {confirmDelete === log.id && (
                <DeleteConfirm onConfirm={() => deleteLog(log.id)} onCancel={() => setConfirmDelete(null)} />
              )}
              {expandedLog === log.id && exercises && <LogDetailBody log={log} exercises={exercises} />}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
