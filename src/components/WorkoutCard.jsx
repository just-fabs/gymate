import React, { useState, useEffect } from 'react'
import { db } from '../db/database'
import { calcPlatesPerSide, platesToList, PLATE_COLORS } from '../logic/plateCalculator'

// ─── Stepper ─────────────────────────────────────────────────────────────────
function Stepper({ value, onChange, min = 0, max = 10, label }) {
  return (
    <div className="flex flex-col items-center gap-1">
      <span className="label-sm">{label}</span>
      <div className="flex items-center gap-2">
        <button
          className="stepper-btn"
          onClick={() => onChange(Math.max(min, (value ?? 0) - 1))}
        >−</button>
        <span className={`w-8 text-center text-xl font-bold
          ${value === null ? 'text-slate-500' : 'text-white'}`}>
          {value === null ? '–' : value}
        </span>
        <button
          className="stepper-btn"
          onClick={() => onChange(Math.min(max, (value ?? 0) + 1))}
        >+</button>
      </div>
    </div>
  )
}

// ─── Visuelle Stangen-Darstellung ─────────────────────────────────────────────
function BarbellView({ plates, barbellWeight, perSide, possible, remainder }) {
  const plateList = platesToList(plates)

  return (
    <div className="mt-3 bg-surface-3 rounded-xl p-3">
      <div className="flex items-center justify-between mb-2">
        <span className="text-xs text-slate-400 font-medium uppercase tracking-wider">
          je Seite {perSide} kg
        </span>
        {!possible && (
          <span className="text-xs text-orange-400">
            ⚠ {remainder} kg nicht darstellbar
          </span>
        )}
      </div>

      {/* Stangen-Visualisierung */}
      <div className="flex items-center justify-center gap-0.5 overflow-x-auto py-2">
        {/* Linke Seite (gespiegelt) */}
        {[...plateList].reverse().map((size, i) => {
          const c = PLATE_COLORS[size]
          const h = plateHeight(size)
          return (
            <div
              key={`l-${i}`}
              className="rounded-sm flex items-center justify-center text-center
                         shadow-md flex-shrink-0"
              style={{
                backgroundColor: c.bg,
                color: c.text,
                width: plateWidth(size),
                height: h,
                fontSize: size <= 2.5 ? '7px' : '9px',
                fontWeight: 'bold',
                lineHeight: '1',
              }}
            >
              {size}
            </div>
          )
        })}

        {/* Stange (Mitte) */}
        <div
          className="rounded-sm bg-slate-500 flex-shrink-0 flex items-center
                     justify-center text-center"
          style={{ width: 40, height: 14, fontSize: '8px', color: '#e2e8f0' }}
        >
          {barbellWeight}kg
        </div>

        {/* Rechte Seite */}
        {plateList.map((size, i) => {
          const c = PLATE_COLORS[size]
          return (
            <div
              key={`r-${i}`}
              className="rounded-sm flex items-center justify-center text-center
                         shadow-md flex-shrink-0"
              style={{
                backgroundColor: c.bg,
                color: c.text,
                width: plateWidth(size),
                height: plateHeight(size),
                fontSize: size <= 2.5 ? '7px' : '9px',
                fontWeight: 'bold',
                lineHeight: '1',
              }}
            >
              {size}
            </div>
          )
        })}
      </div>

      {/* Scheiben-Liste als Text */}
      {plates.length > 0 ? (
        <div className="flex flex-wrap gap-1.5 mt-2 justify-center">
          {plates.map(({ size, count }) => {
            const c = PLATE_COLORS[size]
            return (
              <span
                key={size}
                className="text-xs px-2 py-0.5 rounded-full font-semibold"
                style={{ backgroundColor: c.bg + '30', color: c.bg === '#e2e8f0' ? '#94a3b8' : c.bg,
                         border: `1px solid ${c.bg}50` }}
              >
                {count}× {size} kg
              </span>
            )
          })}
        </div>
      ) : (
        <div className="text-center text-xs text-slate-500 mt-1">
          Nur Stange ({barbellWeight} kg)
        </div>
      )}
    </div>
  )
}

function plateHeight(size) {
  if (size >= 20) return 52
  if (size >= 15) return 44
  if (size >= 10) return 36
  if (size >= 5)  return 28
  if (size >= 2.5) return 22
  return 18
}

function plateWidth(size) {
  if (size >= 20) return 14
  if (size >= 10) return 12
  if (size >= 5)  return 10
  return 8
}

