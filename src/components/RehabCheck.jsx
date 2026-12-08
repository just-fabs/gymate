import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/database'
import { IconAlert, IconCheck } from './Icons'
import { useRehabDay } from './RehabTodayCard'
import { rehabInEffect } from '../logic/rehab'
import { rehabSuggestion, loadEffect, morningPoll, answerMorning, applySuggestion, undoSuggestion, normalizeCheck, CHECK_KEY, recordGkPain } from '../logic/rehabCheck'
import {
  MORNING_TITLE, MORNING_SUB, MORNING_CHOICES, TOAST_MS, UNDO_TOAST_MS, bannerView, toastText, bannerInfo, hasUndo,
  painFeedback, PAIN_FOLLOWUP, painOptions, painPick, painPickExercise,
} from '../logic/rehabCheckUi'

/** Morgenabfrage (UX 05): drei Tasten, keine Vorauswahl. Ein Tipp speichert, die Karte verschwindet. */
export function MorningPollView({ onAnswer, disabled = false }) {
  return (
    <section className="card !mb-4" aria-label={MORNING_TITLE} data-testid="reha-morning">
      <h2 className="text-base font-semibold text-white">{MORNING_TITLE}</h2>
      <p className="text-sm text-muted mt-0.5">{MORNING_SUB}</p>
      <div className="grid grid-cols-3 gap-2 mt-3" role="group" aria-label="Antwort">
        {MORNING_CHOICES.map(([value, label]) => (
          <button
            key={value} type="button" disabled={disabled} onClick={() => onAnswer?.(value)}
            className="min-h-[44px] rounded-full border border-control text-white text-sm font-medium active:scale-[.98] transition-transform"
          >{label}</button>
        ))}
      </div>
    </section>
  )
}

/** Rückstufungs-Banner (UX 06): nichts passiert ohne Tipp. */
export function SuggestionBannerView({ view, onChoose, disabled = false }) {
  if (!view) return null
  return (
    <section className="card !mb-4" aria-label={view.title} data-testid="reha-banner">
      <div className="flex items-center gap-2.5">
        <span className="text-muted flex-shrink-0"><IconAlert size={18} /></span>
        <h2 className="text-base font-semibold text-white">{view.title}</h2>
      </div>
      <p className="text-sm text-muted leading-snug mt-2">{view.text}</p>
      <div className="flex items-center gap-2 mt-3">
        <button
          type="button" disabled={disabled} onClick={() => onChoose?.(view.primary.choice)}
          className="min-h-[44px] px-6 rounded-full bg-white text-black text-sm font-semibold active:scale-[.98] transition-transform"
        >{view.primary.label}</button>
        {view.ignore && (
          <button
            type="button" disabled={disabled} onClick={() => onChoose?.(view.ignore.choice)}
            className="min-h-[44px] px-4 text-sm font-medium text-muted"
          >{view.ignore.label}</button>
        )}
      </div>
      {view.secondary && (
        <button
          type="button" disabled={disabled} onClick={() => onChoose?.(view.secondary.choice)}
          className="min-h-[44px] -ml-1 px-1 text-sm font-medium text-white underline underline-offset-4"
        >{view.secondary.label}</button>
      )}
    </section>
  )
}

/** Toast nach dem Tipp; mit `onUndo` steht rechts „Rückgängig“ (UX Soll 5, wie im Phasen-Screen). */
export function CheckToast({ text, onUndo }) {
  if (!text) return null
  return (
    <div role="status" className="fixed left-0 right-0 bottom-[84px] z-50 px-4 max-w-lg mx-auto" data-testid="reha-check-toast">
      <div className={`bg-raised rounded-full min-h-[48px] flex items-center justify-between gap-3 ${onUndo ? 'pl-5 pr-2' : 'px-5'}`}>
        <span className="text-sm text-white">{text}</span>
        {onUndo && (
          <button type="button" onClick={onUndo} className="min-h-[48px] px-4 text-sm font-semibold text-white underline underline-offset-2">Rückgängig</button>
        )}
      </div>
    </div>
  )
}

