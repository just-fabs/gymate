process.env.TZ = 'Europe/Berlin'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { db, EXERCISES_SEED, getState, calcWeight } from '../../db/database'
import {
  planExerciseLogs, buildExerciseLogs, createActiveLogWithSelections, completeWorkout, checkDeloadSuggestions,
} from '../autoregulation'
import {
  rehabRule, effectiveRule, inSlot, isTmFrozen, rehabSetupNote, snapshotFrozenTMs, blockedIds, pctForWeek,
  applyLoadReduction, nextReductionFactor, canReduceLoad, changePhase, MIN_REDUCTION_FACTOR, disableRehab,
} from '../rehab'
import {
  rehabSuggestion, applySuggestion, undoSuggestion, loadCheck, painTriggers, UNDO_WINDOW_MS,
} from '../rehabCheck'
import { collectSnapshot, restoreLocalBackup, resetProgress } from '../backup'
import { REHAB_PROTOCOLS } from '../../data/rehabProtocols'
import { resetFakeDb } from './fakeDb'
import fixture from './fixtures/rehabBackup.json'

vi.mock('../../db/database', async importOriginal => (await import('./fakeDb')).mockDatabase(importOriginal))

const DAY = 86400000
const at = (y, m, d, h = 10, min = 0) => new Date(y, m - 1, d, h, min).getTime()
const withTMs = (over = {}) => EXERCISES_SEED.map(e => ({ ...e, trainingMax: fixture.trainingMax[e.id] ?? e.trainingMax, ...(over[e.id] ?? {}) }))
const FROZEN = snapshotFrozenTMs(withTMs())
const reha = (over = {}) => ({
  active: true, protocol: 'biceps_lhb', phase: 3, side: 'right',
  startedAt: at(2026, 11, 1), phaseStartedAt: at(2026, 12, 6), frozenTMs: FROZEN, ...over,
})
const ex = id => withTMs().find(e => e.id === id)
const plan = (id, rehab, now, over = {}) => planExerciseLogs([{ ...ex(id), ...over }], 'gk', [], 1, rehab, now)[0]
const tm = async id => (await db.exercises.get(id)).trainingMax

async function seed(rehab, tms = {}) {
  resetFakeDb(db)
  await db.exercises.bulkPut(withTMs(tms))
  await db.appState.bulkPut([
    { key: 'program', value: 'gk' }, { key: 'frequency', value: 2 },
    { key: 'currentWeek', value: 18 }, { key: 'currentDay', value: 1 },
    ...(rehab ? [{ key: 'rehab', value: rehab }] : []),
  ])
}
async function session(day, rirBonus = 3) {
  const log = await createActiveLogWithSelections(18, day, {}, 'gk')
  const exercises = log.exercises.map(e => ({ ...e, setsCompleted: e.setGoal, rirOnLastSet: e.lastSetRIRTarget + rirBonus }))
  await db.workoutLogs.update(log.id, { exercises })
  await completeWorkout(log.id, 2)
  return db.workoutLogs.get(log.id)
}

