import React, { useState, useMemo } from 'react'
import { db } from '../db/database'
import { calcPlatesPerSide, nextAchievableWeight } from '../logic/plateCalculator'
import { previewTMChange } from '../logic/autoregulation'
import { isDumbbell, usesBarbellPlates, effectiveBarWeight, formatWeight, isEzBar, BAR_WEIGHTS } from '../logic/equipment'
import BarbellView from './BarbellView'
import DumbbellView from './DumbbellView'
import ExerciseGuide from './ExerciseGuide'
import { getGuide } from '../data/exerciseGuides'
import {
  IconCheck, IconStop, IconFlame, IconBarbell, IconDumbbell, IconEdit,
  IconChevronDown, IconChevronUp, IconChevronRight, IconCircle, IconInfo
} from './Icons'

// ─── Stepper ─────────────────────────────────────────────────────────────────
// Scrollbar (rad ins Wheel ziehen) + manuelle Eingabe via Tastatur (type=number).
function clamp(v, min, max) { return Math.min(max, Math.max(min, v)) }

function Stepper({ value, onChange, min = 0, max = 10, step = 1, label, extra }) {
  const update = (v) => onChange(clamp(v, min, max))
  return (
    <div className="flex flex-col items-center gap-1">
      <span className="label-sm">{label}</span>
      <div className="flex items-center gap-1">
        <button className="stepper-btn" onClick={() => update((value ?? 0) - step)}>−</button>
        <input
          type="number"
          step={step}
          min={min}
          max={max}
          value={value ?? ''}
          onChange={e => update(e.target.value === '' ? min : Number(e.target.value))}
          onWheel={e => {
            if (e.deltaY !== 0) e.preventDefault()
            const dir = e.deltaY < 0 ? 1 : -1  // Scroll hoch = +, runter = −
            update((value ?? 0) + dir * step)
          }}
          className="w-12 text-center text-xl font-bold bg-transparent text-white
                     [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none
                     [&::-webkit-inner-spin-button]:appearance-none select-none"
          onFocus={e => e.target.select()}
          aria-label={label}
        />
        <button className="stepper-btn" onClick={() => update((value ?? 0) + step)}>+</button>
        {extra}
      </div>
    </div>
  )
}

// ─── Aufwärmsatz-Reihe ────────────────────────────────────────────────────────
function WarmupRow({ set, checked = false, onCheck, barbellWeight, dumbbell = false, plated = false }) {
  const [showPlates, setShowPlates] = useState(false)
  const displayWeight = dumbbell ? set.weight / 2 : set.weight
  const hasDetail = plated || dumbbell
  return (
    <div className={`rounded-xl border transition-all ${checked ? 'border-green-700/40 bg-green-900/10' : 'border-white/5 bg-surface-2'}`}>
      <div className="flex items-center gap-2 px-3 py-2">
        {/* Checkbox */}
        <button
          onClick={onCheck}
          className={`w-6 h-6 rounded-lg border-2 flex-shrink-0 flex items-center justify-center transition-all active:scale-90
            ${checked ? 'bg-green-600 border-green-600' : 'border-slate-600'}`}
        >
          {checked && <IconCheck size={13} className="text-white" />}
        </button>

        {/* Info */}
        <div className="flex-1 min-w-0">
          <div className={`text-sm font-semibold ${checked ? 'line-through text-slate-500' : 'text-white'}`}>
            {set.label} <span className="text-slate-400 font-normal">({set.description})</span>
          </div>
          <div className="text-xs text-slate-500">
            {displayWeight} kg{dumbbell ? '/Hantel' : ''}{set.reps ? ` × ${set.reps} Wdh.` : ' – freie Wdh.'}
          </div>
        </div>

        {/* Scheiben-Toggle — nur bei Stangen-/Kurzhantel-Übungen */}
        {hasDetail && (
          <button
            onClick={() => setShowPlates(p => !p)}
            className="text-slate-600 hover:text-orange-400 transition-colors px-1"
          >
            {dumbbell ? <IconDumbbell size={16} /> : <IconBarbell size={16} />}
          </button>
        )}
      </div>

      {hasDetail && showPlates && (
        <div className="px-3 pb-2">
          {dumbbell ? (
            <DumbbellView weightPerHand={displayWeight} />
          ) : set.plates && (
            <BarbellView
              plates={set.plates.plates}
              barbellWeight={barbellWeight}
              perSide={set.plates.perSide}
              possible={set.plates.possible}
              remainder={set.plates.remainder}
            />
          )}
        </div>
      )}
    </div>
  )
}

// ─── WorkoutCard ─────────────────────────────────────────────────────────────
export default function WorkoutCard({
  exerciseLog, exercise, logId, onUpdate, onConfirmRIR, isActive, onActivate,
  warmupChecked, onWarmupCheck, warmupSets, barbellWeight, plateCounts, lastTime,
  deloadActive = false
}) {
  const [showNotes, setShowNotes]     = useState(false)
  const [showPlates, setShowPlates]   = useState(false)
  const [showWarmup, setShowWarmup]   = useState(false)
  const [showGuide, setShowGuide]     = useState(false)
  const [editingWeight, setEditingWeight] = useState(false)
  const [weightInput, setWeightInput]     = useState('')

  const barWeight = effectiveBarWeight(exercise, barbellWeight)
  const plated = usesBarbellPlates(exercise)

  const plateData = useMemo(() => {
    if (!plated || exerciseLog.weight == null || barWeight == null || plateCounts == null) return null
    return { ...calcPlatesPerSide(exerciseLog.weight, barWeight, plateCounts), barbellWeight: barWeight }
  }, [plated, exerciseLog.weight, barWeight, plateCounts])

  if (!exercise) return null

  const dumbbell = isDumbbell(exercise)
  const bodyweight = exercise.equipment === 'bodyweight'
  const fmtWeight = w => formatWeight(exercise, w)

  const weight = exerciseLog.weight
  // Soll-Werte kommen aus dem Log (Wochenschema/Raster) — die Übung dient nur als
  // Fallback für Alt-Logs, die diese Felder noch nicht gespeichert haben.
  const setGoal    = exerciseLog.setGoal ?? exercise.setGoal
  const repsPerSet = exerciseLog.repsPerSet ?? exercise.repsPerSet
  const manuallyClosed = exerciseLog.manuallyClosed ?? false
  const isDone = manuallyClosed || (exerciseLog.setsCompleted !== null && exerciseLog.rirOnLastSet !== null)
  const isComplete = manuallyClosed || ((exerciseLog.setsCompleted ?? -1) >= setGoal && exerciseLog.rirOnLastSet !== null)
  const checked = warmupChecked ?? [false, false, false, false, false]
  const warmupDone = checked.filter(Boolean).length
  const tmPreview = previewTMChange(exercise, exerciseLog)

  async function handleWeightChange() {
    const inputValue = parseFloat(weightInput)
    setEditingWeight(false)
    if (isNaN(inputValue) || inputValue <= 0) return
    // Bei Kurzhanteln wird "pro Hantel" eingegeben, gespeichert wird weiterhin das Gesamtgewicht
    const newWeight = dumbbell ? inputValue * 2 : inputValue
    const log = await db.workoutLogs.get(logId)
    const updatedExercises = log.exercises.map(e =>
      e.exerciseId === exerciseLog.exerciseId ? { ...e, weight: newWeight } : e
    )
    await db.workoutLogs.update(logId, { exercises: updatedExercises })
    // TM ableiten ohne NaN/Infinity zu persistieren (fehlende/0-Intensity wollte bisher NaN schreiben)
    const intensity = Number(exerciseLog.intensity ?? exercise.intensity)
    const newTM = intensity > 0 ? newWeight / intensity : exercise.trainingMax
    if (Number.isFinite(newTM) && newTM > 0) {
      await db.exercises.update(exercise.id, { trainingMax: newTM })
    }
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
    await updateField('manuallyClosed', true)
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
    ? { ...activeWarmupSet.plates, barbellWeight: barWeight }
    : plateData

  if (!isActive) {
    return (
      <div
        className={`card border-l-4 flex items-center gap-3 cursor-pointer active:opacity-70 transition-all
          ${isComplete ? 'border-l-green-500' : isDone ? 'border-l-amber-600/60' : 'border-l-primary/40'}
          ${!isDone ? 'opacity-70' : ''}`}
        onClick={onActivate}
      >
        <span className={`flex-shrink-0 ${manuallyClosed ? 'text-amber-500' : isDone ? 'text-green-400' : 'text-slate-600'}`}>
          {manuallyClosed ? <IconStop size={18} /> : isDone ? <IconCheck size={18} /> : <IconCircle size={18} />}
        </span>
        <div className="flex-1 min-w-0">
          <div className="font-semibold text-white text-sm leading-tight truncate">{exercise.name}</div>
          <div className="text-xs text-slate-400 mt-0.5">
            {manuallyClosed
              ? `Manuell beendet · ${exerciseLog.setsCompleted ?? 0}/${setGoal} Sätze`
              : isDone
                ? `${fmtWeight(weight)} · ${exerciseLog.setsCompleted}/${setGoal} Sätze · RIR ${exerciseLog.rirOnLastSet}`
                : `${fmtWeight(weight)} · ${repsPerSet} × ${setGoal}${exerciseLog.setsCompleted ? ` · Satz ${exerciseLog.setsCompleted}/${setGoal}` : ''}`}
          </div>
        </div>
        <IconChevronRight size={14} className="text-slate-500 flex-shrink-0" />
      </div>
    )
  }

  return (
    <div className={`card border-l-4 transition-all ${isComplete ? 'border-l-green-500 opacity-80' : 'border-l-primary'}`}>

      {/* Header */}
      <div className="flex items-start justify-between mb-3">
        <div className="flex-1 min-w-0 mr-2">
          <h3 className="font-bold text-white text-base leading-tight flex items-center gap-2">
            {exercise.name}
            <button
              onClick={() => setShowGuide(true)}
              className="text-slate-500 hover:text-orange-400 active:scale-90 transition-all flex-shrink-0"
              title="Ausführungsplan"
            >
              <IconInfo size={16} />
            </button>
          </h3>
          <span className={`${badgeClass} mt-1 inline-block`}>{typeLabel}</span>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          {!manuallyClosed && (
            <button
              onClick={handleManualClose}
              className="text-slate-500 hover:text-orange-400 transition-colors px-2 py-1 rounded-lg bg-surface-3 active:scale-95"
              title="Übung manuell beenden"
            >
              <IconStop size={13} />
            </button>
          )}
          {isComplete && !manuallyClosed && <IconCheck size={20} className="text-green-400" />}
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
          onClick={() => { setWeightInput(String(dumbbell ? weight / 2 : weight)); setEditingWeight(true) }}
        >
          <div className="label-sm">{bodyweight ? 'Zusatzgewicht' : dumbbell ? 'Gewicht/Hantel' : 'Gewicht'} <IconEdit size={10} /></div>
          {editingWeight ? (
            <input
              type="number"
              value={weightInput}
              onChange={e => setWeightInput(e.target.value)}
              onBlur={handleWeightChange}
              onKeyDown={e => { if (e.key === 'Enter') e.target.blur() }}
              className="w-20 bg-surface-2 text-primary text-center text-xl font-bold px-2 py-0.5 rounded-lg border border-primary/50 outline-none"
              step={dumbbell ? (exercise.rounding ?? 2.5) / 2 : (exercise.rounding ?? 2.5)}
              min={0}
              autoFocus
              onClick={e => e.stopPropagation()}
            />
          ) : (
            <div className="value-lg text-primary">{dumbbell ? weight / 2 : weight} kg</div>
          )}
        </div>
        <div className="text-center">
          <div className="label-sm">Reps × Sätze</div>
          <div className="value-lg">{repsPerSet}×{setGoal}</div>
        </div>
        <div className="text-center">
          <div className="label-sm">RIR-Ziel</div>
          <div className="value-lg">{exercise.lastSetRIRTarget}</div>
        </div>
      </div>

      {/* "Letztes Mal"-Kontext aus der vorigen Einheit */}
      {lastTime && (
        <div className="mb-3 px-3 py-2 rounded-xl bg-surface-3/60 border border-white/5 text-xs text-slate-400">
          <span className="text-slate-500">Letztes Mal ({lastTime.date}):</span>{' '}
          {fmtWeight(lastTime.weight)} · {lastTime.setsCompleted}/{lastTime.setGoal} Sätze · RIR {lastTime.rirOnLastSet ?? '–'}
          {lastTime.notes && (
            <div className="italic text-slate-500 mt-0.5">„{lastTime.notes}"</div>
          )}
        </div>
      )}

      {/* ─── Aufwärmsätze (entfallen bei Assistenzübungen) ─────────────── */}
      {warmupSets && warmupDone < checked.length && (
        <>
          <button
            onClick={() => setShowWarmup(p => !p)}
            className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-sm transition-all mb-2
              ${showWarmup ? 'bg-amber-900/30 text-amber-300' : 'bg-surface-3 text-slate-400'}`}
          >
            <span className="flex items-center gap-1.5">
              <IconFlame size={14} /> Aufwärmsätze
              {warmupDone > 0 && (
                <span className="ml-1 text-xs bg-amber-700/40 text-amber-300 px-1.5 py-0.5 rounded-full">
                  {warmupDone}/5
                </span>
              )}
            </span>
            {showWarmup ? <IconChevronUp size={13} /> : <IconChevronDown size={13} />}
          </button>

          {showWarmup && warmupSets && (
            <div className="space-y-1.5 mb-3">
              {warmupSets.map((set, i) =>
                checked[i] ? null : (
                  <WarmupRow
                    key={i}
                    set={set}
                    onCheck={() => onWarmupCheck(i)}
                    barbellWeight={barWeight}
                    dumbbell={dumbbell}
                    plated={plated}
                  />
                )
              )}
            </div>
          )}
        </>
      )}

      {/* ─── Scheibenrechner (nur bei Stangen-/Kurzhantel-Übungen) ─────── */}
      {(plated || dumbbell) && (
        <>
          <button
            onClick={() => setShowPlates(p => !p)}
            className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-sm transition-all mb-3
              ${showPlates ? 'bg-orange-900/40 text-orange-300' : 'bg-surface-3 text-slate-400'}`}
          >
            <span className="flex items-center gap-1.5">
              {dumbbell ? <IconDumbbell size={14} /> : <IconBarbell size={14} />} {dumbbell ? 'Hantelgewicht' : 'Scheibenrechner'}
              {activeWarmupSet && (
                <span className="ml-1 text-xs bg-amber-700/40 text-amber-300 px-1.5 py-0.5 rounded-full">
                  {activeWarmupSet.description} · {fmtWeight(activeWarmupSet.weight)}
                </span>
              )}
            </span>
            {showPlates ? <IconChevronUp size={13} /> : <IconChevronDown size={13} />}
          </button>

          {/* Stangenwahl — nur eine Belade-Frage, ändert das Arbeitsgewicht nicht */}
          {showPlates && plated && !isEzBar(exercise) && (
            <div className="flex items-center justify-between gap-2 bg-surface-3 rounded-xl px-3 py-2 mb-2">
              <span className="text-xs text-slate-400">Stange</span>
              <select
                value={exercise.barWeight ?? barbellWeight}
                onChange={e => db.exercises.update(exercise.id, { barWeight: Number(e.target.value) }).then(onUpdate)}
                className="bg-surface-2 text-white px-2 py-1 rounded-lg border border-white/10 text-sm outline-none focus:border-primary/50"
              >
                {BAR_WEIGHTS.map(w => (
                  <option key={w} value={w}>{w} kg{w === barbellWeight ? ' (Standard)' : ''}</option>
                ))}
              </select>
            </div>
          )}

          {showPlates && (
            dumbbell ? (
              <DumbbellView weightPerHand={(activeWarmupSet ? activeWarmupSet.weight : weight) / 2} />
            ) : displayPlateData && (
              <>
                <BarbellView
                  plates={displayPlateData.plates}
                  barbellWeight={displayPlateData.barbellWeight}
                  perSide={displayPlateData.perSide}
                  possible={displayPlateData.possible}
                  remainder={displayPlateData.remainder}
                />
                {!displayPlateData.possible && (
                  <NextPlateTip
                    targetWeight={activeWarmupSet ? activeWarmupSet.weight : weight}
                    barbellWeight={barWeight}
                    plateCounts={plateCounts}
                    fmt={fmtWeight}
                    dumbbell={dumbbell}
                  />
                )}
              </>
            )
          )}
        </>
      )}

      {/* ─── Eingabe ───────────────────────────────────────────────────── */}
      {/* Stepper untereinander: volle Breite je Zeile, damit auf schmalen Handys nichts quetscht */}
      <div className="flex flex-col gap-3 py-2 mt-1">
        <Stepper label="Sets" value={exerciseLog.setsCompleted} min={0} max={setGoal + 2}
          onChange={v => updateField('setsCompleted', v)} />
        <Stepper label="Reps (Ist)" value={exerciseLog.repsActual} min={0} max={repsPerSet + 5}
          onChange={v => updateField('repsActual', v)} />
        <Stepper
          label="RIR letzter Satz"
          value={exerciseLog.rirOnLastSet}
          min={0} max={10}
          onChange={v => updateField('rirOnLastSet', v)}
          extra={
            (exerciseLog.setsCompleted ?? 0) >= setGoal && !manuallyClosed && exerciseLog.rirOnLastSet === null
              ? (
                <button
                  onClick={handleConfirmRIR}
                  className="w-8 h-8 rounded-lg bg-green-600 text-white active:scale-90 transition-all flex items-center justify-center flex-shrink-0"
                >
                  <IconCheck size={15} />
                </button>
              ) : null
          }
        />
      </div>
      {exerciseLog.repsActual && (
        <div className="text-[11px] text-slate-500 -mt-1 text-center">
          e1RM nutzt die tatsächlichen Reps (Soll: {repsPerSet}).
        </div>
      )}

      {/* Live-Vorschau der Autoregulation — zeigt die Konsequenz der Eingabe sofort,
          statt erst in der Zusammenfassung. */}
      {tmPreview && (
        <div className="mt-2 px-3 py-2 rounded-xl bg-surface-3/60 border border-white/5 text-xs text-slate-400 text-center">
          {deloadActive ? (
            <>Deload-Woche · TM bleibt bei {Math.round(exercise.trainingMax * 10) / 10} kg</>
          ) : (
            <>
              {exerciseLog.setsCompleted}/{setGoal} Sätze, RIR {exerciseLog.rirOnLastSet} →{' '}
              <span className={`font-semibold ${tmPreview.label.color}`}>TM {tmPreview.label.text}</span>
              {' '}({Math.round(exercise.trainingMax * 10) / 10} → {tmPreview.newTM} kg)
              {manuallyClosed && exerciseLog.setsCompleted < setGoal && ' · manuell beendet: kein TM-Update'}
            </>
          )}
        </div>
      )}

      {/* Setup-Notiz — klebt an der Übung, nicht an der Einheit (Rack-Höhe, Bankwinkel, Griff) */}
      <div className="mt-2 flex items-center gap-2 bg-surface-3 rounded-xl px-3 py-2">
        <span className="text-xs text-slate-500 flex-shrink-0">Setup</span>
        <input
          type="text"
          defaultValue={exercise.setupNote ?? ''}
          placeholder="z.B. Rack Loch 7 · Bank 30° · Griff Ring"
          onBlur={e => {
            const val = e.target.value.trim()
            if (val === (exercise.setupNote ?? '')) return
            db.exercises.update(exercise.id, { setupNote: val }).then(onUpdate)
          }}
          className="flex-1 min-w-0 bg-transparent text-sm text-slate-200 outline-none placeholder:text-slate-600"
        />
      </div>

      {/* Notiz */}
      <button onClick={() => setShowNotes(p => !p)}
        className="text-xs text-slate-500 mt-2 flex items-center gap-1 hover:text-slate-300">
        {showNotes ? <IconChevronUp size={11} /> : <IconChevronDown size={11} />} Notiz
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

      {showGuide && (
        <ExerciseGuide
          exercise={exercise}
          guide={getGuide(exercise.id)}
          onClose={() => setShowGuide(false)}
        />
      )}
    </div>
  )
}

// ─── Feature: Smart-Plates — Vorschlag der nächsten erreichbaren Last ──────
function NextPlateTip({ targetWeight, barbellWeight, plateCounts, fmt, dumbbell }) {
  const suggestion = useMemo(
    () => nextAchievableWeight(targetWeight, barbellWeight, plateCounts, 2.5),
    [targetWeight, barbellWeight, plateCounts]
  )
  if (!suggestion) return null
  return (
    <div className="mt-2 px-3 py-2 rounded-xl bg-orange-900/30 border border-orange-700/40 text-xs text-orange-200">
      Mit deinen verfügbaren Scheiben sind <span className="font-bold">{targetWeight} kg</span> nicht
      darstellbar. Nächstes machbares Gewicht:{' '}
      <span className="font-bold text-white">{fmt ? fmt(suggestion.weight) : `${suggestion.weight} kg`}</span>
      {dumbbell ? ' (pro Hantel)' : ` · ${suggestion.plates.map(p => `${p.count}×${p.size}`).join(' ')}`}
    </div>
  )
}
