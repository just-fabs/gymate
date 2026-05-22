import React, { useState, useMemo } from 'react'
import { db } from '../db/database'
import { calcPlatesPerSide, platesToList, PLATE_COLORS } from '../logic/plateCalculator'

// ─── Stepper ─────────────────────────────────────────────────────────────────
function Stepper({ value, onChange, min = 0, max = 10, label, extra }) {
  return (
    <div className="flex flex-col items-center gap-1">
      <span className="label-sm">{label}</span>
      <div className="flex items-center gap-2">
        <button className="stepper-btn" onClick={() => onChange(Math.max(min, (value ?? 0) - 1))}>−</button>
        <span className={`w-8 text-center text-xl font-bold ${value === null ? 'text-slate-500' : 'text-white'}`}>
          {value === null ? '–' : value}
        </span>
        <button className="stepper-btn" onClick={() => onChange(Math.min(max, (value ?? 0) + 1))}>+</button>
        {extra}
      </div>
    </div>
  )
}

// ─── Stangen-Visualisierung ───────────────────────────────────────────────────
function BarbellView({ plates, barbellWeight, perSide, possible, remainder }) {
  const plateList = platesToList(plates)
  return (
    <div className="mt-2 bg-surface-2 rounded-xl p-2">
      <div className="flex items-center justify-between mb-1">
        <span className="text-xs text-slate-400">je Seite {perSide} kg</span>
        {!possible && <span className="text-xs text-orange-400">⚠ {remainder} kg offen</span>}
      </div>
      <div className="flex items-center justify-center gap-0.5 overflow-x-auto py-1">
        {[...plateList].reverse().map((size, i) => {
          const c = PLATE_COLORS[size]
          return (
            <div key={`l-${i}`} className="rounded-sm flex items-center justify-center flex-shrink-0"
              style={{ backgroundColor: c.bg, color: c.text, width: plateWidth(size), height: plateHeight(size),
                       fontSize: size <= 2.5 ? '7px' : '9px', fontWeight: 'bold' }}>
              {size}
            </div>
          )
        })}
        <div className="rounded-sm bg-slate-500 flex-shrink-0 flex items-center justify-center"
          style={{ width: 36, height: 12, fontSize: '8px', color: '#e2e8f0' }}>
          {barbellWeight}kg
        </div>
        {plateList.map((size, i) => {
          const c = PLATE_COLORS[size]
          return (
            <div key={`r-${i}`} className="rounded-sm flex items-center justify-center flex-shrink-0"
              style={{ backgroundColor: c.bg, color: c.text, width: plateWidth(size), height: plateHeight(size),
                       fontSize: size <= 2.5 ? '7px' : '9px', fontWeight: 'bold' }}>
              {size}
            </div>
          )
        })}
      </div>
      {plates.length > 0 && (
        <div className="flex flex-wrap gap-1 mt-1 justify-center">
          {plates.map(({ size, count }) => {
            const c = PLATE_COLORS[size]
            return (
              <span key={size} className="text-xs px-1.5 py-0.5 rounded-full font-semibold"
                style={{ backgroundColor: c.bg + '25', color: c.bg === '#e2e8f0' ? '#94a3b8' : c.bg,
                         border: `1px solid ${c.bg}40` }}>
                {count}× {size}
              </span>
            )
          })}
        </div>
      )}
      {plates.length === 0 && (
        <div className="text-center text-xs text-slate-500">Nur Stange</div>
      )}
    </div>
  )
}

function plateHeight(size) {
  if (size >= 20) return 52; if (size >= 15) return 44; if (size >= 10) return 36
  if (size >= 5) return 28;  if (size >= 2.5) return 22; return 18
}
function plateWidth(size) {
  if (size >= 20) return 14; if (size >= 10) return 12; if (size >= 5) return 10; return 8
}

