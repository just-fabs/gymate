process.env.TZ = 'Europe/Berlin' // DST-/Jahresgrenzen-Tests brauchen eine Zone mit Zeitumstellung
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { db, EXERCISES_SEED, getState } from '../../db/database'
import { getDaySlots, planExerciseLogs, createActiveLogWithSelections, completeWorkout } from '../autoregulation'
import {
  blockedIds, rehabWeek, rehabTotalWeek, rehabRule, isTmFrozen, rehabLogFields, rehabSetupNote, snapshotFrozenTMs,
  phaseCriteria, canAdvancePhase, setCriterion, changePhase, undoPhaseChange, setRehabSide,
  disableRehab, endRehabToMaintenance, setMaintenanceEnabled, maintenanceBlockFor, maintenanceMode,
  maintenanceRecommendedUntil, pctForWeek, getRehabView } from '../rehab'
import { dailyBlockDef, buildPlan } from '../rehabBlock'
import { REHAB_PROTOCOLS } from '../../data/rehabProtocols'
import { resetFakeDb } from './fakeDb'
import fixture from './fixtures/rehabBackup.json'

vi.mock('../../db/database', async importOriginal => (await import('./fakeDb')).mockDatabase(importOriginal))

const PROTO = REHAB_PROTOCOLS.biceps_lhb
const withTMs = () => EXERCISES_SEED.map(e => ({ ...e, trainingMax: fixture.trainingMax[e.id] ?? e.trainingMax }))
const at = (y, m, d, h = 10, min = 0) => new Date(y, m - 1, d, h, min).getTime()
const ids = list => list.map(e => e.id)
const FROZEN = snapshotFrozenTMs(withTMs())
const reha = (over = {}) => ({
  active: true, protocol: 'biceps_lhb', phase: 2, side: 'right',
  startedAt: at(2026, 11, 22), phaseStartedAt: at(2026, 12, 6), frozenTMs: FROZEN, ...over,
})
const tm = async id => (await db.exercises.get(id)).trainingMax

async function seed(rehab) {
  resetFakeDb(db)
  await db.exercises.bulkPut(withTMs())
  await db.appState.bulkPut([
    { key: 'program', value: 'gk' }, { key: 'frequency', value: 2 },
    { key: 'currentWeek', value: 18 }, { key: 'currentDay', value: 1 },
    ...(rehab ? [{ key: 'rehab', value: rehab }] : []),
  ])
}

describe('Zeitumgebung', () => {
  it('Testzone hat Zeitumstellung (sonst sind die DST-Tests wertlos)', () => {
    expect(new Date(2027, 2, 24, 12).getTimezoneOffset()).not.toBe(new Date(2027, 2, 31, 12).getTimezoneOffset())
  })
})

describe('Override-Auflösung Phase 2 (§4.2)', () => {
  const all = withTMs()
  const r = reha()
  it('GK A: bench bleibt im Slot, Pulldown statt Klimmzug, Landmine-Press statt OHP', () => {
    expect(ids(getDaySlots(all, 1, 'gk', r))).toEqual([
      'squat', 'bench_press', 'pulldowns', 'rdl', 'landmine_press', 'face_pulls', 'trizeps_pushdowns', 'cable_crunch',
    ])
  })
  it('GK B: incline bleibt, barbell_rows zurück, Pulldown, Dips weiter gesperrt', () => {
    expect(ids(getDaySlots(all, 2, 'gk', r))).toEqual([
      'deadlift', 'incline_db_press', 'barbell_rows', 'bulgarian_split_squat', 'pulldowns', 'seitheben', 'wadenheben',
    ])
  })
  it('Sperrliste Phase 2: dips, pull_ups, bizep_curls, db_ohp gesperrt; bench/incline/barbell_rows nicht', () => {
    const b = blockedIds(r)
    for (const id of ['dips', 'pull_ups', 'bizep_curls', 'db_ohp']) expect(b.has(id), id).toBe(true)
    for (const id of ['bench_press', 'incline_db_press', 'barbell_rows', 'pulldowns', 'landmine_press']) expect(b.has(id), id).toBe(false)
  })
  it('Lastregeln: Pulldown/Landmine-Press RPE 6 (RIR ≥ 3), face_pulls/seitheben normal (keine Regel)', () => {
    expect(rehabRule(r, 'pulldowns')).toMatchObject({ rpe: 6, minRIR: 3 })
    expect(rehabRule(r, 'landmine_press')).toMatchObject({ rpe: 6, minRIR: 3 })
    expect(rehabRule(r, 'face_pulls')).toBeNull()
    expect(rehabRule(r, 'seitheben')).toBeNull()
  })
})

