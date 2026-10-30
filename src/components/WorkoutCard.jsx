import React, { useState, useMemo } from 'react'
import { db } from '../db/database'
import { calcPlatesPerSide, nextAchievableWeight } from '../logic/plateCalculator'
import { previewTMChange, tmAfterWeightEdit } from '../logic/autoregulation'
import { isDumbbell, usesBarbellPlates, effectiveBarWeight, formatWeight, isEzBar, isValidWeight, BAR_WEIGHTS } from '../logic/equipment'
import { sessionTargets } from '../logic/program'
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
          className="w-12 text-center text-xl font-semibold bg-transparent text-white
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
    <div className={`rounded-xl transition-all bg-raised`}>
      <div className="flex items-center gap-2 px-3 py-2">
        {/* Checkbox */}
        <button
          onClick={onCheck}
          className={`w-11 h-11 -ml-1 rounded-full flex-shrink-0 flex items-center justify-center transition-all active:scale-90
            ${checked ? 'bg-primary text-black' : 'bg-active text-muted'}`}
        >
          <IconCheck size={18} />
        </button>

        {/* Info */}
        <div className="flex-1 min-w-0">
          <div className={`text-sm font-semibold ${checked ? 'line-through text-faint' : 'text-white'}`}>
            {set.label} <span className="text-muted font-normal">({set.description})</span>
          </div>
          <div className="text-xs text-faint">
            {displayWeight} kg{dumbbell ? '/Hantel' : ''}{set.reps ? ` × ${set.reps} Wdh.` : ' – freie Wdh.'}
          </div>
        </div>

        {/* Scheiben-Toggle — nur bei Stangen-/Kurzhantel-Übungen */}
        {hasDetail && (
          <button
            onClick={() => setShowPlates(p => !p)}
            className="text-faint hover:text-muted transition-colors px-1"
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
  const { setGoal, repsPerSet } = sessionTargets(exerciseLog, exercise)
  const manuallyClosed = exerciseLog.manuallyClosed ?? false
  const isDone = manuallyClosed || (exerciseLog.setsCompleted !== null && exerciseLog.rirOnLastSet !== null)
  const isComplete = manuallyClosed || ((exerciseLog.setsCompleted ?? -1) >= setGoal && exerciseLog.rirOnLastSet !== null)
  const checked = warmupChecked ?? [false, false, false, false, false]
  const warmupDone = checked.filter(Boolean).length
  const tmPreview = previewTMChange(exercise, exerciseLog)

  async function handleWeightChange() {
    const inputValue = parseFloat(weightInput)
    setEditingWeight(false)
    if (!isValidWeight(exercise, inputValue)) return
    // Bei Kurzhanteln wird "pro Hantel" eingegeben, gespeichert wird weiterhin das Gesamtgewicht
    const newWeight = dumbbell ? inputValue * 2 : inputValue
    const log = await db.workoutLogs.get(logId)
    const updatedExercises = log.exercises.map(e =>
      e.exerciseId === exerciseLog.exerciseId ? { ...e, weight: newWeight } : e
    )
    await db.workoutLogs.update(logId, { exercises: updatedExercises })
    // TM ableiten — in der Deload-Einheit nicht (TM eingefroren, siehe tmAfterWeightEdit)
    const newTM = tmAfterWeightEdit(exercise, exerciseLog, newWeight, deloadActive)
    if (newTM != null) await db.exercises.update(exercise.id, { trainingMax: newTM })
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
        className={`card flex items-center gap-3 cursor-pointer active:opacity-70 transition-all
          ${isComplete ? '' : isDone ? 'border-l-amber-600/60' : ''}
          ${!isDone ? 'opacity-70' : ''}`}
        onClick={onActivate}
      >
        <span className={`flex-shrink-0 ${manuallyClosed ? 'text-amber-300' : isDone ? 'text-primary' : 'text-faint'}`}>
          {manuallyClosed ? <IconStop size={18} /> : isDone ? <IconCheck size={18} /> : <IconCircle size={18} />}
        </span>
        <div className="flex-1 min-w-0">
          <div className="font-medium text-white text-sm leading-tight truncate">{exercise.name}</div>
          <div className="text-xs text-muted mt-0.5">
            {manuallyClosed
              ? `Manuell beendet · ${exerciseLog.setsCompleted ?? 0}/${setGoal} Sätze`
              : isDone
                ? `${fmtWeight(weight)} · ${exerciseLog.setsCompleted}/${setGoal} Sätze · RIR ${exerciseLog.rirOnLastSet}`
                : `${fmtWeight(weight)} · ${repsPerSet} × ${setGoal}${exerciseLog.setsCompleted ? ` · Satz ${exerciseLog.setsCompleted}/${setGoal}` : ''}`}
          </div>
        </div>
        <IconChevronRight size={14} className="text-faint flex-shrink-0" />
      </div>
    )
  }

  return (
    <div className={`card transition-all ${isComplete ? ' opacity-80' : ''}`}>

      {/* Header */}
      <div className="flex items-start justify-between mb-3">
        <div className="flex-1 min-w-0 mr-2">
          <h3 className="font-semibold text-white text-2xl leading-tight flex items-center gap-2">
            {exercise.name}
            <button
              onClick={() => setShowGuide(true)}
              className="text-faint hover:text-muted active:scale-90 transition-all flex-shrink-0"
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
              className="text-faint hover:text-muted transition-colors px-2 py-1 rounded-lg bg-raised active:scale-95"
              title="Übung manuell beenden"
            >
              <IconStop size={13} />
            </button>
          )}
          {isComplete && !manuallyClosed && <IconCheck size={20} className="text-primary" />}
        </div>
      </div>

      {/* Manuell beendet Banner */}
      {manuallyClosed && (
        <div className="mb-3 px-3 py-2 rounded-xl bg-raised text-xs text-muted">
          Manuell beendet – kein TM-Update (außer alle Sätze + RIR gesetzt)
        </div>
      )}

      {/* Gewicht + Ziel */}
      <div className="grid grid-cols-3 gap-2 mb-3 bg-raised rounded-2xl p-3">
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
              className="w-24 bg-ground text-primary text-center text-xl font-semibold px-2 py-0.5 rounded-lg border border-control outline-none num"
              step={dumbbell ? (exercise.rounding ?? 2.5) / 2 : (exercise.rounding ?? 2.5)}
              min={0}
              autoFocus
              onClick={e => e.stopPropagation()}
            />
          ) : (
            <div className="text-[40px] leading-[44px] font-semibold text-primary num" style={{ letterSpacing: '-0.02em' }}>{dumbbell ? weight / 2 : weight} kg</div>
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
        <div className="mb-3 px-3 py-2 rounded-xl bg-raised text-xs text-muted">
          <span className="text-faint">Letztes Mal ({lastTime.date}):</span>{' '}
          {fmtWeight(lastTime.weight)} · {lastTime.setsCompleted}/{lastTime.setGoal} Sätze · RIR {lastTime.rirOnLastSet ?? '–'}
          {lastTime.notes && (
            <div className="italic text-faint mt-0.5">„{lastTime.notes}"</div>
          )}
        </div>
      )}

      {/* ─── Aufwärmsätze (entfallen bei Assistenzübungen) ─────────────── */}
      {warmupSets && warmupDone < checked.length && (
        <>
          <button
            onClick={() => setShowWarmup(p => !p)}
            className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-sm transition-all mb-2
              ${showWarmup ? 'bg-active text-white' : 'bg-raised text-muted'}`}
          >
            <span className="flex items-center gap-1.5">
              <IconFlame size={14} /> Aufwärmsätze
              {warmupDone > 0 && (
                <span className="ml-1 text-xs bg-active text-white px-1.5 py-0.5 rounded-full">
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
              ${showPlates ? 'bg-raised text-muted' : 'bg-raised text-muted'}`}
          >
            <span className="flex items-center gap-1.5">
              {dumbbell ? <IconDumbbell size={14} /> : <IconBarbell size={14} />} {dumbbell ? 'Hantelgewicht' : 'Scheibenrechner'}
              {activeWarmupSet && (
                <span className="ml-1 text-xs bg-active text-white px-1.5 py-0.5 rounded-full">
                  {activeWarmupSet.description} · {fmtWeight(activeWarmupSet.weight)}
                </span>
              )}
            </span>
            {showPlates ? <IconChevronUp size={13} /> : <IconChevronDown size={13} />}
          </button>

          {/* Stangenwahl — nur eine Belade-Frage, ändert das Arbeitsgewicht nicht */}
          {showPlates && plated && !isEzBar(exercise) && (
            <div className="flex items-center justify-between gap-2 bg-raised rounded-xl px-3 py-2 mb-2">
              <span className="text-xs text-muted">Stange</span>
              <select
                value={exercise.barWeight ?? barbellWeight}
                onChange={e => db.exercises.update(exercise.id, { barWeight: Number(e.target.value) }).then(onUpdate)}
                className="bg-ground text-white px-2 py-1 rounded-lg text-sm outline-none focus:border-white/40"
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
                  className="w-10 h-10 rounded-full bg-primary text-black active:scale-90 transition-all flex items-center justify-center flex-shrink-0"
                >
                  <IconCheck size={15} />
                </button>
              ) : null
          }
        />
      </div>
      {exerciseLog.repsActual && (
        <div className="text-xs text-faint -mt-1 text-center">
          e1RM nutzt die tatsächlichen Reps (Soll: {repsPerSet}).
        </div>
      )}

      {/* Live-Vorschau der Autoregulation — zeigt die Konsequenz der Eingabe sofort,
          statt erst in der Zusammenfassung. */}
      {tmPreview && (
        <div className="mt-2 px-3 py-2 rounded-xl bg-raised text-xs text-muted text-center">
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
      <div className="mt-2 flex items-center gap-2 bg-raised rounded-xl px-3 py-2">
        <span className="text-xs text-faint flex-shrink-0">Setup</span>
        <input
          type="text"
          defaultValue={exercise.setupNote ?? ''}
          placeholder="z.B. Rack Loch 7 · Bank 30° · Griff Ring"
          onBlur={e => {
            const val = e.target.value.trim()
            if (val === (exercise.setupNote ?? '')) return
            db.exercises.update(exercise.id, { setupNote: val }).then(onUpdate)
          }}
          className="flex-1 min-w-0 bg-transparent text-sm text-muted outline-none placeholder:text-faint"
        />
      </div>

      {/* Notiz */}
      <button onClick={() => setShowNotes(p => !p)}
        className="text-xs text-faint mt-2 flex items-center gap-1 hover:text-muted">
        {showNotes ? <IconChevronUp size={11} /> : <IconChevronDown size={11} />} Notiz
      </button>
      {showNotes && (
        <textarea
          className="mt-2 w-full bg-raised rounded-xl p-2 text-sm text-muted
                     border border-rule resize-none outline-none focus:border-white/40"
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
    <div className="mt-2 px-3 py-2 rounded-xl bg-raised text-xs text-muted">
      Mit deinen verfügbaren Scheiben sind <span className="font-semibold">{targetWeight} kg</span> nicht
      darstellbar. Nächstes machbares Gewicht:{' '}
      <span className="font-semibold text-white">{fmt ? fmt(suggestion.weight) : `${suggestion.weight} kg`}</span>
      {dumbbell ? ' (pro Hantel)' : ` · ${suggestion.plates.map(p => `${p.count}×${p.size}`).join(' ')}`}
    </div>
  )
}