// ─── C-M1 + K9 ─────────────────────────────────────────────────────────────
describe('C-M1 Phase 3: Klimmzüge und Dips nur mit Körpergewicht, TM eingefroren (§4.3)', () => {
  const p3 = (week, over = {}) => ({ now: at(2026, 12, 6) + (week - 1) * 7 * DAY + DAY, r: reha(over) })

  it('Klimmzüge Woche 1 und 2: Gewicht = Körpergewicht (0), Lastfaktor 0, TM eingefroren', () => {
    for (const week of [1, 2]) {
      const { r, now } = p3(week)
      expect(rehabRule(r, 'pull_ups', now)).toMatchObject({ factor: 0, pct: 0 })
      const e = plan('pull_ups', r, now)
      expect(e.weight, `Woche ${week}`).toBe(0)
      expect(e.tmFrozen, `Woche ${week}`).toBe(true)
      expect(isTmFrozen(r, 'pull_ups', now)).toBe(true)
    }
  })

  it('Klimmzüge ab Phasenwoche 3 frei: Zusatzgewicht vom TM, TM wieder freigegeben', () => {
    const { r, now } = p3(3)
    expect(pctForWeek(REHAB_PROTOCOLS.biceps_lhb.loadRules[3].pull_ups, 3)).toBe(1)
    const e = plan('pull_ups', r, now)
    expect(e.weight).toBe(1.25)
    expect(e.tmFrozen).toBeUndefined()
    expect(isTmFrozen(r, 'pull_ups', now)).toBe(false)
    expect(plan('pull_ups', r, p3(2).now).weight).toBe(0) // Gegenprobe: Woche 2 noch Körpergewicht
  })

  it('Dips: nicht vor Reha-Woche 8 im Plan; danach NUR Körpergewicht (TM 10 → Gewicht 0), nie automatisch frei', () => {
    const early = { r: reha({ startedAt: at(2026, 12, 6) - 6 * 7 * DAY }), now: at(2026, 12, 7) }
    expect(blockedIds(early.r, early.now).has('dips')).toBe(true)
    const r = reha({ startedAt: at(2026, 12, 6) - 60 * DAY })
    for (const wk of [1, 3, 20]) {
      const now = at(2026, 12, 6) + (wk - 1) * 7 * DAY + DAY
      expect(blockedIds(r, now).has('dips')).toBe(false)
      const e = plan('dips', r, now, { trainingMax: 10 })
      expect(e.weight, `Woche ${wk}`).toBe(0)
      expect(e.tmFrozen, `Woche ${wk}`).toBe(true)
    }
  })

  it('Dips: Pflicht-Notiz „verkürzter Bewegungsweg“ in Phase 3, nicht in Phase 2', () => {
    expect(rehabSetupNote(reha(), 'dips')).toMatchObject({ title: expect.stringMatching(/verkürzter Bewegungsweg/i) })
    expect(rehabSetupNote(reha({ phase: 2 }), 'dips')).toBeNull()
    const e = plan('dips', reha({ startedAt: at(2026, 12, 6) - 60 * DAY }), at(2026, 12, 7), { trainingMax: 10 })
    expect(e.rehabNote?.title).toMatch(/Bewegungsweg/)
  })

  it('Einheit mit RIR +3 (Phase 3, Woche 1): TM von Klimmzügen und Dips bleibt EXAKT gleich', async () => {
    await seed(reha({ phaseStartedAt: Date.now(), startedAt: Date.now() - 60 * DAY }), { dips: { trainingMax: 10 } })
    await session(1)
    expect(await tm('pull_ups')).toBe(1.25)
    await session(2)
    expect(await tm('dips')).toBe(10)
  })

  it('Klimmzüge ab Woche 3: TM wächst wieder (Freigabe)', async () => {
    await seed(reha({ phaseStartedAt: Date.now() - 15 * DAY, startedAt: Date.now() - 60 * DAY }))
    await session(1)
    expect(await tm('pull_ups')).toBeGreaterThan(1.25)
  })

  it('Reha aus: eingefrorener TM bleibt unverändert zurückgeschrieben', async () => {
    await seed(reha({ phaseStartedAt: Date.now(), startedAt: Date.now() - 60 * DAY, frozenTMs: { ...FROZEN, dips: 10 } }), { dips: { trainingMax: 10 } })
    await session(2)
    await disableRehab()
    expect(await tm('dips')).toBe(10)
  })
})

describe('K9 pctOfFrozenTM: 0 ist eine Regel', () => {
  it('Regel mit 0 % liefert Faktor 0 und Basis-TM, nicht „keine Regel“', () => {
    const rules = REHAB_PROTOCOLS.biceps_lhb.loadRules[2]
    rules.__null_test = { pctOfFrozenTM: 0, minRIR: 2 }
    try {
      const r = reha({ phase: 2, frozenTMs: { __null_test: 7 } })
      expect(rehabRule(r, '__null_test', at(2026, 12, 7))).toMatchObject({ pct: 0, factor: 0, frozenBaseTM: 7 })
    } finally { delete rules.__null_test }
  })
})

