process.env.TZ = 'Europe/Berlin'
// Fix E (PR #10): C4-M1 laufende Einheit mit Platz · C4-S1 Ersatzübung erbt nicht 0 kg · C4-K1 pending · Sweep
import fs from 'node:fs'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { db, EXERCISES_SEED } from '../../db/database'
import { planEntry, planExerciseLogs, getDaySlots, getSwapCandidates, createActiveLogWithSelections } from '../autoregulation'
import { snapshotFrozenTMs, inSlot, logEntriesInSlots, resolveEntrySlots } from '../rehab'
import { allLoaded } from '../program'
import { resetFakeDb } from './fakeDb'
import fixture from './fixtures/rehabBackup.json'

let liveData
vi.mock('dexie-react-hooks', () => ({ useLiveQuery: () => liveData }))
vi.mock('../../db/database', async importOriginal => (await import('./fakeDb')).mockDatabase(importOriginal))

const { useRehabCheck } = await import('../../components/RehabCheck')

const withTMs = () => EXERCISES_SEED.map(e => ({ ...e, trainingMax: fixture.trainingMax[e.id] ?? e.trainingMax }))
const ALL = withTMs()
const ex = id => ALL.find(e => e.id === id)
const byId = Object.fromEntries(ALL.map(e => [e.id, e]))
const FROZEN = snapshotFrozenTMs(ALL)
const NOW = Date.now()
const DAY = 864e5
const reha = (over = {}) => ({
  active: true, protocol: 'biceps_lhb', phase: 2, side: 'right',
  startedAt: NOW - 60 * DAY, phaseStartedAt: NOW - 10 * DAY, frozenTMs: FROZEN, ...over,
})
const rehaWeek = (phase, week) => reha({ phase, phaseStartedAt: NOW - ((week - 1) * 7 + 1) * DAY })
const weightOf = (exercise, r) => planEntry(exercise, 'gk', [], 1, r, NOW).weight
const painLog = exerciseId => ({
  id: 1, completed: true, endedAt: NOW - 3600e3, rehab: { protocol: 'biceps_lhb' }, exercises: [],
  rehabPain: { value: 5, exerciseId, at: NOW - 1800e3 },
})
const dataFor = exerciseId => ({
  workoutLogs: [painLog(exerciseId)], rehabLogs: [], check: { answers: {}, handled: {} },
  exercises: Object.fromEntries(ALL.map(e => [e.id, e])),
})

/** Hook wie im Dashboard: `plan` kommt aus der Vorschau (id = Platz/Übung, exercise = Übung mit Platz). */
function runHook({ rehab, plan, painOn, pending = false }) {
  liveData = dataFor(painOn)
  let out
  function Probe() { out = useRehabCheck({ program: 'gk', rehab, plan, weightOf, pending }); return null }
  renderToStaticMarkup(<Probe />)
  return out
}

/** Plan einer laufenden Einheit wie im Dashboard: logEntriesInSlots → {id, name, exercise}. */
function activePlan(log, slots) {
  return logEntriesInSlots(log, slots, byId).map(({ exLog, exercise }) => ({ id: exLog.exerciseId, name: exercise.name, exercise }))
}
/** Log einer Einheit: jeder Platz mit seiner Übung, `swap` {slotId: exerciseId} tauscht; `withSlotId` = neues/altes Format. */
function buildLog(rehab, slots, swap = {}, withSlotId = true) {
  const chosen = slots.map(s => (swap[s.id] ? inSlot(byId[swap[s.id]], s) : s))
  const exercises = planExerciseLogs(chosen, 'gk', [], 1, rehab, NOW)
    .map((l, i) => (withSlotId && slots[i].id !== l.exerciseId ? { ...l, slotId: slots[i].id } : l))
  return { exercises }
}

