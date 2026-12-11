process.env.TZ = 'Europe/Berlin'
// Fix C (PR #10): C2-M1 „Last −10 %“ nur bei echter Gewichtsänderung · C2-S1 äußere Transaktion (Zwei-Tab-Doppeltipp)
import 'fake-indexeddb/auto'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { EXERCISES_SEED } from '../../db/database'
import { planEntry } from '../autoregulation'
import { snapshotFrozenTMs, applyLoadReduction } from '../rehab'
import { rehabSuggestion, loadEffect, applySuggestion, undoSuggestion, loadCheck } from '../rehabCheck'
import { bannerView, bannerInfo, toastText } from '../rehabCheckUi'
import { formatWeight } from '../equipment'
import fixture from './fixtures/rehabBackup.json'

const DAY = 86400000
const at = (y, m, d, h = 10, min = 0) => new Date(y, m - 1, d, h, min).getTime()
const withTMs = () => EXERCISES_SEED.map(e => ({ ...e, trainingMax: fixture.trainingMax[e.id] ?? e.trainingMax }))
const FROZEN = snapshotFrozenTMs(withTMs())
const ex = id => withTMs().find(e => e.id === id)
const NOW = at(2026, 12, 9, 8)
const reha = (over = {}) => ({
  active: true, protocol: 'biceps_lhb', phase: 2, side: 'right',
  startedAt: at(2026, 11, 1), phaseStartedAt: at(2026, 12, 1), frozenTMs: FROZEN, ...over,
})
const weightOf = (exercise, r) => planEntry(exercise, 'gk', [], 1, r, NOW).weight
const painLog = (exerciseId, value = 5) => ({
  id: 1, completed: true, endedAt: at(2026, 12, 8, 19), rehab: { protocol: 'biceps_lhb' }, exercises: [],
  rehabPain: { value, exerciseId, at: at(2026, 12, 8, 20) },
})
const suggest = (rehab, exerciseId) => rehabSuggestion({
  rehab, workoutLogs: [painLog(exerciseId)], rehabLogs: [], check: null, now: NOW,
  effectOf: id => loadEffect({ exercise: ex(id), rehab, weightOf, now: NOW }),
})

