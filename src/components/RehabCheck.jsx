import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/database'
import { IconAlert } from './Icons'
import { useRehabDay } from './RehabTodayCard'
import { rehabInEffect } from '../logic/rehab'
import { rehabSuggestion, morningPoll, answerMorning, applySuggestion, normalizeCheck, CHECK_KEY, recordGkPain } from '../logic/rehabCheck'
import {
  MORNING_TITLE, MORNING_SUB, MORNING_CHOICES, TOAST_MS, bannerView, toastText, reducedWeight,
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
        <button
          type="button" disabled={disabled} onClick={() => onChoose?.(view.ignore.choice)}
          className="min-h-[44px] px-4 text-sm font-medium text-muted"
        >{view.ignore.label}</button>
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

export function CheckToast({ text }) {
  if (!text) return null
  return (
    <div role="status" className="fixed left-0 right-0 bottom-[84px] z-50 px-4 max-w-lg mx-auto" data-testid="reha-check-toast">
      <div className="bg-raised rounded-full min-h-[48px] px-5 flex items-center">
        <span className="text-sm text-white">{text}</span>
      </div>
    </div>
  )
}

/**
 * Zustand für Startseite: offener Vorschlag (Banner) ODER fällige Morgenabfrage — nie beides
 * (Banner geht vor, siehe `morningPoll`). `plan` = [{ id, name, weight, exercise }] der heutigen Einheit.
 */
export function useRehabCheck({ program, rehab, plan = [] }) {
  // K1: bei SBS/PPL und ohne aktive Reha gar nichts lesen (früh null; Abhängigkeit = Wirksamkeit)
  const inEffect = rehabInEffect(program, rehab)
  const data = useLiveQuery(async () => !inEffect ? null : ({
    workoutLogs: (await db.workoutLogs.toArray()).filter(l => l?.completed && l.rehab),
    rehabLogs: await db.rehabLogs.toArray(),
    check: normalizeCheck((await db.appState.get(CHECK_KEY))?.value),
    names: Object.fromEntries((await db.exercises.toArray()).map(e => [e.id, e.name])),
  }), [inEffect])
  const day = useRehabDay()
  const [toast, setToast] = useState(null)
  const busy = useRef(false)
  const timer = useRef(null)
  useEffect(() => () => clearTimeout(timer.current), [])

  const now = useMemo(() => Date.now(), [data, day]) // eslint-disable-line react-hooks/exhaustive-deps
  const ctx = data ? { program, rehab, workoutLogs: data.workoutLogs, rehabLogs: data.rehabLogs, check: data.check, now } : null
  const suggestion = ctx ? rehabSuggestion(ctx) : null
  const poll = ctx ? morningPoll(ctx) : { due: false, reason: 'loading' }

  const entry = suggestion?.exerciseId ? plan.find(p => p.id === suggestion.exerciseId) : null
  const info = {
    name: data?.names[suggestion?.exerciseId] ?? entry?.name,
    ...(entry?.weight > 0 ? {
      weight: entry.weight,
      newWeight: reducedWeight(entry.weight, suggestion.loadFactor, entry.exercise?.rounding),
      fmt: w => entry.fmt(w),
    } : {}),
  }
  const view = suggestion ? bannerView(suggestion, info) : null

  function show(text) {
    clearTimeout(timer.current)
    setToast(text)
    timer.current = setTimeout(() => setToast(null), TOAST_MS)
  }
  async function choose(choice) {
    if (!suggestion || busy.current) return
    busy.current = true
    try {
      const done = await applySuggestion(suggestion, choice)
      if (done) show(toastText(suggestion, choice, info))
    } catch (err) {
      console.error('Rückstufung:', err)
    } finally { busy.current = false }
  }
  async function answer(value) {
    if (busy.current) return
    busy.current = true
    try { await answerMorning(value) } catch (err) { console.error('Morgenabfrage:', err) } finally { busy.current = false }
  }

  return { suggestion, view, poll, toast, choose, answer, showPoll: !suggestion && poll.due, showBanner: !!view }
}

/**
 * „Schmerz beim Training“ nach der GK-Einheit (Spec 17, Raster 0–10, keine Vorauswahl). Ein Tipp speichert.
 * Über der Grenze: optional die betroffene Übung wählen (sonst nur allgemeiner Hinweis).
 */
export function GkPainCardView({ value, limit = 3, options = [], exerciseId = null, onPick, onPickExercise }) {
  const high = value != null && value > limit
  return (
    <section className="card" aria-label="Schmerz beim Training" data-testid="reha-gk-pain">
      <h2 className="text-base font-medium text-white">Schmerz beim Training</h2>
      <p className="text-xs text-faint mt-0.5">0 = kein Schmerz, 10 = stärkster Schmerz. Der höchste Wert beim Üben.</p>
      <div className="grid grid-cols-6 gap-2 mt-3" role="group" aria-label="Schmerz von 0 bis 10">
        {Array.from({ length: 11 }, (_, i) => (
          <button
            key={i} type="button" aria-pressed={value === i} onClick={() => onPick?.(i)}
            className={`min-h-[44px] rounded-xl border text-base font-medium num active:scale-95 transition-transform
              ${value === i ? 'bg-white text-black border-white' : 'border-control text-white'}`}
          >{i}</button>
        ))}
      </div>
      {high && options.length > 0 && (
        <div className="mt-3" role="group" aria-label="Welche Übung?">
          <p className="text-xs text-muted">Bei welcher Übung? (optional)</p>
          <div className="flex flex-wrap gap-2 mt-2">
            {options.map(o => (
              <button
                key={o.id} type="button" aria-pressed={exerciseId === o.id} onClick={() => onPickExercise?.(o.id)}
                className={`min-h-[44px] px-4 rounded-full border text-sm ${exerciseId === o.id ? 'bg-white text-black border-white' : 'border-control text-white'}`}
              >{o.name}</button>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}

export function GkPainCard({ log, exercises, limit = 3 }) {
  const [saved, setSaved] = useState(null)
  const current = saved ?? log?.rehabPain ?? null
  const options = (log?.exercises ?? [])
    .map(e => ({ id: e.exerciseId, name: exercises?.[e.exerciseId]?.name ?? e.exerciseId }))
  const save = (value, exerciseId) => recordGkPain(log.id, value, exerciseId).then(() => setSaved({ value, exerciseId })).catch(err => console.error('GK-Schmerz:', err))
  return (
    <GkPainCardView
      value={current?.value ?? null} exerciseId={current?.exerciseId ?? null} limit={limit} options={options}
      onPick={v => save(v, null)}
      onPickExercise={id => save(current.value, id)}
    />
  )
}
