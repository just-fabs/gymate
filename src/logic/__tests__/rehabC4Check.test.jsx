process.env.TZ = 'Europe/Berlin'
import fs from 'node:fs'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { db, getState } from '../../db/database'
import { resetFakeDb } from './fakeDb'
import {
  rehabSuggestion, morningPoll, answerMorning, applySuggestion, loadCheck, recordGkPain,
} from '../rehabCheck'
import { clearLoadReduction, rehabLogFields } from '../rehab'
import { bannerView, toastText, reducedWeight, reductionRows } from '../rehabCheckUi'
import { MorningPollView, SuggestionBannerView, CheckToast, GkPainCardView } from '../../components/RehabCheck'
import { PhaseView } from '../../components/RehabPhase'

vi.mock('../../db/database', async importOriginal => (await import('./fakeDb')).mockDatabase(importOriginal))

const at = (y, m, d, h = 10, min = 0) => new Date(y, m - 1, d, h, min).getTime()
const reha = (over = {}) => ({
  active: true, protocol: 'biceps_lhb', phase: 2, side: 'right',
  startedAt: at(2026, 11, 22), phaseStartedAt: at(2026, 12, 1), frozenTMs: { deadlift: 100 }, ...over,
})
const gkLog = (day, over = {}) => ({ id: 1, week: 18, day: 1, completed: true, endedAt: at(2026, 12, day, 19), rehab: { protocol: 'biceps_lhb', phase: 2 }, exercises: [], ...over })
const pain = (day, value, exerciseId = 'deadlift') => gkLog(day, { rehabPain: { value, exerciseId, at: at(2026, 12, day, 20) } })
const MORNING = at(2026, 12, 9, 8)
const base = (over = {}) => ({ rehab: reha(), workoutLogs: [gkLog(8)], rehabLogs: [], check: null, now: MORNING, ...over })

beforeEach(async () => {
  resetFakeDb(db)
  await db.appState.put({ key: 'rehab', value: reha() })
})

describe('C4 Morgenabfrage', () => {
  it('erscheint einmal je Morgen: nach der Antwort nicht mehr, zweite Antwort wird verworfen', async () => {
    expect(morningPoll(base()).due).toBe(true)
    expect(await answerMorning('same', { now: MORNING })).toMatchObject({ answer: 'same' })
    const check = await loadCheck()
    expect(morningPoll(base({ check })).due).toBe(false)
    expect(await answerMorning('better', { now: MORNING + 60_000 })).toBeNull()
    expect((await loadCheck()).answers['2026-12-09'].answer).toBe('same')
  })

  it('nicht nach einem Tag ohne Einheit', () => {
    expect(morningPoll(base({ now: at(2026, 12, 10, 8) }))).toEqual({ due: false, reason: 'no-session' })
  })

  it('Ansicht: Titel, Untertitel, drei Tasten, keine Vorauswahl', () => {
    const html = renderToStaticMarkup(<MorningPollView />)
    expect(html).toContain('Schulter heute Morgen?')
    expect(html).toContain('Im Vergleich zu vor dem Training.')
    for (const l of ['Besser', 'Gleich', 'Schlechter']) expect(html).toContain(`>${l}<`)
    expect(html).not.toMatch(/aria-pressed|bg-white/)
    expect((html.match(/<button/g) ?? []).length).toBe(3)
  })

  it('Antwort „schlechter“ erzeugt das Banner, ändert aber nichts automatisch', async () => {
    const before = await getState('rehab')
    await answerMorning('worse', { now: MORNING })
    const check = await loadCheck()
    const s = rehabSuggestion(base({ check }))
    expect(s).toMatchObject({ source: 'morning', general: true })
    expect(morningPoll(base({ check })).reason).toBe('answered') // nie beides
    expect(await getState('rehab')).toEqual(before)
    expect(check.handled).toEqual({})
  })

  it('Banner geht vor: offenes Banner → keine Abfrage; nach „Ignorieren“ ist die Abfrage wieder dran', async () => {
    const wl = [pain(8, 5)]
    expect(morningPoll(base({ workoutLogs: wl })).reason).toBe('banner')
    const s = rehabSuggestion(base({ workoutLogs: wl }))
    await applySuggestion(s, 'ignore', { now: MORNING })
    expect(morningPoll(base({ workoutLogs: wl, check: await loadCheck() })).due).toBe(true)
  })
})