// ─── C-M2, K3 ──────────────────────────────────────────────────────────────
describe('C-M2 zweite „Last −10 %“ derselben Übung wirkt (multipliziert, Untergrenze 0,7)', () => {
  const dl = { ...ex('deadlift'), trainingMax: 100, intensity: 1, rounding: 2.5 }
  const weightOf = rehab => buildExerciseLogs([dl], 'gk', {}, 1, rehab, at(2026, 12, 7))[0].weight
  beforeEach(() => seed(reha({ phase: 2 })))

  it('Faktoren: 0,9 → 0,81 → 0,729; vierte Stufe (0,656 < 0,7) wird abgelehnt, Zustand bleibt', async () => {
    expect(MIN_REDUCTION_FACTOR).toBe(0.7)
    const f = async () => (await getState('rehab')).loadReductions.deadlift.factor
    await applyLoadReduction('deadlift', 1000)
    expect(await f()).toBe(0.9)
    await applyLoadReduction('deadlift', 2000)
    expect(await f()).toBe(0.81)
    await applyLoadReduction('deadlift', 3000)
    expect(await f()).toBe(0.729)
    await expect(applyLoadReduction('deadlift', 4000)).rejects.toThrow(/Untergrenze/)
    expect(await f()).toBe(0.729)
    expect((await getState('rehab')).loadReductions.deadlift.since).toBe(3000)
  })

  it('Gewicht sinkt mit jeder Stufe wirklich: TM 100 → 100 / 90 / 80 / 72,5 kg', async () => {
    const w = [weightOf(await getState('rehab'))]
    for (let i = 1; i <= 3; i++) { await applyLoadReduction('deadlift', i); w.push(weightOf(await getState('rehab'))) }
    expect(w).toEqual([100, 90, 80, 72.5])
  })

  it('Banner bietet „Last −10 %“ nur, solange sie wirkt; an der Untergrenze nur Phase zurück / Hinweis', () => {
    const logs = [{ id: 1, completed: true, endedAt: at(2026, 12, 8, 19), rehab: { phase: 2 }, exercises: [], rehabPain: { value: 5, exerciseId: 'deadlift', at: at(2026, 12, 8, 20) } }]
    const ctx = factor => ({ rehab: reha({ phase: 2, loadReductions: factor ? { deadlift: { factor, since: 1 } } : {} }), workoutLogs: logs, rehabLogs: [], check: null, now: at(2026, 12, 9, 8) })
    expect(rehabSuggestion(ctx(0.81)).options).toEqual(['load', 'phase'])
    const low = rehabSuggestion(ctx(0.729))
    expect(low.options).toEqual(['phase'])
    expect(low.general).toBe(true)
    expect(canReduceLoad(ctx(0.729).rehab, 'deadlift')).toBe(false)
    const p1 = rehabSuggestion({ ...ctx(0.729), rehab: reha({ phase: 1, loadReductions: { deadlift: { factor: 0.729, since: 1 } } }) })
    expect(p1.options).toEqual([]) // Phase 1: nichts Wirkendes anzubieten → Hinweis, „Verstanden“
  })

  it('Ende-zu-Ende: zwei Vorschläge nacheinander → Faktor 0,81, Plangewicht 80 statt 90', async () => {
    const mk = (n, day) => ({ key: `gk:${n}:1`, exerciseId: 'deadlift', options: ['load', 'phase'] })
    await applySuggestion(mk(1), 'load', { now: 1000 })
    await applySuggestion(mk(2), 'load', { now: 2000 })
    const rehab = await getState('rehab')
    expect(rehab.loadReductions.deadlift.factor).toBe(0.81)
    expect(weightOf(rehab)).toBe(80)
    expect(nextReductionFactor(rehab, 'deadlift')).toBe(0.729)
  })

  it('Phasenwechsel setzt die Reduktion (und damit die Untergrenze) zurück', async () => {
    await applyLoadReduction('deadlift', 1); await applyLoadReduction('deadlift', 2)
    await changePhase(1, { now: 3 })
    expect(canReduceLoad(await getState('rehab'), 'deadlift')).toBe(true)
  })
})