/**
 * Zustand für Startseite: offener Vorschlag (Banner) ODER fällige Morgenabfrage — nie beides
 * (Banner geht vor, siehe `morningPoll`). `plan` = [{ id, name, weight, exercise }] der heutigen Einheit.
 */
export function useRehabCheck({ program, rehab, plan = [], weightOf = null, pending = false }) {
  // K1: bei SBS/PPL und ohne aktive Reha gar nichts lesen (früh null; Abhängigkeit = Wirksamkeit)
  const inEffect = rehabInEffect(program, rehab)
  const data = useLiveQuery(async () => !inEffect ? null : ({
    workoutLogs: (await db.workoutLogs.toArray()).filter(l => l?.completed && l.rehab),
    rehabLogs: await db.rehabLogs.toArray(),
    check: normalizeCheck((await db.appState.get(CHECK_KEY))?.value),
    exercises: Object.fromEntries((await db.exercises.toArray()).map(e => [e.id, e])),
  }), [inEffect])
  const day = useRehabDay()
  const [toast, setToast] = useState(null) // { text, undoKey }
  const busy = useRef(false)
  const timer = useRef(null)
  useEffect(() => () => clearTimeout(timer.current), [])

  const now = useMemo(() => Date.now(), [data, day]) // eslint-disable-line react-hooks/exhaustive-deps
  // C2-M1: Gewicht vor/nach „Last −10 %“ über dieselbe Planrechnung wie die Vorschau (`weightOf` = planEntry)
  // C3-M1: `p.id` ist der PLATZ, die Schmerz-/Vorschlags-ID die ÜBUNG → über `p.exercise.id` suchen (getauschte Übungen tragen `rehabSlot`)
  const exerciseOf = id => plan.find(p => p.exercise?.id === id)?.exercise ?? data?.exercises[id]
  const effectOf = weightOf ? id => loadEffect({ exercise: exerciseOf(id), rehab, weightOf, now }) : null
  // Plan noch nicht geladen: kein Banner (sonst erst allgemein, dann mit Gewicht)
  const ctx = data && !pending ? { program, rehab, workoutLogs: data.workoutLogs, rehabLogs: data.rehabLogs, check: data.check, now, effectOf } : null
  const suggestion = ctx ? rehabSuggestion(ctx) : null
  const poll = ctx ? morningPoll(ctx) : { due: false, reason: 'loading' }

  const ex = suggestion?.exerciseId ? exerciseOf(suggestion.exerciseId) : null
  const info = bannerInfo(suggestion, ex)
  const view = suggestion ? bannerView(suggestion, info) : null

  function show(text, undoKey = null) {
    clearTimeout(timer.current)
    setToast({ text, undoKey })
    timer.current = setTimeout(() => setToast(null), undoKey ? UNDO_TOAST_MS : TOAST_MS)
  }
  async function choose(choice) {
    if (!suggestion || busy.current) return
    busy.current = true
    try {
      const done = await applySuggestion(suggestion, choice)
      if (done) show(toastText(suggestion, choice, info), hasUndo(choice) ? suggestion.key : null)
    } catch (err) {
      console.error('Rückstufung:', err)
    } finally { busy.current = false }
  }
  /** „Rückgängig“ im Toast: nimmt Last −10 % bzw. „eine Phase zurück“ zurück (Fix A), der Vorschlag ist wieder offen. */
  async function undo() {
    const key = toast?.undoKey
    if (!key || busy.current) return
    busy.current = true
    try {
      await undoSuggestion(key)
    } catch (err) {
      console.error('Rückgängig:', err)
    } finally { busy.current = false; clearTimeout(timer.current); setToast(null) }
  }
  async function answer(value) {
    if (busy.current) return
    busy.current = true
    try { await answerMorning(value) } catch (err) { console.error('Morgenabfrage:', err) } finally { busy.current = false }
  }

  return { suggestion, view, poll, toast: toast?.text ?? null, canUndo: !!toast?.undoKey, undo, choose, answer, showPoll: !suggestion && poll.due, showBanner: !!view }
}