describe('C2-M1 „Last −10 %“ nur, wenn sich das geplante Gewicht nach der Rundung ändert', () => {
  it.each([
    ['Seitheben 15 kg (Rundung 5)', 'seitheben', reha({ phase: 2 })],
    ['Incline DB 20 kg (Rundung 5)', 'incline_db_press', reha({ phase: 2 })],
    ['Klimmzüge Phase 3 Woche 1 (Körpergewicht, Faktor 0)', 'pull_ups', reha({ phase: 3, phaseStartedAt: at(2026, 12, 8) })],
  ])('%s: kein „load“, allgemeiner Vorschlag', (_n, id, r) => {
    const before = weightOf(ex(id), r)
    const s = suggest(r, id)
    expect(s.options).not.toContain('load')
    expect(s.general).toBe(true)
    expect(s.effect).toBeNull()
    const v = bannerView(s, bannerInfo(s, ex(id)))
    expect(v.primary).toEqual({ choice: 'ack', label: 'Verstanden' })
    expect(v.ignore).toBeNull()
    expect(v.text).toContain('eine Stufe leichter bleiben')
    expect(v.text).not.toContain('−10 %')
    expect(before).toBeGreaterThanOrEqual(0)
  })

  it('Seitheben 15 → 15, Incline 20 → 20 und Klimmzüge 0 → 0 sind die Ausgangslage (Plan ändert sich nicht)', () => {
    const r2 = reha({ phase: 2 })
    const lowered = id => weightOf(ex(id), { ...r2, loadReductions: { [id]: { factor: 0.9, since: NOW } } })
    expect(weightOf(ex('seitheben'), r2)).toBe(15)
    expect(lowered('seitheben')).toBe(15)
    expect(weightOf(ex('incline_db_press'), r2)).toBe(20)
    expect(lowered('incline_db_press')).toBe(20)
    const r3 = reha({ phase: 3, phaseStartedAt: at(2026, 12, 8) })
    expect(weightOf(ex('pull_ups'), r3)).toBe(0)
    expect(weightOf(ex('pull_ups'), { ...r3, loadReductions: { pull_ups: { factor: 0.9, since: NOW } } })).toBe(0)
  })

  it('Phase 3: Banner ohne „load“ bietet „eine Phase zurück“ an', () => {
    const s = suggest(reha({ phase: 3, phaseStartedAt: at(2026, 12, 8) }), 'pull_ups')
    expect(s.options).toEqual(['phase'])
    expect(bannerView(s, {}).secondary.choice).toBe('phase')
  })

  it('Squat: „load“ wird angeboten, Banner und Toast nennen genau das Plangewicht nach der Reduktion', async () => {
    const r = reha({ phase: 2 })
    const s = suggest(r, 'squat')
    expect(s.options).toContain('load')
    const info = bannerInfo(s, ex('squat'))
    const view = bannerView(s, info)
    const before = weightOf(ex('squat'), r)
    // der Plan danach, wirklich über die Reduktion gerechnet
    const after = weightOf(ex('squat'), { ...r, loadReductions: { squat: { factor: 0.9, since: NOW } } })
    expect(after).toBeLessThan(before)
    expect(info).toMatchObject({ weight: before, newWeight: after })
    expect(view.text).toContain(`(${formatWeight(ex('squat'), after)} statt ${formatWeight(ex('squat'), before)})`)
    expect(toastText(s, 'load', info)).toContain(`(${formatWeight(ex('squat'), after)} statt ${formatWeight(ex('squat'), before)})`)
  })

  it('zweite Stufe (0,9 → 0,81): angeboten wird sie nur bei echter Änderung, die Zahl kommt aus dem Plan', () => {
    const r = reha({ phase: 2, loadReductions: { squat: { factor: 0.9, since: NOW - DAY } } })
    const s = suggest(r, 'squat')
    const after = weightOf(ex('squat'), { ...r, loadReductions: { squat: { factor: 0.81, since: NOW } } })
    expect(s.effect).toEqual({ weight: weightOf(ex('squat'), r), newWeight: after, changes: after < weightOf(ex('squat'), r) })
  })

  it('loadEffect: ohne Übung oder ohne Planrechnung → null (kein „load“)', () => {
    expect(loadEffect({ exercise: null, rehab: reha(), weightOf })).toBeNull()
    expect(loadEffect({ exercise: ex('squat'), rehab: reha() })).toBeNull()
  })
})