describe('K3 Slot-Faktor × eigene Rückstufung (multiplizieren statt ersetzen)', () => {
  const rf = { ...ex('reverse_flys'), trainingMax: 30, intensity: 1, rounding: 1 }
  const slot = ex('face_pulls')
  const now = at(2026, 12, 7)
  it('reverse_flys im face_pulls-Slot mit −10 %: 0,7 × 0,9 = 0,63 (ohne Rückstufung 0,7)', () => {
    const plain = reha({ phase: 1 })
    const red = reha({ phase: 1, loadReductions: { reverse_flys: { factor: 0.9, since: 1 } } })
    expect(effectiveRule(plain, inSlot(rf, slot), now).factor).toBe(0.7)
    const rule = effectiveRule(red, inSlot(rf, slot), now)
    expect(rule.factor).toBe(0.63)
    expect(rule.reducedBy).toBe(0.9)
    const e = buildExerciseLogs([inSlot(rf, slot)], 'gk', {}, 1, red, now)[0]
    const plainW = buildExerciseLogs([inSlot(rf, slot)], 'gk', {}, 1, plain, now)[0].weight
    expect(e).toMatchObject({ rehabFactor: 0.63, rehabReducedBy: 0.9, tmFrozen: true })
    expect(e.weight).toBeLessThan(plainW) // Kurzhantel-Raster 5 kg: 0,63 liegt unter 0,7
  })
  it('zweite Stufe 0,81: 0,7 × 0,81 = 0,567', () => {
    const red = reha({ phase: 1, loadReductions: { reverse_flys: { factor: 0.81, since: 1 } } })
    expect(effectiveRule(red, inSlot(rf, slot), now).factor).toBe(0.567)
  })
})