/**
 * „Schmerz beim Training“ nach der GK-Einheit (Spec 13/17): Raster 0–10 (6 + 5, Tasten 56 px, keine Vorauswahl),
 * darunter die Zahl in Orange mit „n von 10 · über/unter der Grenze von 3“ (kein Rot). Über der Grenze folgt
 * „Bei welcher Übung?“ als ganze Zeilen (≥ 48 px) und „Keine bestimmte“. Ein Tipp speichert.
 */
export function GkPainCardView({ value, limit = 3, options = [], exerciseId = null, onPick, onPickExercise }) {
  const high = value != null && value > limit
  const rowCls = on => `w-full min-h-[48px] px-4 rounded-xl border text-left text-base flex items-center justify-between gap-3 active:scale-[.99] transition-transform
    ${on ? 'border-white text-white bg-raised' : 'border-control text-white'}`
  return (
    <section className="card" aria-label="Schmerz beim Training" data-testid="reha-gk-pain">
      <h2 className="text-base font-medium text-white">Schmerz beim Training</h2>
      <p className="text-xs text-faint mt-0.5">0 = kein Schmerz, 10 = stärkster Schmerz. Wie hoch war es höchstens?</p>
      <div className="grid grid-cols-6 gap-2 mt-3" role="group" aria-label="Schmerz von 0 bis 10">
        {Array.from({ length: 11 }, (_, i) => (
          <button
            key={i} type="button" aria-pressed={value === i} onClick={() => onPick?.(i)}
            className={`min-h-[56px] rounded-xl border text-lg font-medium num active:scale-95 transition-transform
              ${value === i ? 'bg-white text-black border-white' : 'border-control text-white'}`}
          >{i}</button>
        ))}
      </div>
      {value != null && (
        <p className="mt-3 flex items-baseline gap-2" data-testid="reha-gk-pain-value">
          <span className="text-[40px] leading-none font-semibold text-primary num">{value}</span>
          <span className="text-sm text-muted">{painFeedback(value, limit)}</span>
        </p>
      )}
      {high && <p className="text-sm text-muted mt-1" data-testid="reha-gk-pain-followup">{PAIN_FOLLOWUP}</p>}
      {high && options.length > 0 && (
        <div className="mt-4" role="group" aria-label="Bei welcher Übung?">
          <p className="text-sm font-medium text-white">Bei welcher Übung?</p>
          <div className="flex flex-col gap-2 mt-2">
            {options.map(o => (
              <button key={o.id} type="button" aria-pressed={exerciseId === o.id} onClick={() => onPickExercise?.(o.id)} className={rowCls(exerciseId === o.id)}>
                <span className="min-w-0 truncate">{o.name}</span>
                {exerciseId === o.id && <IconCheck size={18} strokeWidth={3} />}
              </button>
            ))}
            <button type="button" aria-pressed={exerciseId == null} onClick={() => onPickExercise?.(null)} className={rowCls(exerciseId == null)}>
              <span>Keine bestimmte</span>
              {exerciseId == null && <IconCheck size={18} strokeWidth={3} />}
            </button>
          </div>
        </div>
      )}
    </section>
  )
}

export function GkPainCard({ log, exercises, limit = 3 }) {
  const [saved, setSaved] = useState(null)
  const current = saved ?? log?.rehabPain ?? null
  const options = painOptions(log, exercises)
  const save = (value, exerciseId) => recordGkPain(log.id, value, exerciseId).then(() => setSaved({ value, exerciseId })).catch(err => console.error('GK-Schmerz:', err))
  return (
    <GkPainCardView
      value={current?.value ?? null} exerciseId={current?.exerciseId ?? null} limit={limit} options={options}
      // K8: eine neue Schmerzzahl behält die gewählte Übung
      onPick={v => save(...painPick(current, v))}
      onPickExercise={id => { const args = painPickExercise(current, id); if (args) save(...args) }}
    />
  )
}