// ─── WorkoutCard ─────────────────────────────────────────────────────────────
export default function WorkoutCard({ exerciseLog, exercise, logId, onUpdate }) {
  const [showNotes, setShowNotes] = useState(false)
  const [showPlates, setShowPlates] = useState(false)
  const [plateData, setPlateData] = useState(null)

  useEffect(() => {
    async function loadPlates() {
      const bw = await db.appState.get('barbellWeight')
      const pc = await db.appState.get('plateCounts')
      const barbellWeight = bw?.value ?? 20
      const plateCounts   = pc?.value ?? {}
      const result = calcPlatesPerSide(exerciseLog.weight, barbellWeight, plateCounts)
      setPlateData({ ...result, barbellWeight })
    }
    loadPlates()
  }, [exerciseLog.weight])

  if (!exercise) return null

  const weight = exerciseLog.weight
  const isDone = exerciseLog.setsCompleted !== null && exerciseLog.rirOnLastSet !== null

  async function updateField(field, value) {
    const log = await db.workoutLogs.get(logId)
    const updatedExercises = log.exercises.map(e =>
      e.exerciseId === exerciseLog.exerciseId ? { ...e, [field]: value } : e
    )
    await db.workoutLogs.update(logId, { exercises: updatedExercises })
    onUpdate()
  }

  const badgeClass = {
    main: 'badge-main',
    variation: 'badge-variation',
    accessory: 'badge-accessory'
  }[exercise.type]

  const typeLabel = {
    main: 'Haupthebung',
    variation: 'Variation',
    accessory: 'Accessory'
  }[exercise.type]

  return (
    <div className={`card border-l-4 transition-all
      ${isDone ? 'border-l-green-500 opacity-80' : 'border-l-primary'}`}>

      {/* Header */}
      <div className="flex items-start justify-between mb-3">
        <div>
          <h3 className="font-bold text-white text-base leading-tight">{exercise.name}</h3>
          <span className={`${badgeClass} mt-1 inline-block`}>{typeLabel}</span>
        </div>
        {isDone && <span className="text-green-400 text-xl">✓</span>}
      </div>

      {/* Gewicht + Ziel */}
      <div className="grid grid-cols-3 gap-2 mb-4 bg-surface-3 rounded-xl p-3">
        <div className="text-center">
          <div className="label-sm">Gewicht</div>
          <div className="value-lg text-primary">{weight} kg</div>
        </div>
        <div className="text-center">
          <div className="label-sm">Reps × Sätze</div>
          <div className="value-lg">{exercise.repsPerSet}×{exercise.setGoal}</div>
        </div>
        <div className="text-center">
          <div className="label-sm">RIR-Ziel</div>
          <div className="value-lg">{exercise.lastSetRIRTarget}</div>
        </div>
      </div>

      {/* Scheiben-Toggle */}
      <button
        onClick={() => setShowPlates(!showPlates)}
        className={`w-full flex items-center justify-between px-3 py-2 rounded-xl
                    text-sm transition-all mb-3
                    ${showPlates
                      ? 'bg-indigo-900/40 text-indigo-300'
                      : 'bg-surface-3 text-slate-400 active:text-slate-200'}`}
      >
        <span>🏋️ Scheibenrechner</span>
        <span>{showPlates ? '▲' : '▼'}</span>
      </button>

      {/* Scheiben-Anzeige */}
      {showPlates && plateData && (
        <BarbellView
          plates={plateData.plates}
          barbellWeight={plateData.barbellWeight}
          perSide={plateData.perSide}
          possible={plateData.possible}
          remainder={plateData.remainder}
        />
      )}

      {/* Eingabe */}
      <div className="flex justify-around items-start py-2">
        <Stepper
          label="Sets"
          value={exerciseLog.setsCompleted}
          min={0}
          max={exercise.setGoal + 2}
          onChange={v => updateField('setsCompleted', v)}
        />
        <div className="w-px bg-white/10 self-stretch" />
        <Stepper
          label="RIR letzter Satz"
          value={exerciseLog.rirOnLastSet}
          min={0}
          max={10}
          onChange={v => updateField('rirOnLastSet', v)}
        />
      </div>

      {/* Notiz */}
      <button
        onClick={() => setShowNotes(!showNotes)}
        className="text-xs text-slate-500 mt-2 flex items-center gap-1 hover:text-slate-300"
      >
        <span>{showNotes ? '▲' : '▼'}</span> Notiz
      </button>
      {showNotes && (
        <textarea
          className="mt-2 w-full bg-surface-3 rounded-xl p-2 text-sm text-slate-300
                     border border-white/10 resize-none outline-none focus:border-primary/50"
          rows={2}
          placeholder="Optionale Notiz..."
          value={exerciseLog.notes || ''}
          onChange={e => updateField('notes', e.target.value)}
        />
      )}
    </div>
  )
}
