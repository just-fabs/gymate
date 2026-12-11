import React, { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, getState } from '../db/database'
import { planExerciseLogs, getDaySlots } from '../logic/autoregulation'
import { dayName, prefillKey } from '../logic/program'
import { isDumbbell } from '../logic/equipment'
import { localDate } from '../logic/backup'
import { rehabLogMarker, getRehabView } from '../logic/rehab'
import { IconX, IconCheck } from './Icons'

const today = () => localDate()

/** Mittags-Timestamp des gewählten Tages — Zeitzonen-Ränder verschieben so kein Datum. */
function tsForDate(date) {
  const ts = Date.parse(`${date}T12:00:00`)
  return Number.isFinite(ts) ? ts : Date.now()
}

/**
 * Bottom-Sheet zum Nachtragen einer Einheit ohne Handy im Gym.
 * Schreibt den Log direkt als `completed` — bewusst OHNE completeWorkout():
 * Training Maxes werden nicht rückwirkend angefasst, sonst hinge die
 * Autoregulations-Kette an der Eingabereihenfolge.
 */
export default function LogNachtragen({ onClose }) {
  const [date, setDate] = useState(today())
  const [week, setWeek] = useState(1)
  const [day, setDay] = useState(1)
  const [program, setProgram] = useState('sbs')
  const [rehab, setRehab] = useState(null)
  const [frequency, setFrequency] = useState(3)
  const [rows, setRows] = useState([])
  const [loaded, setLoaded] = useState(false)
  const prefilledFor = useRef(null)
  const [saving, setSaving] = useState(false)

  const allExercises = useLiveQuery(() => db.exercises.toArray())
  const allLogs = useLiveQuery(() => db.workoutLogs.toArray())

  useEffect(() => {
    async function load() {
      setWeek((await getState('currentWeek')) ?? 1)
      setDay((await getState('currentDay')) ?? 1)
      setProgram((await getState('program')) ?? 'sbs')
      setRehab((await getRehabView()) ?? null)
      setFrequency((await getState('frequency')) ?? 3)
      setLoaded(true)
    }
    load()
  }, [])

  // Übungen des gewählten Tages mit den Standardwerten vorbelegen — erst wenn
  // program/day (loaded) UND die Logs da sind (leerer Snapshot = falsche PPL-Parität),
  // und nur bei Programm-/Tageswechsel: eine Live-Änderung an workoutLogs darf die
  // Eingaben im offenen Sheet nicht zurücksetzen.
  useEffect(() => {
    const key = prefillKey({ loaded, allExercises, allLogs, program, day })
    if (key == null || key === prefilledFor.current) return
    prefilledFor.current = key
    // Reha: gleicher Override wie im Plan — gesperrte Übungen können nicht nachgetragen werden
    const slots = getDaySlots(allExercises, day, program, rehab)
    setRows(planExerciseLogs(slots, program, allLogs, 1, rehab).map(entry => ({
      ...entry,
      setsCompleted: entry.setGoal,
      rirOnLastSet: entry.lastSetRIRTarget,
    })))
  }, [loaded, allExercises, allLogs, day, program, rehab])

  const byId = Object.fromEntries((allExercises ?? []).map(e => [e.id, e]))

  function updateRow(id, patch) {
    setRows(prev => prev.map(r => (r.exerciseId === id ? { ...r, ...patch } : r)))
  }

  async function save() {
    if (saving || rows.length === 0) return
    setSaving(true)
    try {
      const ts = tsForDate(date)
      await db.workoutLogs.add({
        week: Number(week) || 1,
        day,
        program,
        ...(rehabLogMarker(program, rehab) ? { rehab: rehabLogMarker(program, rehab) } : {}),
        date,
        startedAt: ts,
        endedAt: ts,
        completed: true,
        backdated: true,
        exercises: rows,
      })
      onClose()
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-[60]">
      <div className="absolute inset-0 bg-black/60" onClick={onClose} />
      <div className="absolute bottom-0 left-0 right-0 max-w-lg mx-auto bg-surface-2 border-t border-x border-rule
                      rounded-t-3xl max-h-[88vh] overflow-y-auto safe-bottom ">
        <div className="sticky top-0 bg-surface-2 px-4 pt-3 pb-2 z-10 border-b border-rule">
          <div className="w-10 h-1 bg-raised rounded-full mx-auto mb-2" />
          <div className="flex justify-between items-center">
            <h3 className="text-white font-semibold text-lg">Einheit nachtragen</h3>
            <button onClick={onClose} className="p-2 text-faint hover:text-white active:scale-90 transition-all">
              <IconX size={16} />
            </button>
          </div>
        </div>

        <div className="px-4 py-4 space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <label className="bg-raised rounded-xl px-3 py-2">
              <span className="label-sm">Datum</span>
              <input
                type="date"
                value={date}
                max={today()}
                onChange={e => setDate(e.target.value)}
                className="w-full bg-transparent text-white text-sm outline-none"
              />
            </label>
            <label className="bg-raised rounded-xl px-3 py-2">
              <span className="label-sm">Woche</span>
              <input
                type="number"
                min="1"
                value={week}
                onChange={e => setWeek(e.target.value)}
                className="w-full bg-transparent text-white text-sm outline-none"
              />
            </label>
          </div>

          <div className="flex gap-1 bg-raised rounded-xl p-1">
            {Array.from({ length: frequency }).map((_, i) => (
              <button
                key={i}
                onClick={() => setDay(i + 1)}
                className={`flex-1 py-1.5 rounded-lg text-xs font-semibold transition-all
                  ${day === i + 1 ? 'bg-white text-black' : 'text-muted'}`}
              >
                {dayName(i + 1, program)}
              </button>
            ))}
          </div>

          {rows.length === 0 ? (
            <div className="text-center text-faint text-sm py-6">
              Für diesen Tag sind keine Übungen hinterlegt.
            </div>
          ) : rows.map(row => {
            const ex = byId[row.exerciseId]
            const dumbbell = isDumbbell(ex)
            return (
              <div key={row.exerciseId} className="bg-raised rounded-xl px-3 py-2">
                <div className="text-sm text-white font-medium mb-1.5">{ex?.name ?? row.exerciseId}</div>
                <div className="grid grid-cols-3 gap-2">
                  <label>
                    <span className="label-sm">{dumbbell ? 'kg/Hantel' : 'Gewicht'}</span>
                    <input
                      type="number" min="0" step={ex?.rounding ?? 2.5}
                      value={dumbbell ? row.weight / 2 : row.weight}
                      onChange={e => updateRow(row.exerciseId, {
                        weight: (Number(e.target.value) || 0) * (dumbbell ? 2 : 1)
                      })}
                      className="w-full bg-surface-2 text-white text-sm px-2 py-1 rounded-lg border border-rule outline-none focus:border-white/40"
                    />
                  </label>
                  <label>
                    <span className="label-sm">Sätze /{row.setGoal}</span>
                    <input
                      type="number" min="0" max={row.setGoal + 2}
                      value={row.setsCompleted ?? ''}
                      onChange={e => updateRow(row.exerciseId, { setsCompleted: Number(e.target.value) })}
                      className="w-full bg-surface-2 text-white text-sm px-2 py-1 rounded-lg border border-rule outline-none focus:border-white/40"
                    />
                  </label>
                  <label>
                    <span className="label-sm">RIR (Ziel {row.lastSetRIRTarget})</span>
                    <input
                      type="number" min="0" max="10"
                      value={row.rirOnLastSet ?? ''}
                      onChange={e => updateRow(row.exerciseId, { rirOnLastSet: Number(e.target.value) })}
                      className="w-full bg-surface-2 text-white text-sm px-2 py-1 rounded-lg border border-rule outline-none focus:border-white/40"
                    />
                  </label>
                </div>
              </div>
            )
          })}

          <div className="text-xs text-faint">
            Nachgetragene Einheiten zählen für Historie, e1RM und Rekorde — die Training Maxes
            bleiben unverändert, damit die Autoregulation nicht rückwirkend springt.
          </div>

          <button
            className="btn-primary flex items-center justify-center gap-2"
            onClick={save}
            disabled={saving || rows.length === 0}
          >
            <IconCheck size={15} /> {saving ? 'Speichern...' : 'Einheit speichern'}
          </button>
        </div>
      </div>
    </div>
  )
}