// ─── C2-S1: äußere Transaktion, zwei Tabs = zwei Modulinstanzen (inflight gilt je Modul) ───────────────
describe('C2-S1 Zwei-Tab-Doppeltipp: äußere Transaktion von applySuggestion / changePhase', () => {
  async function twoTabs() {
    vi.resetModules()
    const open = async () => ({ db: (await import('../../db/database')), check: await import('../rehabCheck'), rehab: await import('../rehab') })
    const a = await open()
    vi.resetModules()
    const b = await open()
    expect(b.check).not.toBe(a.check) // wirklich zwei Instanzen (eigene `inflight`-Sperre)
    return { a, b }
  }

  beforeEach(async () => {
    const { db } = await import('../../db/database')
    await db.open()
    await Promise.all([db.exercises.clear(), db.workoutLogs.clear(), db.appState.clear()])
  })

  it('„Last −10 %“ aus beiden Tabs: 0,9 (nicht 0,81 oder 0,729), einmal bearbeitet, Rückgängig stellt alles her', async () => {
    const { a, b } = await twoTabs()
    await a.db.db.appState.put({ key: 'rehab', value: reha() })
    const sug = { key: 'gk:1:7', exerciseId: 'deadlift', options: ['load', 'phase'] }
    const results = await Promise.all([a.check.applySuggestion(sug, 'load', { now: NOW }), b.check.applySuggestion(sug, 'load', { now: NOW })])
    expect(results.filter(Boolean)).toHaveLength(1)
    expect(((await a.db.getState('rehabTherapies')).biceps_lhb).loadReductions.deadlift.factor).toBe(0.9)
    const undone = await Promise.all([a.check.undoSuggestion(sug.key, { now: NOW + 1000 }), b.check.undoSuggestion(sug.key, { now: NOW + 1000 })])
    expect(undone.filter(Boolean)).toHaveLength(1)
    expect(((await a.db.getState('rehabTherapies')).biceps_lhb).loadReductions ?? {}).toEqual({})
    expect((await a.check.loadCheck()).handled).toEqual({})
  })

  it('„eine Phase zurück“ aus beiden Tabs: Phase 2 (einmal), Rückgängig → Phase 3 mit altem Phasenstart', async () => {
    const { a, b } = await twoTabs()
    const start = at(2026, 12, 1)
    await a.db.db.appState.put({ key: 'rehab', value: reha({ phase: 3, phaseStartedAt: start }) })
    const sug = { key: 'gk:2:7', exerciseId: 'deadlift', options: ['load', 'phase'] }
    await Promise.all([a.check.applySuggestion(sug, 'phase', { now: NOW }), b.check.applySuggestion(sug, 'phase', { now: NOW })])
    expect((await a.db.getState('rehabTherapies')).biceps_lhb).toMatchObject({ phase: 2, phaseStartedAt: NOW })
    await a.check.undoSuggestion(sug.key, { now: NOW + 1000 })
    expect((await a.db.getState('rehabTherapies')).biceps_lhb).toMatchObject({ phase: 3, phaseStartedAt: start })
  })

  it('changePhase ∥ changePhase aus zwei Tabs (3 → 2): gleiche Phase = No-Op, Rückgängig-Stand bleibt der erste', async () => {
    const { a, b } = await twoTabs()
    const start = at(2026, 12, 1)
    await a.db.db.appState.put({ key: 'rehab', value: reha({ phase: 3, phaseStartedAt: start }) })
    await Promise.all([a.rehab.changePhase(2, { now: NOW }), b.rehab.changePhase(2, { now: NOW + 5 })])
    const r = (await a.db.getState('rehabTherapies')).biceps_lhb
    expect(r.phase).toBe(2)
    expect(r.lastChange).toMatchObject({ from: 3, to: 2, prev: { phaseStartedAt: start } })
  })

  // Deterministische Verschränkung: Tab B startet genau dann, wenn Tab A den Stand gelesen hat (vor A's Schreiben).
  // Mit äußerer Transaktion wartet B, bis A fertig ist → beide Änderungen bleiben. Ohne sie überschreibt A's Schreiben B's.
  it('changePhase (Tab A) liest, dann „Last −10 %“ in Tab B: beide Änderungen bleiben (Phase 1 UND Reduktion)', async () => {
    const { a, b } = await twoTabs()
    await a.db.db.appState.put({ key: 'rehab', value: reha({ phase: 2 }) })
    let bRun = null
    a.db.db.appState.hook('reading', row => {
      if ((row?.key === 'rehab' || row?.key === 'rehabTherapies') && !bRun) bRun = b.rehab.applyLoadReduction('deadlift', NOW).catch(e => e)
      return row
    })
    await a.rehab.changePhase(1, { now: NOW })
    await bRun
    const r = (await a.db.getState('rehabTherapies')).biceps_lhb
    expect(r.phase).toBe(1)
    expect(r.loadReductions?.deadlift?.factor).toBe(0.9)
  })

  it('applySuggestion (Tab A) liest, dann „Last −10 %“ derselben Übung in Tab B: beide wirken (0,81)', async () => {
    const { a, b } = await twoTabs()
    await a.db.db.appState.put({ key: 'rehab', value: reha({ phase: 2 }) })
    const sug = { key: 'gk:3:7', exerciseId: 'deadlift', options: ['load', 'phase'] }
    let bRun = null
    a.db.db.appState.hook('reading', row => {
      if ((row?.key === 'rehab' || row?.key === 'rehabTherapies') && !bRun) bRun = b.rehab.applyLoadReduction('deadlift', NOW + 1).catch(e => e)
      return row
    })
    await a.check.applySuggestion(sug, 'load', { now: NOW })
    await bRun
    expect(((await a.db.getState('rehabTherapies')).biceps_lhb).loadReductions.deadlift.factor).toBe(0.81)
  })
})