describe('Prozent-Rückkehr: frozenTM × pct × Intensität, +5 % je Woche ab Phasenstart', () => {
  const start = at(2026, 12, 6)
  const r = reha({ phaseStartedAt: start })
  const weightAt = (id, now) => {
    const e = withTMs().find(x => x.id === id)
    return planExerciseLogs([e], 'gk', [], 1, r, now)[0]
  }

  it('pctForWeek: 0,70 → 0,75 → 0,80 … gedeckelt bei 1', () => {
    const rule = PROTO.loadRules[2].bench_press
    expect([1, 2, 3, 4].map(w => pctForWeek(rule, w))).toEqual([0.7, 0.75, 0.8, 0.85])
    expect(pctForWeek(rule, 20)).toBe(1)
  })

  it('Woche 1: 70 %, Woche 2: 75 % (rehabRule und rehabLogFields)', () => {
    expect(rehabRule(r, 'bench_press', start + 86400000)).toMatchObject({ pct: 0.7, factor: 0.7 })
    expect(rehabRule(r, 'bench_press', start + 8 * 86400000)).toMatchObject({ pct: 0.75, factor: 0.75 })
    expect(rehabLogFields('gk', r, { id: 'bench_press' }, start + 8 * 86400000).rehabPct).toBe(0.75)
  })

  it('Arbeitsgewicht rechnet vom EINGEFRORENEN TM, nicht vom aktuellen', () => {
    const e = { ...withTMs().find(x => x.id === 'incline_db_press') }
    const frozen = FROZEN.incline_db_press
    const drifted = { ...e, trainingMax: frozen * 2 } // aktueller TM weicht ab → darf nicht zählen
    const plan = planExerciseLogs([drifted], 'gk', [], 1, r, start)[0] // Woche 1 — festes Datum, sonst steigt der Wert mit dem Kalender
    const ref = planExerciseLogs([{ ...e, trainingMax: frozen * 0.7 }], 'gk', [], 1, null)[0]
    expect(plan.weight).toBe(ref.weight)
    expect(plan.rehabFactor).toBe(0.7)
  })

  it('Wochenwechsel genau nach 7 Kalendertagen — über die Zeitumstellung (28.03.2027, Ms-Differenz nur 167 h)', () => {
    const s = at(2027, 3, 24)
    const rr = { ...r, phaseStartedAt: s }
    expect(rehabWeek(rr, at(2027, 3, 30, 23, 59))).toBe(1)
    expect(rehabWeek(rr, at(2027, 3, 31, 10))).toBe(2)
    expect(rehabRule(rr, 'bench_press', at(2027, 3, 31, 10)).pct).toBe(0.75)
  })

  it('Wochenwechsel über die Jahresgrenze; vor 04:00 zählt noch der Vortag', () => {
    const rr = { ...r, phaseStartedAt: at(2026, 12, 27) }
    expect(rehabWeek(rr, at(2027, 1, 3, 3, 59))).toBe(1) // 03:59 = noch 02.01. → 6 Tage
    expect(rehabWeek(rr, at(2027, 1, 3, 4, 0))).toBe(2)
    expect(rehabWeek(rr, at(2027, 1, 10, 12))).toBe(3)
  })

  it('Gewicht steigt mit der Woche (Plan-Rechnung, 70 % → 75 %)', () => {
    const w1 = weightAt('bench_press', start + 86400000)
    const w2 = weightAt('bench_press', start + 8 * 86400000)
    expect(w2.weight).toBeGreaterThan(w1.weight)
    expect(w1.weight).toBeCloseTo(FROZEN.bench_press * 0.7 * withTMs().find(x => x.id === 'bench_press').intensity, -1)
  })
})

