process.env.TZ = 'Europe/Berlin'
// Fix D (PR #10): C3-M1 getauschte Übungen im Banner · C3-M2 Reduktion senkt nur · C3-K1 pending
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, it, expect, vi } from 'vitest'
import { EXERCISES_SEED } from '../../db/database'
import { planEntry } from '../autoregulation'
import { snapshotFrozenTMs, effectiveRule, inSlot } from '../rehab'
import fixture from './fixtures/rehabBackup.json'

let liveData
vi.mock('dexie-react-hooks', () => ({ useLiveQuery: () => liveData }))
vi.mock('../../db/database', async importOriginal => (await import('./fakeDb')).mockDatabase(importOriginal))

const { useRehabCheck } = await import('../../components/RehabCheck')

const at = (y, m, d, h = 10) => new Date(y, m - 1, d, h).getTime()
const withTMs = () => EXERCISES_SEED.map(e => ({ ...e, trainingMax: fixture.trainingMax[e.id] ?? e.trainingMax }))
const ex = id => withTMs().find(e => e.id === id)
const FROZEN = snapshotFrozenTMs(withTMs())
const NOW = Date.now()
const reha = (over = {}) => ({
  active: true, protocol: 'biceps_lhb', phase: 2, side: 'right',
  startedAt: NOW - 40 * 864e5, phaseStartedAt: NOW - 10 * 864e5, frozenTMs: FROZEN, ...over,
})
const weightOf = (exercise, r) => planEntry(exercise, 'gk', [], 1, r, NOW).weight
const painLog = exerciseId => ({
  id: 1, completed: true, endedAt: NOW - 3600e3, rehab: { protocol: 'biceps_lhb' }, exercises: [],
  rehabPain: { value: 5, exerciseId, at: NOW - 1800e3 },
})
const dataFor = exerciseId => ({
  workoutLogs: [painLog(exerciseId)], rehabLogs: [], check: { answers: {}, handled: {} },
  exercises: Object.fromEntries(withTMs().map(e => [e.id, e])),
})

function run({ rehab, slotId, exerciseId, painOn = exerciseId, pending = false }) {
  const chosen = inSlot(ex(exerciseId), ex(slotId))
  liveData = dataFor(painOn)
  let out
  function Probe() { out = useRehabCheck({ program: 'gk', rehab, plan: [{ id: slotId, name: chosen.name, exercise: chosen }], weightOf, pending }); return null }
  renderToStaticMarkup(<Probe />)
  return { out, chosen }
}

describe('C3-M1 getauschte Übungen: Banner = Plan', () => {
  it('DB Floor Press auf dem Bench-Platz: Gewicht im Banner ist das Plangewicht, „−10 %“ nur mit Wirkung', () => {
    const r = reha()
    const { out, chosen } = run({ rehab: r, slotId: 'bench_press', exerciseId: 'db_floor_press' })
    const planned = weightOf(chosen, r)
    expect(out.suggestion.exerciseId).toBe('db_floor_press')
    if (out.suggestion.options.includes('load')) {
      expect(out.suggestion.effect.weight).toBe(planned)
      expect(out.suggestion.effect.newWeight).toBeLessThan(planned)
    } else {
      expect(out.suggestion.general).toBe(true)
    }
    expect(out.suggestion.effect?.weight ?? planned).toBe(planned)
  })

  it('Schmerz an Squat, Front Squat steht auf dem Squat-Platz: Name und Reduktion bei Squat', () => {
    const r = reha()
    const { out } = run({ rehab: r, slotId: 'squat', exerciseId: 'front_squat', painOn: 'squat' })
    expect(out.suggestion.exerciseId).toBe('squat')
    expect(out.view.text).toContain('bei Squat')
    expect(out.view.text).not.toContain('Front Squat')
    expect(out.suggestion.effect.weight).toBe(weightOf(ex('squat'), r))
    expect(out.suggestion.effect.newWeight).toBe(weightOf(ex('squat'), { ...r, loadReductions: { squat: { factor: 0.9, since: NOW } } }))
  })

  it('Schmerz an Front Squat auf dem Squat-Platz: Name und Reduktion bei Front Squat, Gewicht wie im Plan', () => {
    const r = reha()
    const { out, chosen } = run({ rehab: r, slotId: 'squat', exerciseId: 'front_squat' })
    expect(out.suggestion.exerciseId).toBe('front_squat')
    expect(out.view.text).toContain('bei Front Squat')
    expect(out.suggestion.options).toContain('load')
    expect(out.suggestion.effect.weight).toBe(weightOf(chosen, r))
    const after = weightOf(chosen, { ...r, loadReductions: { front_squat: { factor: 0.9, since: NOW } } })
    expect(out.suggestion.effect.newWeight).toBe(after)
    expect(after).toBeLessThan(out.suggestion.effect.weight)
  })
})

describe('C3-M2 eine Reduktion senkt nur', () => {
  it('Reduktion auf Pull-downs: Barbell Rows auf dem Pull-down-Platz bleiben ≤ 45 kg', () => {
    const r = reha()
    const rows = inSlot(ex('barbell_rows'), ex('pulldowns'))
    const before = weightOf(rows, r)
    const after = weightOf(rows, { ...r, loadReductions: { pulldowns: { factor: 0.9, since: NOW } } })
    expect(after).toBeLessThanOrEqual(before)
    expect(after).toBeLessThanOrEqual(45)
  })

  it('Reduktion erhöht nie ein Plangewicht (alle Phasen × Übung × Platz × Reduktion)', () => {
    const ids = withTMs().map(e => e.id)
    const bad = []
    for (const phase of [1, 2, 3]) {
      const base = reha({ phase })
      for (const id of ids) for (const slot of ids) {
        const e = id === slot ? ex(id) : inSlot(ex(id), ex(slot))
        const w0 = weightOf(e, base)
        const f0 = effectiveRule(base, e, NOW)?.factor ?? 1
        for (const red of ids) {
          const r = { ...base, loadReductions: { [red]: { factor: 0.9, since: NOW } } }
          const w1 = weightOf(e, r)
          const f1 = effectiveRule(r, e, NOW)?.factor ?? 1
          if (w1 > w0 || f1 > f0 + 1e-9) bad.push(`P${phase} ${id}@${slot} red ${red}: ${w0}→${w1}`)
        }
      }
    }
    expect(bad).toEqual([])
  }, 60_000) // RT2-K3: rechnet mehrere Sekunden (Pi unter Last > 5 s Standard)
})

describe('C3-K1 kein Banner, solange der Plan lädt', () => {
  it('pending: weder Vorschlag noch Banner noch Morgenabfrage', () => {
    const { out } = run({ rehab: reha(), slotId: 'squat', exerciseId: 'squat', pending: true })
    expect(out.suggestion).toBeNull()
    expect(out.showBanner).toBe(false)
    expect(out.poll).toMatchObject({ due: false, reason: 'loading' })
  })
  it('Gegenprobe: ohne pending erscheint der Banner', () => {
    const { out } = run({ rehab: reha(), slotId: 'squat', exerciseId: 'squat', pending: false })
    expect(out.showBanner).toBe(true)
  })
})
