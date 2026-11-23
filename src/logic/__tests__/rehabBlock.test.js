import { describe, it, expect } from 'vitest'
import {
  buildPlan, blockDurationS, durationLabel, setDurationS, optionalChoices, doseLabel, coreComplete,
} from '../rehabBlock'
import { REHAB_PROTOCOLS } from '../../data/rehabProtocols'

const REHAB = { active: true, protocol: 'biceps_lhb', phase: 1, side: 'right' }
const allSeen = { seenIntro: {} }

describe('Kurzblock-Plan (§0a, E12)', () => {
  it('Kern = vier Übungen in fester Reihenfolge: Bizeps, Außen, Innen, Schulterblätter', () => {
    const plan = buildPlan(REHAB, allSeen)
    expect(plan.map(e => e.key)).toEqual([
      'rehab_iso_biceps', 'rehab_iso_er_ir.er', 'rehab_iso_er_ir.ir', 'rehab_scap_setting',
    ])
    expect(plan.every(e => !e.optional)).toBe(true)
  })

  it('Dosierung: Bizeps 5 × 40 s, Rotation 4 × 10 s, Schulterblätter 1 × 10 × 5 s', () => {
    const [bi, er, ir, scap] = buildPlan(REHAB, allSeen)
    expect([bi.sets, bi.holdS, bi.restS]).toEqual([5, 40, 10])
    expect([er.sets, er.holdS]).toEqual([4, 10])
    expect([ir.sets, ir.holdS]).toEqual([4, 10])
    expect([scap.sets, scap.reps, scap.repHoldS]).toEqual([1, 10, 5])
  })

  it('Dauer laut E12: Start 484 s ≈ 8:05, Ziel (30 s Rotation) 644 s ≈ 10:45', () => {
    const start = buildPlan(REHAB, allSeen)
    expect(blockDurationS(start)).toBe(484)
    const goal = buildPlan(REHAB, { holdSec: { rehab_iso_er_ir: 30 } })
    expect(blockDurationS(goal)).toBe(644)
    // Zwischenstand aus §0a.2: 20 s → 484 − … = 564 (ohne Schulterblätter) bzw. +80
    const mid = buildPlan(REHAB, { holdSec: { rehab_iso_er_ir: 20 } })
    expect(blockDurationS(mid)).toBe(564)
  })

  it('Anzeige rechnet den 3-s-Vorlauf je Übung ein (ehrliche Zeit): 484 + 4 × 3 s', () => {
    const plan = buildPlan(REHAB, allSeen)
    expect(blockDurationS(plan, { withLead: true })).toBe(496)
    expect(durationLabel(plan)).toBe('ca. 8 Min')
    expect(durationLabel(buildPlan(REHAB, { holdSec: { rehab_iso_er_ir: 30 } }))).toBe('ca. 11 Min')
  })

  it('Satzdauer: Schulterblätter 10 × 5 s + 9 × 2 s Lösen = 68 s; Thread the Needle 8 × 4 s', () => {
    const plan = buildPlan(REHAB, allSeen, 'rehab_thread_needle')
    expect(setDurationS(plan.find(e => e.id === 'rehab_scap_setting'))).toBe(68)
    expect(setDurationS(plan.find(e => e.id === 'rehab_thread_needle'))).toBe(32)
  })

  it('optional: Pendeln zuerst (72 s inkl. Wechsel), Thread the Needle zuletzt (86 s), höchstens eine', () => {
    const base = blockDurationS(buildPlan(REHAB, allSeen))
    const pend = buildPlan(REHAB, allSeen, 'rehab_pendulum')
    expect(pend[0].id).toBe('rehab_pendulum')
    expect(pend[0].optional).toBe(true)
    expect(blockDurationS(pend) - base).toBe(72)
    const thread = buildPlan(REHAB, allSeen, 'rehab_thread_needle')
    expect(thread[thread.length - 1].id).toBe('rehab_thread_needle')
    expect(blockDurationS(thread) - base).toBe(86)
    expect(buildPlan(REHAB, allSeen, 'rehab_pendulum').filter(e => e.optional)).toHaveLength(1)
    expect(buildPlan(REHAB, allSeen, 'gibts_nicht')).toHaveLength(4)
  })

  it('Anleitungs-Intro nur für ungesehene Übungen', () => {
    const plan = buildPlan(REHAB, { seenIntro: { rehab_iso_biceps: true } })
    expect(plan.map(e => e.intro)).toEqual([false, true, true, true])
  })

  it('Werte kommen aus den Protokolldaten, jede Übung hat Texte und Anleitungslink', () => {
    const proto = REHAB_PROTOCOLS.biceps_lhb
    const plan = buildPlan(REHAB, allSeen, 'rehab_pendulum')
    for (const e of plan) {
      const info = proto.exerciseInfo[e.key]
      expect(info?.hint).toBeTruthy()
      expect(info.link).toMatch(/^https:\/\//)
    }
    expect(optionalChoices(REHAB).map(o => o.chip)).toEqual(['+ Pendeln', '+ Thread the Needle'])
  })

  it('doseLabel / coreComplete', () => {
    const plan = buildPlan(REHAB, allSeen)
    expect(plan.map(doseLabel)).toEqual(['5 × 40 s', '4 × 10 s', '4 × 10 s', '1 × 10 · je 5 s'])
    const items = plan.map(e => ({ id: e.id, status: 'done', optional: e.optional }))
    expect(coreComplete(items)).toBe(true)
    expect(coreComplete([...items.slice(0, 3), { id: 'x', status: 'partial' }])).toBe(false)
    expect(coreComplete([...items, { id: 'rehab_pendulum', optional: true, status: 'skipped' }])).toBe(true)
  })

  it('gespeicherte Haltezeit bleibt in den Grenzen des Steppers (5–60 s)', () => {
    const [bi] = buildPlan(REHAB, { holdSec: { rehab_iso_biceps: 999 } })
    expect(bi.holdS).toBe(60)
    const [, er] = buildPlan(REHAB, { holdSec: { rehab_iso_er_ir: 1 } })
    expect(er.holdS).toBe(5)
  })
})