describe('Eingefrorene TMs ändern sich nachweislich nicht (6.7)', () => {
  async function session(rehab, rirBonus = 3) {
    await seed(rehab)
    const log = await createActiveLogWithSelections(18, 1, {}, 'gk')
    const exercises = log.exercises.map(e => ({ ...e, setsCompleted: e.setGoal, rirOnLastSet: e.lastSetRIRTarget + rirBonus }))
    await db.workoutLogs.update(log.id, { exercises })
    await completeWorkout(log.id, 2)
    return db.workoutLogs.get(log.id)
  }

  it('Phase 2, Woche 1: bench_press mit RIR +3 → TM bleibt EXAKT gleich', async () => {
    const before = fixture.trainingMax.bench_press
    const done = await session(reha({ phaseStartedAt: Date.now() }))
    const b = done.exercises.find(e => e.exerciseId === 'bench_press')
    expect(b.tmFrozen).toBe(true)
    expect(await tm('bench_press')).toBe(before)
    for (const id of ['db_ohp', 'pull_ups', 'bizep_curls']) expect(await tm(id)).toBe(fixture.trainingMax[id])
  })

  it('Phase 2: nicht eingefrorene Übungen (squat) steigen normal; Pulldown (Ersatz, Deckel 1 %) max. +1 %', async () => {
    await session(reha({ phaseStartedAt: Date.now() }))
    expect(await tm('squat')).toBeGreaterThan(fixture.trainingMax.squat)
    expect(await tm('pulldowns')).toBeLessThanOrEqual(fixture.trainingMax.pulldowns * 1.01 + 1e-9)
  })

  it('Phase 3, Woche 3 (bench bei 100 %): Freeze fällt, Autoregulation ändert den TM wieder', async () => {
    const done = await session(reha({ phase: 3, phaseStartedAt: at(2026, 1, 1) })) // Jahre her → pct 1
    expect(done.exercises.find(e => e.exerciseId === 'bench_press').tmFrozen).toBeUndefined()
    expect(await tm('bench_press')).toBeGreaterThan(fixture.trainingMax.bench_press)
  })

  it('isTmFrozen: Phase 2 bench gesperrt-frei? nein (70 %), face_pulls freigegeben, db_ohp (ersetzt) bleibt frozen', () => {
    const r = reha(), now = r.phaseStartedAt // Woche 1 — ab 100 % wäre bench freigegeben
    expect(isTmFrozen(r, 'bench_press', now)).toBe(true)
    expect(isTmFrozen(r, 'db_ohp', now)).toBe(true)
    expect(isTmFrozen(r, 'face_pulls', now)).toBe(false)
    expect(isTmFrozen(reha({ phase: 1 }), 'face_pulls', now)).toBe(true) // Phase 1 unverändert
  })
})

describe('Phase 3 (§4.3): returnRules', () => {
  const s3 = at(2026, 12, 27)
  const r3 = (days = 0, over = {}) => ({ now: s3 + days * 86400000, r: reha({ phase: 3, phaseStartedAt: s3, ...over }) })

  it('bench/incline: 90 % in Woche 1, 100 % in Woche 2 (2 Schritte), dann kein Faktor mehr', () => {
    const w1 = r3(1), w2 = r3(8)
    expect(rehabRule(w1.r, 'bench_press', w1.now)).toMatchObject({ pct: 0.9, factor: 0.9 })
    const rule2 = rehabRule(w2.r, 'incline_db_press', w2.now)
    expect(rule2.pct).toBe(1)
    expect(rule2.factor).toBeUndefined()
  })
  it('bizep_curls 50 % +10 %/Woche; db_ohp startet bei 60 %', () => {
    expect([1, 8, 15].map(d => rehabRule(r3(d).r, 'bizep_curls', r3(d).now).pct)).toEqual([0.5, 0.6, 0.7])
    expect(rehabRule(r3(1).r, 'db_ohp', r3(1).now).pct).toBe(0.6)
  })
  it('Plan Phase 3: Originalplan (bizep_curls und db_ohp zurück, keine Ersatzübungen)', () => {
    const { r } = r3(1)
    const day1 = ids(getDaySlots(withTMs(), 1, 'gk', r))
    expect(day1).toEqual(expect.arrayContaining(['squat', 'bench_press', 'pull_ups', 'rdl', 'db_ohp', 'face_pulls', 'bizep_curls', 'cable_crunch']))
    expect(day1).not.toContain('landmine_press')
    expect(day1).not.toContain('db_floor_press')
  })
  it('pull_ups: Setup-Notiz „mit Band“ (E6); Lastregel nur Körpergewicht (C-M1, früher: keine Regel); Notiz nur in Phase 3', () => {
    const { r } = r3(1)
    expect(rehabRule(r, 'pull_ups', r3(1).now)).toMatchObject({ factor: 0, pct: 0 })
    expect(rehabSetupNote(r, 'pull_ups').title).toMatch(/Band/)
    expect(rehabSetupNote(reha({ phase: 2 }), 'pull_ups')).toBeNull()
    expect(rehabSetupNote(r, 'deadlift').title).toMatch(/Doppelobergriff/) // Phase-unabhängige Notiz bleibt
  })
  it('Dips frühestens Reha-Woche 8 (ab Reha-Start, nicht ab Phasenstart)', () => {
    const startedAt = at(2026, 11, 22)
    const r = reha({ phase: 3, startedAt, phaseStartedAt: at(2027, 1, 5) })
    const day7 = at(2026, 11, 22) + 6 * 7 * 86400000 // Woche 7
    const day8 = at(2026, 11, 22) + 7 * 7 * 86400000 + 3600000 // Woche 8
    expect(rehabTotalWeek(r, day7)).toBe(7)
    expect(blockedIds(r, day7).has('dips')).toBe(true)
    expect(ids(getDaySlots(withTMs(), 2, 'gk', r, day7))).not.toContain('dips')
    expect(rehabTotalWeek(r, day8)).toBe(8)
    expect(blockedIds(r, day8).has('dips')).toBe(false)
  })
  it('Phase-3-Daten: returnRules = loadRules[3]', () => {
    expect(PROTO.returnRules).toBe(PROTO.loadRules[3])
  })
})