describe('C4-M1 laufende Einheit: Banner = Plan', () => {
  const r = reha()
  const slots = getDaySlots(ALL, 1, 'gk', r, NOW)

  for (const withSlotId of [true, false]) {
    it(`DB Floor Press auf dem Bench-Platz, Einheit läuft (${withSlotId ? 'Log mit slotId' : 'Alt-Log ohne slotId'}): Banner = Plan, −10 % wirkt`, () => {
      const log = buildLog(r, slots, { bench_press: 'db_floor_press' }, withSlotId)
      const plan = activePlan(log, slots)
      const entry = plan.find(p => p.exercise.id === 'db_floor_press')
      expect(entry.exercise.rehabSlot).toBe('bench_press')
      const planned = weightOf(entry.exercise, r)
      expect(planned).toBe(log.exercises.find(l => l.exerciseId === 'db_floor_press').weight)
      const out = runHook({ rehab: r, plan, painOn: 'db_floor_press' })
      expect(out.suggestion.exerciseId).toBe('db_floor_press')
      if (out.suggestion.options.includes('load')) {
        expect(out.suggestion.effect.weight).toBe(planned)
        expect(out.suggestion.effect.newWeight).toBeLessThan(planned)
      } else {
        expect(out.suggestion.general).toBe(true) // „ohne Wirkung“ wird nie als −10 % angeboten
      }
      expect(out.suggestion.effect?.weight ?? planned).toBe(planned)
    })
  }

  it('Phase 3: DB Floor Press auf dem Bench-Platz: Banner = Plan, „−10 %“ nur mit Wirkung', () => {
    const r3 = rehaWeek(3, 1)
    const s3 = getDaySlots(ALL, 1, 'gk', r3, NOW)
    const log = buildLog(r3, s3, { bench_press: 'db_floor_press' })
    const plan = activePlan(log, s3)
    const planned = weightOf(plan.find(p => p.exercise.id === 'db_floor_press').exercise, r3)
    const out = runHook({ rehab: r3, plan, painOn: 'db_floor_press' })
    expect(out.suggestion.exerciseId).toBe('db_floor_press')
    if (out.suggestion.options.includes('load')) {
      expect(out.suggestion.effect.weight).toBe(planned)
      expect(out.suggestion.effect.newWeight).toBeLessThan(planned)
    } else expect(out.suggestion.general).toBe(true)
  })

  it('Gegenprobe: ohne Platz (alter Zweig) wäre der Plan ein anderer — logEntriesInSlots liefert den Platz', () => {
    const log = buildLog(r, slots, { bench_press: 'db_floor_press' })
    const raw = byId.db_floor_press
    const withSlot = logEntriesInSlots(log, slots, byId).find(e => e.exercise.id === 'db_floor_press').exercise
    expect(weightOf(withSlot, r)).not.toBe(weightOf(raw, r))
  })

  it('createActiveLogWithSelections speichert slotId der getauschten Einträge', async () => {
    resetFakeDb(db)
    await db.exercises.bulkPut(ALL)
    await db.appState.bulkPut([
      { key: 'program', value: 'gk' }, { key: 'frequency', value: 2 },
      { key: 'currentWeek', value: 18 }, { key: 'currentDay', value: 1 }, { key: 'rehab', value: r },
    ])
    const log = await createActiveLogWithSelections(18, 1, { bench_press: 'db_floor_press' }, 'gk')
    const e = log.exercises.find(l => l.exerciseId === 'db_floor_press')
    expect(e.slotId).toBe('bench_press')
    // Plan der laufenden Einheit = gespeichertes Gewicht
    const plan = activePlan(log, getDaySlots(ALL, 1, 'gk', r))
    expect(weightOf(plan.find(p => p.exercise.id === 'db_floor_press').exercise, r)).toBe(e.weight)
  })

  it('Alt-Log ohne slotId: Zuordnung über die Plan-Reihenfolge', () => {
    const entries = [{ exerciseId: 'db_floor_press' }, { exerciseId: 'squat' }]
    const sl = [{ id: 'squat' }, { id: 'bench_press' }]
    expect(resolveEntrySlots(entries, sl).map(s => s.id)).toEqual(['bench_press', 'squat'])
  })

  it('Verdrahtung: Dashboard löst die laufende Einheit über logEntriesInSlots auf', () => {
    const src = fs.readFileSync('src/screens/Dashboard.jsx', 'utf8')
    expect(src).toMatch(/logEntriesInSlots\(activeLog, slots, exerciseById\)/)
  })
})

describe('C4-S1 Ersatzübung auf dem Klimmzug-/Dips-Platz erbt nicht 0 kg', () => {
  for (const week of [1, 2]) {
    it(`Phase 3, Woche ${week}: Straight-Arm Pulldown auf dem Klimmzug-Platz hat sein eigenes Plangewicht`, () => {
      const r = rehaWeek(3, week)
      const swapped = inSlot(ex('straight_arm_pulldown'), ex('pull_ups'))
      const w = weightOf(swapped, r)
      expect(w).toBeGreaterThan(0)
      expect(w).toBe(weightOf(ex('straight_arm_pulldown'), null))
    })
  }
  it('Klimmzüge und Dips selbst bleiben bei 0 kg Zusatzgewicht (Phase 3, Woche 1)', () => {
    const r = rehaWeek(3, 1)
    expect(weightOf(ex('pull_ups'), r)).toBe(0)
    expect(weightOf(ex('dips'), r)).toBe(0)
  })
  it('Ersatzübung auf dem Dips-Platz: eigenes Plangewicht', () => {
    const r = rehaWeek(3, 1)
    for (const id of ['landmine_row', 'triceps_pushdown'].filter(i => byId[i])) {
      const w = weightOf(inSlot(ex(id), ex('dips')), r)
      expect(w).toBe(weightOf(ex(id), null))
    }
  })
})