// ─── Rückgängig ────────────────────────────────────────────────────────────
describe('Rückgängig für Banner-Aktionen (ux Soll 5): 8 s, idempotent', () => {
  const T = at(2026, 12, 9, 8)
  const sug = (n = 1) => ({ key: `gk:${n}:7`, exerciseId: 'deadlift', options: ['load', 'phase'] })
  beforeEach(() => seed(reha({ phase: 2, phaseStartedAt: at(2026, 12, 1), criteria: { p2_ecc_curl: true } })))

  it('„Last −10 %“ zurück: Reduktion weg, Vorschlag wieder offen', async () => {
    await applySuggestion(sug(), 'load', { now: T })
    expect((await getState('rehab')).loadReductions.deadlift.factor).toBe(0.9)
    expect(await undoSuggestion(sug(), { now: T + 5000 })).toEqual({ choice: 'load' })
    expect((await getState('rehab')).loadReductions).toEqual({})
    expect((await loadCheck()).handled).toEqual({})
  })
  it('zweite Stufe zurück → die erste (0,9) bleibt', async () => {
    await applySuggestion(sug(1), 'load', { now: T })
    await applySuggestion(sug(2), 'load', { now: T + 60_000 })
    expect((await getState('rehab')).loadReductions.deadlift.factor).toBe(0.81)
    await undoSuggestion('gk:2:7', { now: T + 62_000 })
    expect((await getState('rehab')).loadReductions.deadlift).toMatchObject({ factor: 0.9, since: T })
    expect((await loadCheck()).handled['gk:1:7']).toBeTruthy()
  })
  it('„eine Phase zurück“ zurück: Phase, Phasenstart, Haken wie vorher', async () => {
    await applySuggestion(sug(), 'phase', { now: T })
    expect((await getState('rehab')).phase).toBe(1)
    expect(await undoSuggestion(sug(), { now: T + 7999 })).toEqual({ choice: 'phase' })
    const r = await getState('rehab')
    expect(r).toMatchObject({ phase: 2, phaseStartedAt: at(2026, 12, 1), criteria: { p2_ecc_curl: true } })
    expect(r.lastChange).toBeUndefined()
  })
  it('idempotent: zweites Rückgängig und doppelt getipptes Übernehmen ändern nichts mehr', async () => {
    expect(await applySuggestion(sug(), 'phase', { now: T })).not.toBeNull()
    expect(await applySuggestion(sug(), 'phase', { now: T + 10 })).toBeNull() // Doppeltipp: schon bearbeitet
    expect((await getState('rehab')).phase).toBe(1)
    expect(await undoSuggestion(sug(), { now: T + 1000 })).not.toBeNull()
    expect(await undoSuggestion(sug(), { now: T + 1100 })).toBeNull()
    expect((await getState('rehab')).phase).toBe(2) // nicht 3, nicht 1
  })
  it('nach 8 s nicht mehr; Ignorieren/Hinweis haben kein Rückgängig; Unbekanntes ist ein No-Op', async () => {
    await applySuggestion(sug(), 'load', { now: T })
    expect(UNDO_WINDOW_MS).toBe(8000)
    expect(await undoSuggestion(sug(), { now: T + 8001 })).toBeNull()
    expect((await getState('rehab')).loadReductions.deadlift.factor).toBe(0.9)
    await applySuggestion(sug(2), 'ignore', { now: T })
    expect(await undoSuggestion(sug(2), { now: T + 1 })).toBeNull()
    expect(await undoSuggestion('gibt-es-nicht', { now: T })).toBeNull()
    expect(await undoSuggestion(null)).toBeNull()
  })
  it('hat sich der Zustand inzwischen geändert (neue Reduktion/Phasenwechsel), wird nichts zurückgedreht', async () => {
    await applySuggestion(sug(1), 'load', { now: T })
    await applyLoadReduction('deadlift', T + 1000) // 0,81, andere „since“
    expect(await undoSuggestion(sug(1), { now: T + 2000 })).toBeNull()
    expect((await getState('rehab')).loadReductions.deadlift.factor).toBe(0.81)
    await seed(reha({ phase: 2 }))
    await applySuggestion(sug(3), 'phase', { now: T })
    await db.appState.put({ key: 'rehab', value: { ...(await getState('rehab')), lastChange: { from: 1, to: 2, at: T + 5 } } })
    expect(await undoSuggestion(sug(3), { now: T + 100 })).toBeNull()
    expect((await getState('rehab')).phase).toBe(1)
  })
})

// ─── C-S1, K7, K5, K2 ──────────────────────────────────────────────────────
describe('C-S1 Schmerzgrenze: 3 löst nichts aus, 4 schon (Regel „> 3“)', () => {
  const now = at(2026, 12, 9, 8)
  const base = over => ({ rehab: reha({ phase: 2, phaseStartedAt: at(2026, 12, 1) }), workoutLogs: [], rehabLogs: [], check: null, now, ...over })
  const gk = value => [{ id: 1, completed: true, endedAt: at(2026, 12, 8, 19), rehab: { phase: 2 }, exercises: [], rehabPain: { value, exerciseId: 'deadlift', at: at(2026, 12, 8, 20) } }]
  const blockLog = (block, painDuring) => [{ id: 5, block, date: '2026-12-08', status: 'done', painDuring, finishedAt: at(2026, 12, 8, 18), items: [] }]

  it('GK-Schmerz 3 → kein Vorschlag, 4 → Vorschlag', () => {
    expect(rehabSuggestion(base({ workoutLogs: gk(3) }))).toBeNull()
    expect(rehabSuggestion(base({ workoutLogs: gk(4) }))).toMatchObject({ source: 'gk', pain: 4 })
  })
  it('Kurzblock-/Belastungsblock-Schmerz 3 → kein Vorschlag, 4 → Vorschlag', () => {
    for (const block of ['daily', 'load']) {
      expect(rehabSuggestion(base({ rehabLogs: blockLog(block, 3) })), block).toBeNull()
      expect(rehabSuggestion(base({ rehabLogs: blockLog(block, 4) })), block).toMatchObject({ source: block, pain: 4 })
    }
    expect(painTriggers(base({ rehabLogs: blockLog('daily', 3) }))).toHaveLength(0)
  })
})