describe('Phasen-Kriterien und Wechsel (6.2, Spec 15/16)', () => {
  beforeEach(() => seed(reha({ phase: 1, phaseStartedAt: at(2026, 11, 22) })))

  it('Haken sind speicherbar und bleiben beim Neuladen erhalten', async () => {
    const [c1] = phaseCriteria(reha({ phase: 1 }))
    await setCriterion(c1.id, true)
    const stored = await getRehabView()
    expect(phaseCriteria(stored).find(c => c.id === c1.id).checked).toBe(true)
    await setCriterion(c1.id, false)
    expect(phaseCriteria(await getRehabView()).every(c => !c.checked)).toBe(true)
  })

  it('Weiter nur mit ALLEN Haken', async () => {
    const [c1, c2] = phaseCriteria(await getRehabView())
    await setCriterion(c1.id, true)
    expect(canAdvancePhase(await getRehabView())).toBe(false)
    await expect(changePhase(2)).rejects.toThrow()
    expect((await getRehabView()).phase).toBe(1)
    await setCriterion(c2.id, true)
    expect(canAdvancePhase(await getRehabView())).toBe(true)
    expect((await changePhase(2, { now: 5000 })).phase).toBe(2)
  })

  it('Phasenwechsel setzt die Haken zurück und startet den Wochenzähler neu', async () => {
    for (const c of phaseCriteria(await getRehabView())) await setCriterion(c.id, true)
    const next = await changePhase(2, { now: at(2026, 12, 6) })
    expect(next.criteria).toEqual({})
    expect(phaseCriteria(next).every(c => !c.checked)).toBe(true)
    expect(next.phaseStartedAt).toBe(at(2026, 12, 6))
    expect(rehabWeek(next, at(2026, 12, 6, 12))).toBe(1)
  })

  it('Zurück geht immer, auch mit offenen Haken; nicht zwei Phasen vor', async () => {
    for (const c of phaseCriteria(await getRehabView())) await setCriterion(c.id, true)
    await changePhase(2)
    expect((await changePhase(1)).phase).toBe(1)
    await expect(changePhase(3)).rejects.toThrow()
  })

  it('Rückgängig stellt Phase, Phasenstart und Haken des letzten Wechsels wieder her', async () => {
    for (const c of phaseCriteria(await getRehabView())) await setCriterion(c.id, true)
    const before = await getRehabView()
    await changePhase(2, { now: at(2026, 12, 6) })
    const undone = await undoPhaseChange()
    expect(undone.phase).toBe(1)
    expect(undone.phaseStartedAt).toBe(before.phaseStartedAt)
    expect(undone.criteria).toEqual(before.criteria)
    expect(undone.lastChange).toBeUndefined()
    expect((await undoPhaseChange()).phase).toBe(1) // ohne letzten Wechsel: No-Op
  })

  it('Seite rechts/links änderbar, andere Werte abgelehnt', async () => {
    expect((await setRehabSide('left')).side).toBe('left')
    await expect(setRehabSide('oben')).rejects.toThrow()
    expect((await getRehabView()).side).toBe('left')
  })

  it('Phase 3 hat keine Weiter-Stufe', () => {
    expect(canAdvancePhase(reha({ phase: 3 }))).toBe(false)
  })
})