describe('C4 Banner: Wirkung erst nach Tipp, genau einmal', () => {
  it('Last −10 %: erst nach Tipp; Doppeltipp wirkt einmal', async () => {
    const s = rehabSuggestion(base({ workoutLogs: [pain(8, 5)] }))
    expect((await getState('rehab')).loadReductions).toBeUndefined()
    const [a, b] = await Promise.all([applySuggestion(s, 'load', { now: MORNING }), applySuggestion(s, 'load', { now: MORNING + 5 })])
    expect([a, b].filter(Boolean)).toHaveLength(1)
    const rehab = await getState('rehab')
    expect(rehab.loadReductions.deadlift).toMatchObject({ factor: 0.9, since: MORNING })
    // dritter Tipp später: Vorschlag ist bearbeitet → nichts mehr
    expect(await applySuggestion(s, 'load', { now: MORNING + 9000 })).toBeNull()
    expect((await getState('rehab')).loadReductions.deadlift.since).toBe(MORNING)
  })

  it('Eine Phase zurück: Doppeltipp geht nur eine Stufe (3 → 2, nicht 1)', async () => {
    await db.appState.put({ key: 'rehab', value: reha({ phase: 3 }) })
    const s = rehabSuggestion(base({ rehab: reha({ phase: 3 }), workoutLogs: [pain(8, 5)] }))
    expect(s.options).toEqual(['load', 'phase'])
    await Promise.all([applySuggestion(s, 'phase', { now: MORNING }), applySuggestion(s, 'phase', { now: MORNING })])
    expect((await getState('rehab')).phase).toBe(2)
    await applySuggestion(s, 'phase', { now: MORNING + 10_000 })
    expect((await getState('rehab')).phase).toBe(2)
  })

  it('Ignorieren legt den Vorschlag still: keine Änderung, Banner weg, neuer Auslöser meldet sich wieder', async () => {
    const before = await getState('rehab')
    const wl = [pain(8, 5)]
    const s = rehabSuggestion(base({ workoutLogs: wl }))
    await applySuggestion(s, 'ignore', { now: MORNING })
    expect(await getState('rehab')).toEqual(before)
    const check = await loadCheck()
    expect(rehabSuggestion(base({ workoutLogs: wl, check }))).toBeNull()
    const newer = gkLog(9, { id: 2, rehabPain: { value: 6, exerciseId: 'squat', at: at(2026, 12, 9, 20) } })
    expect(rehabSuggestion(base({ workoutLogs: [...wl, newer], check, now: at(2026, 12, 10, 8) }))).toMatchObject({ exerciseId: 'squat' })
  })

  it('Aufheben (clearLoadReduction) nimmt die Reduktion wieder weg', async () => {
    const s = rehabSuggestion(base({ workoutLogs: [pain(8, 5)] }))
    await applySuggestion(s, 'load', { now: MORNING })
    await clearLoadReduction('deadlift')
    expect((await getState('rehab')).loadReductions).toEqual({})
  })
})

describe('C4 Texte (Spec 06)', () => {
  const s1 = rehabSuggestion(base({ rehab: reha({ phase: 1 }), workoutLogs: [pain(8, 5)] }))
  const s2 = rehabSuggestion(base({ workoutLogs: [pain(8, 5)] }))
  it('Phase 1: nur „Übernehmen“ + „Ignorieren“, Text mit Übung, Grenze und Gewicht', () => {
    const v = bannerView(s1, { name: 'Kreuzheben', weight: 97.5, newWeight: 87.5, fmt: w => `${String(w).replace('.', ',')} kg` })
    expect(v.title).toBe('Eine Stufe zurück?')
    expect(v.text).toBe('Schmerz 5 von 10 bei Kreuzheben, erlaubt sind 3. Vorschlag: Kreuzheben ab der nächsten Einheit mit −10 % (87,5 kg statt 97,5 kg).')
    expect(v.primary).toEqual({ choice: 'load', label: 'Übernehmen' })
    expect(v.secondary).toBeNull()
    const html = renderToStaticMarkup(<SuggestionBannerView view={v} />)
    expect(html).toContain('Ignorieren')
    expect(html).not.toContain('Stattdessen')
  })
  it('ab Phase 2: zweiter Textknopf „Stattdessen: eine Phase zurück“', () => {
    const v = bannerView(s2, { name: 'Kreuzheben' })
    expect(v.secondary).toEqual({ choice: 'phase', label: 'Stattdessen: eine Phase zurück' })
    expect(renderToStaticMarkup(<SuggestionBannerView view={v} />)).toContain('Stattdessen: eine Phase zurück')
  })
  it('„schlechter am Morgen“: allgemeiner Text, kein Gewichts-Eingriff', async () => {
    await answerMorning('worse', { now: MORNING })
    const s = rehabSuggestion(base({ rehab: reha({ phase: 1 }), check: await loadCheck() }))
    const v = bannerView(s)
    expect(v.text).toBe('Die Schulter ist heute Morgen schlechter. Vorschlag: bei den Reha-Übungen heute eine Stufe leichter bleiben.')
    expect(v.primary.choice).toBe('ack')
    expect(v.secondary).toBeNull()
  })
  it('Toast nennt die Änderung', () => {
    expect(toastText(s2, 'load', { name: 'Kreuzheben' })).toBe('Kreuzheben ab der nächsten Einheit −10 %')
    expect(toastText(s2, 'phase')).toBe('Jetzt Phase 1 · Beruhigen')
    expect(toastText(s2, 'ignore')).toMatch(/ignoriert/)
    expect(renderToStaticMarkup(<CheckToast text="Jetzt Phase 1 · Beruhigen" />)).toContain('role="status"')
    expect(renderToStaticMarkup(<CheckToast text={null} />)).toBe('')
  })
  it('reducedWeight rundet auf die Rundung der Übung', () => {
    expect(reducedWeight(97.5, 0.9, 2.5)).toBe(87.5)
    expect(reducedWeight(0, 0.9)).toBeNull()
  })
})

