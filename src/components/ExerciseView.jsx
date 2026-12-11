import React, { useState, useMemo } from 'react'
import { shortOf } from '../logic/rehabTherapyUi'
import { db } from '../db/database'
import { calcPlatesPerSide, nextAchievableWeight, platesToList } from '../logic/plateCalculator'
import { previewTMChange, tmAfterWeightEdit } from '../logic/autoregulation'
import { isDumbbell, usesBarbellPlates, effectiveBarWeight, formatWeight, isEzBar, isValidWeight, BAR_WEIGHTS } from '../logic/equipment'
import { sessionTargets } from '../logic/program'
import BarbellView from './BarbellView'
import DumbbellView from './DumbbellView'
import ExerciseGuide from './ExerciseGuide'
import { getGuide } from '../data/exerciseGuides'
import {
  IconCheck, IconStop, IconFlame, IconBarbell, IconDumbbell,
  IconChevronDown, IconChevronUp, IconInfo, IconHand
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
          placeholder="?"
          onChange={e => update(e.target.value === '' ? min : Number(e.target.value))}
          onWheel={e => {
            if (e.deltaY !== 0) e.preventDefault()
            const dir = e.deltaY < 0 ? 1 : -1  // Scroll hoch = +, runter = −
            update((value ?? 0) + dir * step)
          }}
          className="w-12 text-center text-xl font-semibold bg-transparent text-white placeholder:text-faint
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

// ─── Hilfen ──────────────────────────────────────────────────────────────────
const nf = n => (n == null ? '–' : Number(n).toLocaleString('de-DE', { maximumFractionDigits: 2 }))

// ─── ExerciseView (eine Übung auf einmal) ───────────────────────────────────
export default function ExerciseView({
  exerciseLog, exercise, logId, onUpdate, onConfirmRIR, onLogClosed,
  onSetToggle, setTimes = [],
  warmupChecked, onWarmupCheck, onSkipAllWarmup, warmupSets,
  barbellWeight, plateCounts, lastTime, deloadActive = false,
  nextExercise, replacesName = null, children,
}) {
  const [showDetails, setShowDetails] = useState(false)
  const [showWarmup, setShowWarmup]   = useState(false)
  const [showNotes, setShowNotes]     = useState(false)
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
  // Soll-Werte kommen aus dem Log (Wochenschema/Raster) — die Übung dient nur als Fallback für Alt-Logs.
  const { setGoal, repsPerSet } = sessionTargets(exerciseLog, exercise)
  const rirTarget = exerciseLog.lastSetRIRTarget ?? exercise.lastSetRIRTarget
  const manuallyClosed = exerciseLog.manuallyClosed ?? false
  const setsCompleted = exerciseLog.setsCompleted ?? 0
  const allSetsDone = setsCompleted >= setGoal
  const checked = warmupChecked ?? [false, false, false, false, false]
  const warmupDone = checked.filter(Boolean).length
  const tmPreview = previewTMChange(exercise, exerciseLog)
  // Reha: eingefrorene TMs (Faktor-Übungen) ändern sich nie — wie in der Deload-Einheit
  const rehabFrozen = !!exerciseLog.tmFrozen
  const tmLocked = deloadActive || rehabFrozen
  const repsText = exerciseLog.repsLabel ?? repsPerSet ?? 'freie'
  const rehabNote = exerciseLog.rehabNote ?? null
  const intensity = exercise.trainingMax > 0 && weight != null && !bodyweight
    ? Math.round((weight / exercise.trainingMax) * 1000) / 10 : null

  async function handleWeightChange() {
    const inputValue = parseFloat(weightInput.replace(',', '.'))
    setEditingWeight(false)
    if (!isValidWeight(exercise, inputValue)) return
    // Bei Kurzhanteln wird "pro Hantel" eingegeben, gespeichert wird weiterhin das Gesamtgewicht
    const newWeight = dumbbell ? inputValue * 2 : inputValue
    const log = await loadOpenLog()
    if (!log) return
    const updatedExercises = log.exercises.map(e =>
      e.exerciseId === exerciseLog.exerciseId ? { ...e, weight: newWeight } : e
    )
    await db.workoutLogs.update(logId, { exercises: updatedExercises })
    // TM ableiten — in der Deload-Einheit nicht (TM eingefroren, siehe tmAfterWeightEdit)
    const newTM = tmAfterWeightEdit(exercise, exerciseLog, newWeight, tmLocked)
    if (newTM != null) await db.exercises.update(exercise.id, { trainingMax: newTM })
    onUpdate()
  }

  /** Log frisch lesen; ist die Einheit schon abgeschlossen (Auto-Ende/anderer Tab), nichts schreiben. */
  async function loadOpenLog() {
    const log = await db.workoutLogs.get(logId)
    if (!log || log.completed) { onLogClosed?.(); return null }
    return log
  }

  async function updateField(field, value) {
    const log = await loadOpenLog()
    if (!log) return
    const updated = log.exercises.map(e =>
      e.exerciseId === exerciseLog.exerciseId ? { ...e, [field]: value } : e
    )
    // Satz-Eingabe per Stepper zählt wie der Haken: letzte Aktivität für das Auto-Ende
    await db.workoutLogs.update(logId, {
      exercises: updated,
      ...(field === 'setsCompleted' ? { lastSetAt: Date.now() } : {}),
    })
    onUpdate()
  }

  async function handleManualClose() {
    await updateField('manuallyClosed', true)
    onConfirmRIR?.()
  }

  async function handleConfirmRIR() {
    const log = await loadOpenLog()
    if (!log) return
    const updated = log.exercises.map(e =>
      e.exerciseId === exerciseLog.exerciseId
        ? { ...e, rirOnLastSet: e.rirOnLastSet ?? 0 }
        : e
    )
    await db.workoutLogs.update(logId, { exercises: updated })
    onUpdate()
    onConfirmRIR?.()
  }

  const nextWarmupIdx = checked.findIndex(v => !v)
  const nextWarmup = warmupSets && nextWarmupIdx !== -1 ? warmupSets[nextWarmupIdx] : null
  const showRirBlock = allSetsDone && !manuallyClosed
  const perSideText = plateData && plateData.plates?.length
    ? platesToList(plateData.plates).map(nf).join(' + ') : null

  return (
    <div>
      {/* Name + Subline */}
      <div className="flex items-start justify-between gap-2 mt-3">
        <h2 className="text-2xl font-semibold text-white leading-tight min-w-0">{exercise.name}</h2>
        <button
          onClick={() => setShowGuide(true)}
          className="w-9 h-9 -mr-1.5 flex items-center justify-center rounded-full text-faint active:scale-90 transition-all flex-shrink-0"
          title="Ausführungsplan" aria-label="Ausführungsplan"
        >
          <IconInfo size={18} />
        </button>
      </div>
      {replacesName && (
        <span className="inline-block mt-1.5 px-2.5 py-0.5 rounded-full bg-raised text-xs text-muted">
          ersetzt {replacesName}
        </span>
      )}
      <p className="text-sm text-muted num mt-1">
        {setGoal} Sätze × {repsText} Wdh
        {exerciseLog.rpe != null
          ? <> · Start bei RPE {exerciseLog.rpe}</>
          : rirTarget != null && <> · letzter Satz bis RIR {rirTarget}</>}
      </p>

      {/* Reha-Pflichthinweis: immer sichtbar, nicht einklappbar */}
      {rehabNote && (
        <div className="mt-3 px-4 py-3 rounded-2xl bg-raised flex gap-3 items-start" role="note">
          <span className="text-white flex-shrink-0 mt-0.5"><IconHand size={18} /></span>
          <div>
            <div className="text-sm font-semibold text-white leading-snug">{rehabNote.title}</div>
            {rehabNote.detail && <div className="text-[13px] text-muted leading-snug mt-1">{rehabNote.detail}</div>}
          </div>
        </div>
      )}

      {/* Reha-Regel je Therapie (UX 7, RT-29): ein Hinweis je Regel, die strengere zuerst */}
      {(exerciseLog.rehabWhy ?? []).filter(w => (w.note || w.short) && (w.protocol !== 'biceps_lhb' || !rehabNote)).map(w => (
        <div key={`${w.protocol}:${w.short ?? ''}`} className="mt-3 px-4 py-3 rounded-2xl bg-raised flex gap-3 items-start" role="note" data-testid="reha-rule-note">
          <span className="text-white flex-shrink-0 mt-0.5"><IconHand size={18} /></span>
          <div>
            <div className="text-sm font-semibold text-white leading-snug">Reha-Regel · {shortOf(w.protocol)}</div>
            <div className="text-[13px] text-muted leading-snug mt-1">{w.note ?? w.short}</div>
          </div>
        </div>
      ))}

      {/* Bestätigte Rückstufung „Last −10 %“ (gilt bis zum Phasenwechsel oder bis Fabian sie aufhebt) */}
      {exerciseLog.rehabReducedBy != null && (
        <div className="mt-3 px-3 py-2 rounded-xl bg-raised text-[13px] text-muted" data-testid="reha-reduced">
          Last −{Math.round((1 - exerciseLog.rehabReducedBy) * 100)} % (Rückstufung) · aufheben im Phasen-Screen
        </div>
      )}

      {manuallyClosed && (
        <div className="mt-3 px-3 py-2 rounded-xl bg-raised text-xs text-muted">
          Manuell beendet – kein TM-Update (außer alle Sätze + RIR gesetzt)
        </div>
      )}

      {/* Gewicht + TM */}
      <div className="flex items-end justify-between mt-4">
        <div className="min-w-0">
          {editingWeight ? (
            <input
              type="number" inputMode="decimal"
              value={weightInput}
              onChange={e => setWeightInput(e.target.value)}
              onBlur={handleWeightChange}
              onKeyDown={e => { if (e.key === 'Enter') e.target.blur() }}
              className="w-32 bg-surface text-primary text-[40px] leading-[44px] font-semibold px-2 rounded-xl border border-control outline-none num"
              step={dumbbell ? (exercise.rounding ?? 2.5) / 2 : (exercise.rounding ?? 2.5)}
              min={0}
              autoFocus
              aria-label={dumbbell ? 'Gewicht pro Hantel' : 'Gewicht'}
            />
          ) : bodyweight && !(weight > 0) ? (
            <div className="text-[28px] leading-[44px] font-semibold text-primary">Körpergewicht</div>
          ) : (
            <button
              className="text-left active:opacity-70"
              onClick={() => { setWeightInput(String(dumbbell ? weight / 2 : weight)); setEditingWeight(true) }}
              aria-label="Gewicht ändern"
            >
              <div className="text-[40px] leading-[44px] font-semibold text-primary num" style={{ letterSpacing: '-0.02em' }}>
                {bodyweight && <span className="text-muted text-base font-normal mr-1.5">KG +</span>}
                {nf(dumbbell ? weight / 2 : weight)}<span className="text-base font-normal text-muted ml-1">kg</span>
              </div>
            </button>
          )}
          {dumbbell && <div className="text-xs text-faint num mt-0.5">je Hantel · 2 × {nf(weight / 2)} kg</div>}
        </div>
        {!bodyweight && exercise.trainingMax > 0 && (
          <div className="text-right text-sm text-muted num leading-snug flex-shrink-0">
            TM {nf(Math.round(exercise.trainingMax * 10) / 10)} kg
            {intensity != null && <><br />{nf(intensity)} %</>}
          </div>
        )}
      </div>

      {/* Scheibenansicht */}
      {(plated || dumbbell) && (
        <div className="bg-surface rounded-2xl px-4 py-3 mt-3">
          {dumbbell ? (
            <DumbbellView weightPerHand={weight / 2} className="!mt-0 bg-transparent" />
          ) : plateData && (
            <>
              <BarbellView
                plates={plateData.plates}
                barbellWeight={plateData.barbellWeight}
                perSide={plateData.perSide}
                possible={plateData.possible}
                remainder={plateData.remainder}
                className="!mt-0 bg-transparent"
              />
              <p className="text-xs text-faint num mt-1">
                Pro Seite {perSideText ?? '–'} · Stange {nf(barWeight)} kg
              </p>
              {!plateData.possible && (
                <NextPlateTip
                  targetWeight={weight}
                  barbellWeight={barWeight}
                  plateCounts={plateCounts}
                  fmt={fmtWeight}
                  dumbbell={dumbbell}
                />
              )}
            </>
          )}
        </div>
      )}

      {/* Aufwärmsätze (entfallen bei Assistenzübungen) */}
      {warmupSets && warmupDone < checked.length && (
        <div className="mt-3">
          <button
            onClick={() => setShowWarmup(p => !p)}
            className="w-full min-h-[44px] flex items-center justify-between px-3 py-2 rounded-xl text-sm bg-raised text-muted active:opacity-80"
            aria-expanded={showWarmup}
          >
            <span className="flex items-center gap-1.5 min-w-0">
              <IconFlame size={14} /> Aufwärmsätze
              <span className="text-xs text-faint num">{warmupDone}/{checked.length}</span>
              {nextWarmup && !showWarmup && (
                <span className="text-xs text-faint num truncate">
                  · als Nächstes {nf(dumbbell ? nextWarmup.weight / 2 : nextWarmup.weight)} kg{nextWarmup.reps ? ` × ${nextWarmup.reps}` : ''}
                </span>
              )}
            </span>
            {showWarmup ? <IconChevronUp size={13} /> : <IconChevronDown size={13} />}
          </button>
          {showWarmup && (
            <div className="space-y-1.5 mt-2">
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
          <button
            onClick={onSkipAllWarmup}
            className="w-full min-h-[44px] text-xs text-faint active:text-muted text-center"
          >
            Schon aufgewärmt? Alle Aufwärmsätze dieser Übung überspringen
          </button>
        </div>
      )}

      {/* Satz-Reihen */}
      <div className="mt-3">
        {Array.from({ length: setGoal }).map((_, i) => {
          const n = i + 1
          const done = i < setsCompleted
          const isNext = i === setsCompleted
          const isLast = n === setGoal
          const tappable = (isNext || i === setsCompleted - 1) && !manuallyClosed
          const sub = done
            ? (setTimes[i] ? `erledigt ${setTimes[i]}` : 'erledigt')
            : isLast && rirTarget != null ? `Wdh bis RIR ${rirTarget} eintragen`
            : isNext ? 'als Nächstes' : null
          return (
            <div key={n} className="grid grid-cols-[64px_1fr_auto] items-center min-h-[56px] gap-2 border-t border-rule first:border-t-0">
              <span className="text-sm text-faint">Satz {n}</span>
              <span className="text-base font-medium text-white num">
                {repsPerSet ? `${repsPerSet}${isLast && rirTarget != null && !done ? '+' : ''} Wdh` : 'freie Wdh'}
                {sub && <small className="block text-xs font-normal text-faint">{sub}</small>}
              </span>
              <button
                onClick={() => onSetToggle(i)}
                disabled={!tappable}
                aria-label={done ? `Satz ${n} zurücknehmen` : `Satz ${n} abhaken`}
                aria-pressed={done}
                className={`w-11 h-11 rounded-full flex items-center justify-center transition-transform active:scale-90 disabled:active:scale-100
                  ${done ? 'bg-primary text-black' : 'bg-raised text-muted'} ${!tappable && !done ? 'opacity-60' : ''}`}
              >
                <IconCheck size={20} />
              </button>
            </div>
          )
        })}
      </div>

      {/* RIR / Ist-Wdh nach dem letzten Satz */}
      {showRirBlock && (
        <div className="mt-3 bg-surface rounded-2xl p-4">
          <div className="flex flex-col gap-3">
            <Stepper label="Reps (Ist, letzter Satz)" value={exerciseLog.repsActual ?? repsPerSet} min={0} max={(repsPerSet ?? 0) + 15}
              onChange={v => updateField('repsActual', v)} />
            <Stepper label="RIR letzter Satz" value={exerciseLog.rirOnLastSet} min={0} max={10}
              onChange={v => updateField('rirOnLastSet', v)} />
          </div>
          {exerciseLog.repsActual && (
            <p className="text-xs text-faint text-center mt-2">e1RM nutzt die tatsächlichen Reps (Soll: {repsPerSet}).</p>
          )}
          <button
            onClick={exerciseLog.rirOnLastSet === null ? handleConfirmRIR : () => onConfirmRIR?.()}
            className="btn-primary mt-3"
          >
            <IconCheck size={15} /> {exerciseLog.rirOnLastSet === null ? 'Übung abschließen' : 'Weiter'}
          </button>
        </div>
      )}

      {/* Live-Vorschau der Autoregulation */}
      {tmPreview && (
        <div className="mt-3 px-3 py-2 rounded-xl bg-surface text-xs text-muted text-center">
          {tmLocked ? (
            <>{rehabFrozen && !deloadActive ? 'Reha-Modus' : 'Deload-Woche'} · TM bleibt bei {Math.round(exercise.trainingMax * 10) / 10} kg</>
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

      {/* Pausentimer (vom Screen geliefert) */}
      {children}

      {/* Details */}
      <button
        onClick={() => setShowDetails(p => !p)}
        className="w-full min-h-[44px] mt-3 flex items-center justify-between px-3 rounded-xl bg-surface text-sm text-muted"
        aria-expanded={showDetails}
      >
        <span>Details</span>
        {showDetails ? <IconChevronUp size={14} /> : <IconChevronDown size={14} />}
      </button>

      {showDetails && (
        <div className="mt-2 space-y-3">
          {lastTime && (
            <div className="px-3 py-2 rounded-xl bg-surface text-xs text-muted">
              <span className="text-faint">Letztes Mal ({lastTime.date}):</span>{' '}
              {fmtWeight(lastTime.weight)} · {lastTime.setsCompleted}/{lastTime.setGoal} Sätze · RIR {lastTime.rirOnLastSet ?? '–'}
              {lastTime.notes && <div className="italic text-faint mt-0.5">„{lastTime.notes}"</div>}
            </div>
          )}

          <div className="bg-surface rounded-2xl p-4 flex flex-col gap-3">
            <Stepper label="Sätze erledigt" value={exerciseLog.setsCompleted} min={0} max={setGoal + 2}
              onChange={v => updateField('setsCompleted', v)} />
            {!showRirBlock && (
              <>
                <Stepper label="Reps (Ist)" value={exerciseLog.repsActual} min={0} max={(repsPerSet ?? 0) + 15}
                  onChange={v => updateField('repsActual', v)} />
                <Stepper label="RIR letzter Satz" value={exerciseLog.rirOnLastSet} min={0} max={10}
                  onChange={v => updateField('rirOnLastSet', v)} />
              </>
            )}
          </div>

          {/* Stangenwahl — ändert das Arbeitsgewicht nicht */}
          {plated && !isEzBar(exercise) && (
            <div className="flex items-center justify-between gap-2 bg-surface rounded-xl px-3 py-2">
              <span className="text-xs text-muted">Stange</span>
              <select
                value={exercise.barWeight ?? barbellWeight}
                onChange={e => db.exercises.update(exercise.id, { barWeight: Number(e.target.value) }).then(onUpdate)}
                className="bg-ground text-white px-2 py-1 rounded-lg text-sm outline-none"
              >
                {BAR_WEIGHTS.map(w => (
                  <option key={w} value={w}>{w} kg{w === barbellWeight ? ' (Standard)' : ''}</option>
                ))}
              </select>
            </div>
          )}

          {/* Setup-Notiz — klebt an der Übung, nicht an der Einheit */}
          <div className="flex items-center gap-2 bg-surface rounded-xl px-3 py-2">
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

          <button onClick={() => setShowNotes(p => !p)}
            className="text-xs text-faint min-h-[44px] flex items-center gap-1 hover:text-muted">
            {showNotes ? <IconChevronUp size={11} /> : <IconChevronDown size={11} />} Notiz
          </button>
          {showNotes && (
            <textarea
              className="w-full bg-surface rounded-xl p-2 text-sm text-muted border border-rule resize-none outline-none focus:border-white/40"
              rows={2} placeholder="Optionale Notiz..."
              value={exerciseLog.notes || ''}
              onChange={e => updateField('notes', e.target.value)}
            />
          )}

          {!manuallyClosed && (
            <button
              onClick={handleManualClose}
              className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-full border border-control text-sm text-white active:scale-[.98]"
            >
              <IconStop size={13} /> Übung manuell beenden
            </button>
          )}
        </div>
      )}

      {nextExercise && (
        <div className="flex items-baseline justify-between mt-4 text-sm">
          <span className="text-faint">Danach</span>
          <span className="text-muted num">
            <b className="font-semibold text-white">{nextExercise.name}</b>{' '}
            {nextExercise.weightText}
          </span>
        </div>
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