describe('C4-K1 kein Banner, solange der Plan lädt (Dashboard)', () => {
  it('Dashboard reicht `pending: !planReady` an den Hook, planReady wartet auf alle Quellen', () => {
    const src = fs.readFileSync('src/screens/Dashboard.jsx', 'utf8')
    expect(src).toMatch(/pending: !planReady,/)
    expect(src).toMatch(/const planReady = allLoaded\(allExercises, recentLogs, pauseDeload, program, session, rehab\)/)
    expect(allLoaded([], [], undefined, 'gk', {}, {})).toBe(false)
    expect(allLoaded([], [], null, 'gk', {}, null)).toBe(true)
  })
  it('Hook: pending → kein Banner; ohne pending erscheint es', () => {
    const r = reha()
    const plan = [{ id: 'squat', name: 'Squat', exercise: ex('squat') }]
    const out = runHook({ rehab: r, plan, painOn: 'squat', pending: true })
    expect(out.suggestion).toBeNull()
    expect(out.showBanner).toBe(false)
    expect(runHook({ rehab: r, plan, painOn: 'squat', pending: false }).showBanner).toBe(true)
  })
})

describe('Sweep: Übungen × Plätze × Phasen 1–3 × Phasenwoche × Einheit läuft ja/nein', () => {
  it('Banner = Plan, −10 % senkt wirklich, kein Plangewicht steigt, keine Ersatzübung auf 0 kg', () => {
    const bad = []
    let cases = 0
    let withLoad = 0
    const BODYWEIGHT_ONLY = new Set(['pull_ups', 'dips'])
    for (const phase of [1, 2, 3]) for (const week of [1, 2, 3]) {
      const r = rehaWeek(phase, week)
      for (const day of [1, 2]) {
        const slots = getDaySlots(ALL, day, 'gk', r, NOW)
        const taken = new Set(slots.map(s => s.id))
        for (const slot of slots) {
          for (const cand of getSwapCandidates(slot, ALL, r, 'gk')) {
            if (cand.id !== slot.id && taken.has(cand.id)) continue
            for (const running of [false, true]) for (const withSlotId of running ? [true, false] : [true]) {
              const swap = cand.id === slot.id ? {} : { [slot.id]: cand.id }
              let plan
              if (running) plan = activePlan(buildLog(r, slots, swap, withSlotId), slots).filter(p => p.exercise.id === cand.id)
              else plan = [{ id: slot.id, name: cand.name, exercise: inSlot(cand.id === slot.id ? slot : cand, slot) }]
              const tag = `P${phase}W${week} T${day} ${cand.id}@${slot.id} ${running ? (withSlotId ? 'läuft' : 'läuft-alt') : 'Plan'}`
              cases++
              if (plan.length !== 1) { bad.push(`${tag}: Eintrag fehlt`); continue }
              const e = plan[0].exercise
              const w = weightOf(e, r)
              if (!BODYWEIGHT_ONLY.has(cand.id) && cand.id !== slot.id && w === 0 && weightOf(cand, null) > 0) bad.push(`${tag}: Ersatzübung auf 0 kg`)
              if (!BODYWEIGHT_ONLY.has(cand.id) && w === 0 && weightOf(cand, null) > 0 && slot.id !== cand.id) bad.push(`${tag}: 0 kg`)
              // −10 % an der Übung und am Platz: nie ein höheres Plangewicht
              for (const red of new Set([cand.id, slot.id])) {
                const w1 = weightOf(e, { ...r, loadReductions: { [red]: { factor: 0.9, since: NOW } } })
                if (w1 > w) bad.push(`${tag}: Reduktion ${red} hebt ${w}→${w1}`)
              }
              // Banner: Schmerz an der Übung
              const out = runHook({ rehab: r, plan, painOn: cand.id })
              const s = out.suggestion
              if (!s) { bad.push(`${tag}: kein Vorschlag`); continue }
              if (s.exerciseId !== cand.id) bad.push(`${tag}: Name/Übung ${s.exerciseId}`)
              if (s.effect && s.effect.weight !== w) bad.push(`${tag}: Banner ${s.effect.weight} ≠ Plan ${w}`)
              if (s.options.includes('load')) {
                withLoad++
                const after = weightOf(e, { ...r, loadReductions: { [cand.id]: { factor: 0.9, since: NOW } } })
                if (!(after < w)) bad.push(`${tag}: −10 % ohne Wirkung ${w}→${after}`)
                if (!s.effect || s.effect.newWeight !== after || !(s.effect.newWeight < s.effect.weight)) bad.push(`${tag}: Banner-Wirkung ${JSON.stringify(s.effect)}`)
              }
            }
          }
        }
      }
    }
    console.log(`Sweep: ${cases} Fälle, davon ${withLoad} mit „Last −10 %“`)
    expect(cases).toBeGreaterThan(500)
    expect(withLoad).toBeGreaterThan(100)
    expect(bad).toEqual([])
  }, 120_000)
})