// ─── Aufwärmsatz-Reihe ────────────────────────────────────────────────────────
function WarmupRow({ set, checked, onCheck, barbellWeight }) {
  const [showPlates, setShowPlates] = useState(false)
  return (
    <div className={`rounded-xl border transition-all ${checked ? 'border-green-700/40 bg-green-900/10' : 'border-white/5 bg-surface-2'}`}>
      <div className="flex items-center gap-2 px-3 py-2">
        {/* Checkbox */}
        <button
          onClick={onCheck}
          className={`w-6 h-6 rounded-lg border-2 flex-shrink-0 flex items-center justify-center transition-all active:scale-90
            ${checked ? 'bg-green-600 border-green-600' : 'border-slate-600'}`}
        >
          {checked && <span className="text-white text-xs font-bold">✓</span>}
        </button>

        {/* Info */}
        <div className="flex-1 min-w-0">
          <div className={`text-sm font-semibold ${checked ? 'line-through text-slate-500' : 'text-white'}`}>
            {set.label} <span className="text-slate-400 font-normal">({set.description})</span>
          </div>
          <div className="text-xs text-slate-500">
            {set.weight} kg{set.reps ? ` × ${set.reps} Wdh.` : ' – freie Wdh.'}
          </div>
        </div>

        {/* Scheiben-Toggle */}
        <button
          onClick={() => setShowPlates(p => !p)}
          className="text-slate-600 hover:text-indigo-400 transition-colors text-sm px-1"
        >
          🏋️
        </button>
      </div>

      {showPlates && set.plates && (
        <div className="px-3 pb-2">
          <BarbellView
            plates={set.plates.plates}
            barbellWeight={barbellWeight}
            perSide={set.plates.perSide}
            possible={set.plates.possible}
            remainder={set.plates.remainder}
          />
        </div>
      )}
    </div>
  )
}

