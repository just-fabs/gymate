// K6/O1: echte Dexie-Transaktionen (fake-indexeddb) — NICHT der Durchreich-Fake aus fakeDb.js.
import 'fake-indexeddb/auto'
import { describe, it, expect, beforeEach } from 'vitest'
import { db, getState } from '../../db/database'
import { setCriterion, applyLoadReduction, clearLoadReduction, changePhase, setRehabSide } from '../rehab'
import { answerMorning, applySuggestion, undoSuggestion, loadCheck } from '../rehabCheck'

const T = new Date(2026, 11, 9, 8).getTime()
const reha = (over = {}) => ({
  active: true, protocol: 'biceps_lhb', phase: 2, side: 'right',
  startedAt: new Date(2026, 10, 1).getTime(), phaseStartedAt: new Date(2026, 11, 1).getTime(), frozenTMs: {}, ...over,
})
const sug = n => ({ key: `gk:${n}:7`, exerciseId: 'deadlift', options: ['load', 'phase'] })

async function setup(rehab = reha()) {
  await Promise.all([db.exercises.clear(), db.workoutLogs.clear(), db.appState.clear()])
  await db.appState.put({ key: 'rehab', value: rehab })
}

describe('K6/O1 Schreibpfade rehab/rehabCheck: Transaktion, keine verlorenen Einträge', () => {
  beforeEach(async () => { await db.open() })

  it('answerMorning ∥ applySuggestion(ignore): Antwort UND „bearbeitet“-Eintrag bleiben', async () => {
    await setup()
    await Promise.all([answerMorning('worse', { now: T }), applySuggestion(sug(1), 'ignore', { now: T })])
    const c = await loadCheck()
    expect(c.answers['2026-12-09']).toMatchObject({ answer: 'worse' })
    expect(c.handled['gk:1:7']).toMatchObject({ choice: 'ignore' })
  })

  it('setCriterion ∥ applyLoadReduction: Haken UND Reduktion bleiben', async () => {
    await setup()
    await Promise.all([setCriterion('p2_ecc_curl', true), applyLoadReduction('deadlift', T)])
    const r = await getState('rehab')
    expect(r.criteria).toEqual({ p2_ecc_curl: true })
    expect(r.loadReductions.deadlift.factor).toBe(0.9)
  })

  it('setRehabSide ∥ setCriterion ∥ applyLoadReduction(zwei Übungen): alles bleibt', async () => {
    await setup()
    await Promise.all([
      setRehabSide('left'), setCriterion('p2_no_reaction', true),
      applyLoadReduction('deadlift', T), applyLoadReduction('rdl', T),
    ])
    const r = await getState('rehab')
    expect(r).toMatchObject({ side: 'left', criteria: { p2_no_reaction: true } })
    expect(Object.keys(r.loadReductions).sort()).toEqual(['deadlift', 'rdl'])
  })

  it('zwei parallele „Last −10 %“ derselben Übung: beide wirken (0,81), keine überschreibt die andere', async () => {
    await setup()
    await Promise.all([applyLoadReduction('deadlift', T), applyLoadReduction('deadlift', T + 1)])
    expect((await getState('rehab')).loadReductions.deadlift.factor).toBe(0.81)
  })

  it('clearLoadReduction ∥ setCriterion: Aufheben und Haken bleiben', async () => {
    await setup(reha({ loadReductions: { deadlift: { factor: 0.9, since: 1 } } }))
    await Promise.all([clearLoadReduction('deadlift'), setCriterion('p2_ecc_curl', true)])
    const r = await getState('rehab')
    expect(r.loadReductions).toEqual({})
    expect(r.criteria).toEqual({ p2_ecc_curl: true })
  })

  it('Doppeltipp „eine Phase zurück“ (zwei parallele Aufrufe): genau eine Stufe', async () => {
    await setup()
    const res = await Promise.all([applySuggestion(sug(1), 'phase', { now: T }), applySuggestion(sug(1), 'phase', { now: T })])
    expect(res.filter(Boolean)).toHaveLength(1)
    expect((await getState('rehab')).phase).toBe(1)
  })

  it('changePhase ∥ applySuggestion(ignore): Phasenwechsel und Eintrag bleiben', async () => {
    await setup()
    await Promise.all([changePhase(1, { now: T }), applySuggestion(sug(1), 'ignore', { now: T })])
    expect((await getState('rehab')).phase).toBe(1)
    expect((await loadCheck()).handled['gk:1:7']).toBeTruthy()
  })

  it('doppeltes Rückgängig parallel: einmal wirksam, Phase danach 2 (nicht 3/1)', async () => {
    await setup()
    await applySuggestion(sug(1), 'phase', { now: T })
    const res = await Promise.all([undoSuggestion(sug(1), { now: T + 1000 }), undoSuggestion(sug(1), { now: T + 1000 })])
    expect(res.filter(Boolean)).toHaveLength(1)
    expect((await getState('rehab')).phase).toBe(2)
  })

  it('Fehler in der Transaktion rollt zurück (Phase 1: „Phase zurück“ wirft, nichts „bearbeitet“)', async () => {
    await setup(reha({ phase: 1 }))
    await expect(applySuggestion(sug(1), 'phase', { now: T })).rejects.toThrow()
    expect((await loadCheck()).handled).toEqual({})
  })
})