describe('Reha-Erhalt (E9 (4), 6.7)', () => {
  it('Phase 3: Kurzblock entfällt (kein Plan), Phase 1 und 2 bleiben gleich (E12)', () => {
    expect(dailyBlockDef(reha({ phase: 3 }))).toBeNull()
    expect(buildPlan(reha({ phase: 3 }), null)).toEqual([])
    expect(dailyBlockDef(reha({ phase: 2 }))).toBe(dailyBlockDef(reha({ phase: 1 })))
    expect(buildPlan(reha({ phase: 2 }), null).map(e => e.key)).toEqual(buildPlan(reha({ phase: 1 }), null).map(e => e.key))
  })

  it('Erhaltungsblock hängt in Phase 3 vor GK A und B, nicht in Phase 2, nicht in SBS', () => {
    const base = { rehab: reha({ phase: 3 }), maintenance: null }
    for (const day of [1, 2]) expect(maintenanceBlockFor({ program: 'gk', ...base, day })).toMatchObject({ mode: 'phase3' })
    expect(maintenanceBlockFor({ program: 'gk', ...base, day: 3 })).toBeNull()
    expect(maintenanceBlockFor({ program: 'sbs', ...base, day: 1 })).toBeNull()
    expect(maintenanceBlockFor({ program: 'gk', rehab: reha({ phase: 2 }), maintenance: null, day: 1 })).toBeNull()
    expect(PROTO.maintenanceBlock.items.map(i => [i.id, i.sets, i.reps[0]])).toEqual([
      ['rehab_band_er', 2, 15], ['rehab_eccentric_curl', 2, 12], ['rehab_prone_ytw', 2, 10],
    ])
  })

  it('Reha beenden nur in Phase 3 → Erhalt: Reha aus, Hinweis „bis Reha-Start + 3 Monate“', async () => {
    await seed(reha({ phase: 2 }))
    await expect(endRehabToMaintenance()).rejects.toThrow()
    await seed(reha({ phase: 3, startedAt: at(2026, 11, 22) }))
    const { rehab, maintenance } = await endRehabToMaintenance({ now: at(2027, 1, 20) })
    expect(rehab.active).toBe(false)
    expect(maintenance).toMatchObject({ active: true, recommendedUntil: '2027-02-22' })
    expect(maintenanceMode('gk', rehab, maintenance)).toBe('erhalt')
    expect(maintenanceBlockFor({ program: 'gk', rehab, maintenance, day: 2 })).toMatchObject({ mode: 'erhalt', recommendedUntil: '2027-02-22' })
  })

  it('Empfehlung klemmt am Monatsende (30.11. + 3 Monate = 28.02.)', () => {
    expect(maintenanceRecommendedUntil({ startedAt: at(2026, 11, 30) })).toBe('2027-02-28')
  })

  it('Erhalt ist abschaltbar und wieder anschaltbar', async () => {
    await seed(reha({ phase: 3 }))
    await endRehabToMaintenance()
    const off = await setMaintenanceEnabled(false, { now: 77 })
    expect(off).toMatchObject({ active: false, offAt: 77 })
    expect(maintenanceBlockFor({ program: 'gk', rehab: await getRehabView(), maintenance: off, day: 1 })).toBeNull()
    expect((await setMaintenanceEnabled(true)).active).toBe(true)
  })

  it('Beim Beenden bleibt der per Autoregulation gewachsene TM einer freigegebenen Übung erhalten', async () => {
    await seed(reha({ phase: 3, phaseStartedAt: at(2026, 1, 1) })) // bench bei 100 %
    await db.exercises.update('bench_press', { trainingMax: 110 })
    await disableRehab()
    expect(await tm('bench_press')).toBe(110)
  })

  it('Beim Beenden mit noch nicht freigegebener Übung wird der eingefrorene TM zurückgeschrieben', async () => {
    await seed(reha({ phase: 3, phaseStartedAt: Date.now() })) // bizep_curls bei 50 %
    await db.exercises.update('bizep_curls', { trainingMax: 1 })
    await disableRehab()
    expect(await tm('bizep_curls')).toBe(FROZEN.bizep_curls)
  })
})