// ─── WorkoutCard ─────────────────────────────────────────────────────────────
export default function WorkoutCard({
  exerciseLog, exercise, logId, onUpdate, onConfirmRIR, isActive, onActivate,
  warmupChecked, onWarmupCheck, warmupSets, barbellWeight, plateCounts
}) {
  const [showNotes, setShowNotes]     = useState(false)
  const [showPlates, setShowPlates]   = useState(false)
  const [showWarmup, setShowWarmup]   = useState(false)
  const [editingWeight, setEditingWeight] = useState(false)
  const [weightInput, setWeightInput]     = useState('')

  const plateData = useMemo(() => {
    if (exerciseLog.weight == null || barbellWeight == null || plateCounts == null) return null
    return { ...calcPlatesPerSide(exerciseLog.weight, barbellWeight, plateCounts), barbellWeight }
  }, [exerciseLog.weight, barbellWeight, plateCounts])

  if (!exercise) return null

  const weight = exerciseLog.weight
  const manuallyClosed = exerciseLog.manuallyClosed ?? false
  const isDone = manuallyClosed || (exerciseLog.setsCompleted !== null && exerciseLog.rirOnLastSet !== null)
  const isComplete = manuallyClosed || ((exerciseLog.setsCompleted ?? -1) >= exercise.setGoal && exerciseLog.rirOnLastSet !== null)
  const checked = warmupChecked ?? [false, false, false, false, false]
  const warmupDone = checked.filter(Boolean).length

  async function handleWeightChange() {
    const newWeight = parseFloat(weightInput)
    setEditingWeight(false)
    if (isNaN(newWeight) || newWeight <= 0) return
    const log = await db.workoutLogs.get(logId)
    const updatedExercises = log.exercises.map(e =>
      e.exerciseId === exerciseLog.exerciseId ? { ...e, weight: newWeight } : e
    )
    await db.workoutLogs.update(logId, { exercises: updatedExercises })
    const newTM = newWeight / exercise.intensity
    await db.exercises.update(exercise.id, { trainingMax: newTM })
    onUpdate()
  }

  async function updateField(field, value) {
    const log = await db.workoutLogs.get(logId)
    const updated = log.exercises.map(e =>
      e.exerciseId === exerciseLog.exerciseId ? { ...e, [field]: value } : e
    )
    await db.workoutLogs.update(logId, { exercises: updated })
    onUpdate()
  }

  async function handleManualClose() {
    const log = await db.workoutLogs.get(logId)
    const updated = log.exercises.map(e =>
      e.exerciseId === exerciseLog.exerciseId ? { ...e, manuallyClosed: true } : e
    )
    await db.workoutLogs.update(logId, { exercises: updated })
    onUpdate()
    onConfirmRIR?.()
  }

  async function handleConfirmRIR() {
    const log = await db.workoutLogs.get(logId)
    const updated = log.exercises.map(e =>
      e.exerciseId === exerciseLog.exerciseId
        ? { ...e, rirOnLastSet: e.rirOnLastSet ?? 0 }
        : e
    )
    await db.workoutLogs.update(logId, { exercises: updated })
    onUpdate()
    onConfirmRIR?.()
  }

  const badgeClass  = { main: 'badge-main', variation: 'badge-variation', accessory: 'badge-accessory' }[exercise.type]
  const typeLabel   = { main: 'Haupthebung', variation: 'Variation', accessory: 'Accessory' }[exercise.type]

  // Für Scheibenrechner: nächsten offenen Aufwärmsatz anzeigen wenn Warmup aktiv
  const warmupActive = showWarmup || checked.some(Boolean)
  const nextWarmupIdx = warmupActive ? checked.findIndex(v => !v) : -1
  const activeWarmupSet = warmupSets && nextWarmupIdx !== -1 ? warmupSets[nextWarmupIdx] : null
  const displayPlateData = activeWarmupSet && plateData
    ? { ...activeWarmupSet.plates, barbellWeight }
    : plateData

  if (!isActive) {
    return (
      <div
        className={`card border-l-4 flex items-center gap-3 cursor-pointer active:opacity-70 transition-all
          ${isComplete ? 'border-l-green-500' : isDone ? 'border-l-amber-600/60' : 'border-l-primary/40'}`}
        onClick={onActivate}
      >
        <span className={`text-xl flex-shrink-0 ${manuallyClosed ? 'text-amber-500' : 'text-green-400'}`}>
          {manuallyClosed ? '⏹' : '✓'}
        </span>
        <div className="flex-1 min-w-0">
          <div className="font-semibold text-white text-sm leading-tight truncate">{exercise.name}</div>
          <div className="text-xs text-slate-400 mt-0.5">
            {manuallyClosed
              ? `Manuell beendet · ${exerciseLog.setsCompleted ?? 0}/${exercise.setGoal} Sätze`
              : `${weight} kg · ${exerciseLog.setsCompleted}/${exercise.setGoal} Sätze · RIR ${exerciseLog.rirOnLastSet}`}
          </div>
        </div>
        <span className="text-slate-500 text-sm flex-shrink-0">▶</span>
      </div>
    )
  }

  return (
    <div className={`card border-l-4 transition-all ${isComplete ? 'border-l-green-500 opacity-80' : 'border-l-primary'}`}>

      {/* Header */}
      <div className="flex items-start justify-between mb-3">
        <div className="flex-1 min-w-0 mr-2">
          <h3 className="font-bold text-white text-base leading-tight">{exercise.name}</h3>
          <span className={`${badgeClass} mt-1 inline-block`}>{typeLabel}</span>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          {!manuallyClosed && (
            <button
              onClick={handleManualClose}
              className="text-slate-500 hover:text-orange-400 transition-colors text-xs px-2 py-1 rounded-lg bg-surface-3 active:scale-95"
              title="Übung manuell beenden"
            >
              ⏹
            </button>
          )}
          {isComplete && <span className="text-green-400 text-xl">{manuallyClosed ? '' : '✓'}</span>}
        </div>
      </div>

      {/* Manuell beendet Banner */}
      {manuallyClosed && (
        <div className="mb-3 px-3 py-2 rounded-xl bg-amber-900/20 border border-amber-700/30 text-xs text-amber-400">
          Manuell beendet – kein TM-Update (außer alle Sätze + RIR gesetzt)
        </div>
      )}

      {/* Gewicht + Ziel */}
      <div className="grid grid-cols-3 gap-2 mb-3 bg-surface-3 rounded-xl p-3">
        <div
          className="text-center cursor-pointer active:opacity-70"
          onClick={() => { setWeightInput(String(weight)); setEditingWeight(true) }}
        >
          <div className="label-sm">Gewicht ✎</div>
          {editingWeight ? (
            <input
              type="number"
              value={weightInput}
              onChange={e => setWeightInput(e.target.value)}
              onBlur={handleWeightChange}
              onKeyDown={e => { if (e.key === 'Enter') e.target.blur() }}
              className="w-20 bg-surface-2 text-primary text-center text-xl font-bold px-2 py-0.5 rounded-lg border border-primary/50 outline-none"
              step={exercise.rounding ?? 2.5}
              min={0}
              autoFocus
              onClick={e => e.stopPropagation()}
            />
          ) : (
            <div className="value-lg text-primary">{weight} kg</div>
          )}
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

      {/* ─── Aufwärmsätze ──────────────────────────────────────────────── */}
      {warmupDone < checked.length && (
        <>
          <button
            onClick={() => setShowWarmup(p => !p)}
            className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-sm transition-all mb-2
              ${showWarmup ? 'bg-amber-900/30 text-amber-300' : 'bg-surface-3 text-slate-400'}`}
          >
            <span>
              🔥 Aufwärmsätze
              {warmupDone > 0 && (
                <span className="ml-2 text-xs bg-amber-700/40 text-amber-300 px-1.5 py-0.5 rounded-full">
                  {warmupDone}/5
                </span>
              )}
            </span>
            <span>{showWarmup ? '▲' : '▼'}</span>
          </button>

          {showWarmup && warmupSets && plateData && (
            <div className="space-y-1.5 mb-3">
              {warmupSets.map((set, i) =>
                checked[i] ? null : (
                  <WarmupRow
                    key={i}
                    set={set}
                    checked={false}
                    onCheck={() => onWarmupCheck(i)}
                    barbellWeight={barbellWeight}
                  />
                )
              )}
            </div>
          )}
        </>
      )}

      {/* ─── Scheibenrechner ───────────────────────────────────────────── */}
      <button
        onClick={() => setShowPlates(p => !p)}
        className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-sm transition-all mb-3
          ${showPlates ? 'bg-indigo-900/40 text-indigo-300' : 'bg-surface-3 text-slate-400'}`}
      >
        <span>
          🏋️ Scheibenrechner
          {activeWarmupSet && (
            <span className="ml-2 text-xs bg-amber-700/40 text-amber-300 px-1.5 py-0.5 rounded-full">
              {activeWarmupSet.description} · {activeWarmupSet.weight} kg
            </span>
          )}
        </span>
        <span>{showPlates ? '▲' : '▼'}</span>
      </button>

      {showPlates && displayPlateData && (
        <BarbellView
          plates={displayPlateData.plates}
          barbellWeight={displayPlateData.barbellWeight}
          perSide={displayPlateData.perSide}
          possible={displayPlateData.possible}
          remainder={displayPlateData.remainder}
        />
      )}

      {/* ─── Eingabe ───────────────────────────────────────────────────── */}
      <div className="flex justify-around items-start py-2 mt-1">
        <Stepper label="Sets" value={exerciseLog.setsCompleted} min={0} max={exercise.setGoal + 2}
          onChange={v => updateField('setsCompleted', v)} />
        <div className="w-px bg-white/10 self-stretch" />
        <Stepper
          label="RIR letzter Satz"
          value={exerciseLog.rirOnLastSet}
          min={0} max={10}
          onChange={v => updateField('rirOnLastSet', v)}
          extra={
            (exerciseLog.setsCompleted ?? 0) >= exercise.setGoal && !manuallyClosed && exerciseLog.rirOnLastSet === null
              ? (
                <button
                  onClick={handleConfirmRIR}
                  className="w-8 h-8 rounded-lg bg-green-600 text-white text-sm font-bold active:scale-90 transition-all flex items-center justify-center flex-shrink-0"
                >
                  ✓
                </button>
              ) : null
          }
        />
      </div>

      {/* Notiz */}
      <button onClick={() => setShowNotes(p => !p)}
        className="text-xs text-slate-500 mt-2 flex items-center gap-1 hover:text-slate-300">
        <span>{showNotes ? '▲' : '▼'}</span> Notiz
      </button>
      {showNotes && (
        <textarea
          className="mt-2 w-full bg-surface-3 rounded-xl p-2 text-sm text-slate-300
                     border border-white/10 resize-none outline-none focus:border-primary/50"
          rows={2} placeholder="Optionale Notiz..."
          value={exerciseLog.notes || ''}
          onChange={e => updateField('notes', e.target.value)}
        />
      )}
    </div>
  )
}