describe('K7 Freigabe-Grenze: ab pct = 1 kommt das Gewicht vom aktuellen TM', () => {
  // bench_press Phase 2: 0,70 + 0,05 × (Woche − 1) → Woche 6 = 0,95, Woche 7 = 1,00
  const start = at(2026, 12, 6)
  const r = reha({ phase: 2, phaseStartedAt: start, frozenTMs: { bench_press: 100 } })
  const wk = n => start + (n - 1) * 7 * DAY + DAY
  const grown = { trainingMax: 120, intensity: 0.8, rounding: 2.5 }

  it('Woche 6 (95 %): noch vom eingefrorenen TM 100 × 0,95 × 0,8', () => {
    const e = plan('bench_press', r, wk(6), grown)
    expect(e.weight).toBe(calcWeight(100 * 0.95, 0.8, 2.5))
    expect(e.tmFrozen).toBe(true)
  })
  it('Woche 7 (100 %): Gewicht vom AKTUELLEN TM 120, nicht eingefroren', () => {
    const e = plan('bench_press', r, wk(7), grown)
    expect(e.weight).toBe(calcWeight(120, 0.8, 2.5))
    expect(e.weight).not.toBe(calcWeight(100, 0.8, 2.5))
    expect(e.tmFrozen).toBeUndefined()
    expect(isTmFrozen(r, 'bench_press', wk(7))).toBe(false)
  })
  it('nach der Freigabe wächst der TM durch die Autoregulation', async () => {
    await seed({ ...r, phaseStartedAt: Date.now() - 6 * 7 * DAY - DAY, frozenTMs: { ...FROZEN, bench_press: 100 } }, { bench_press: { trainingMax: 120 } })
    await session(1)
    expect(await tm('bench_press')).toBeGreaterThan(120)
  })
})

describe('K5 Deload-Vorschläge: nur wirklich eingefrorene IDs ausnehmen', () => {
  const logs = [100, 98, 96].map((v, i) => ({
    id: i + 1, completed: true, week: 17 + i, day: 1,
    exercises: [{ exerciseId: 'bench_press', newTrainingMax: v }],
  }))
  async function suggestionsFor(rehab) {
    await seed(rehab)
    await db.workoutLogs.bulkPut(logs)
    return (await checkDeloadSuggestions()).map(s => s.exerciseId)
  }
  it('Phase 3 Woche 3 (Bankdrücken freigegeben) → Vorschlag kommt', async () => {
    const r = reha({ phase: 3, phaseStartedAt: Date.now() - 15 * DAY })
    expect(await suggestionsFor(r)).toContain('bench_press')
  })
  it('Phase 1 (eingefroren/gesperrt) → kein Vorschlag', async () => {
    expect(await suggestionsFor(reha({ phase: 1, phaseStartedAt: Date.now() }))).not.toContain('bench_press')
  })
})

describe('K2 maintenanceByLog wird mit Reset und Wiederherstellen entfernt', () => {
  const state = async key => (await db.appState.get(key))?.value
  beforeEach(async () => { await seed(null); await db.appState.put({ key: 'maintenanceByLog', value: { 3: 'done' } }) })
  it('resetProgress', async () => {
    await resetProgress()
    expect(await state('maintenanceByLog')).toBeUndefined()
  })
  it('restoreLocalBackup (Snapshot ohne den Key)', async () => {
    await restoreLocalBackup({ exercises: [{ id: 'squat', name: 'S' }], logs: [], state: [{ key: 'currentWeek', value: 1 }] })
    expect(await state('maintenanceByLog')).toBeUndefined()
  })
  it('restoreLocalBackup (Snapshot MIT dem Key) stellt ihn wieder her', async () => {
    await restoreLocalBackup({ exercises: [{ id: 'squat', name: 'S' }], logs: [], state: [{ key: 'maintenanceByLog', value: { 9: 'skip' } }] })
    expect(await state('maintenanceByLog')).toEqual({ 9: 'skip' })
    expect(typeof collectSnapshot).toBe('function')
  })
})