describe('C4 Rückstufung sichtbar (Lead-Entscheidung 1)', () => {
  it('Log-Feld rehabReducedBy bei aktiver Reduktion, sonst keins', () => {
    const ex = { id: 'deadlift', trainingMax: 100, intensity: 0.875, rounding: 2.5 }
    expect(rehabLogFields('gk', reha({ loadReductions: { deadlift: { factor: 0.9, since: 1 } } }), ex).rehabReducedBy).toBe(0.9)
    expect(rehabLogFields('gk', reha(), ex).rehabReducedBy).toBeUndefined()
  })
  it('Phasen-Screen zeigt die Zeile mit „Aufheben“ nur bei aktiver Reduktion', () => {
    const rows = reductionRows(reha({ loadReductions: { deadlift: { factor: 0.9, since: 1 } } }), { deadlift: 'Deadlift' })
    expect(rows).toEqual([{ id: 'deadlift', name: 'Deadlift', pct: 10, since: 1 }])
    const withRow = renderToStaticMarkup(<PhaseView rehab={reha()} reductions={rows} />)
    expect(withRow).toContain('Deadlift · Last −10')
    expect(withRow).toContain('Aufheben')
    expect(renderToStaticMarkup(<PhaseView rehab={reha()} reductions={[]} />)).not.toContain('Aufheben')
  })
})

describe('C4 Schmerz nach GK-Einheit', () => {
  it('Raster 0–10 ohne Vorauswahl; über der Grenze Übungs-Chips', () => {
    const html = renderToStaticMarkup(<GkPainCardView value={null} options={[{ id: 'squat', name: 'Squat' }]} />)
    expect((html.match(/<button/g) ?? []).length).toBe(11)
    expect(html).not.toContain('Bei welcher Übung?')
    const high = renderToStaticMarkup(<GkPainCardView value={5} options={[{ id: 'squat', name: 'Squat' }]} />)
    expect(high).toContain('Bei welcher Übung?')
  })
  it('recordGkPain → Banner mit Übungsbezug', async () => {
    await db.workoutLogs.put(gkLog(8))
    await recordGkPain(1, 5, 'squat', at(2026, 12, 8, 20))
    const wl = await db.workoutLogs.toArray()
    expect(rehabSuggestion(base({ workoutLogs: wl }))).toMatchObject({ exerciseId: 'squat', pain: 5 })
  })
})

// ─── Verdrahtung (Quelltext-Wächter; Gegenversuch: Aufruf entfernen → Test rot) ───────────────
const src = f => fs.readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8')
describe('C4 Verdrahtung', () => {
  const dash = src('screens/Dashboard.jsx')
  const comp = src('components/RehabCheck.jsx')
  it('Dashboard: Banner, Abfrage, Toast; Schmerzregel nur ohne beides', () => {
    expect(dash).toMatch(/useRehabCheck\(\{/)
    expect(dash).toMatch(/rehabCheck\.showBanner && \(\s*<SuggestionBannerView view=\{rehabCheck\.view\} onChoose=\{rehabCheck\.choose\}/)
    expect(dash).toMatch(/rehabCheck\.showPoll && <MorningPollView onAnswer=\{rehabCheck\.answer\}/)
    expect(dash).toMatch(/rehabOn && !rehabCheck\.showBanner && !rehabCheck\.showPoll &&/)
    expect(dash).toMatch(/<CheckToast text=\{rehabCheck\.toast\}/)
  })
  it('Banner vor Abfrage (nie beides): showPoll nur ohne Vorschlag', () => {
    expect(comp).toMatch(/showPoll: !suggestion && poll\.due/)
  })
  it('Tipp schreibt über applySuggestion / answerMorning, Doppeltipp-Sperre', () => {
    expect(comp).toMatch(/await applySuggestion\(suggestion, choice\)/)
    expect(comp).toMatch(/await answerMorning\(value\)/)
    expect(comp).toMatch(/if \(!suggestion \|\| busy\.current\) return/)
    expect(comp).toMatch(/if \(done\) show\(toastText\(/)
  })
  it('Summary speichert GK-Schmerz; Phasen-Screen hebt Reduktion auf; Training zeigt sie an', () => {
    expect(src('components/WorkoutSummary.jsx')).toMatch(/log\.rehab && <GkPainCard log=\{log\}/)
    expect(src('components/RehabPhase.jsx')).toMatch(/onClearReduction=\{run\(id => clearLoadReduction\(id\)\)\}/)
    expect(src('components/ExerciseView.jsx')).toMatch(/exerciseLog\.rehabReducedBy != null/)
  })
})
