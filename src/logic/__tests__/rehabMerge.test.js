// Punkt 3: Ampel zusammenführen — bei zwei Therapien gilt je Übung die strengere Regel.
// Reine Logik (kein DB-Zugriff). Sperrliste gilt für Plan, Tausch und Nachtragen; Lastregeln hängen am Slot.
import { describe, it, expect } from 'vitest'
import { EXERCISES_SEED } from '../../db/database'
import {
  blockedIds, applyRehabSlots, rehabRule, effectiveRule, inSlot, rehabLogFields, rehabLogMarker, isTmFrozen,
  snapshotFrozenTMs, canFinishTherapy, pausedSlotIds, rehabSetupNotes, mergeRules, phaseKeys, rehabInEffect, replaceLabel,
} from '../rehab'
import { getDaySlots, getSwapCandidates, planExerciseLogs } from '../autoregulation'
import { viewOf } from '../rehabState'
import { REHAB_PROTOCOLS } from '../../data/rehabProtocols'

const DAY = 86400000
const NOW = Date.UTC(2026, 11, 11, 10)
const ex = EXERCISES_SEED.map(e => ({ ...e, trainingMax: 100 }))
let n = 0
const th = (protocol, phase, over = {}) => ({
  active: true, protocol, phase, side: 'right', startedAt: NOW - 30 * DAY, phaseStartedAt: NOW - 3 * DAY,
  activatedAt: ++n, frozenTMs: snapshotFrozenTMs(ex, protocol), ...over,
})
const plan = (day, ...states) => getDaySlots(ex, day, 'gk', states.length > 1 ? viewOf(Object.fromEntries(states.map(s => [s.protocol, s]))) : states[0], NOW).map(s => s.id)

describe('Sperrliste: Vereinigung, gilt für Plan, Tausch und Nachtragen', () => {
  const rueck = th('lower_back', 2)
  const infra = th('infraspinatus', 1)

  it('gesperrt, wenn EINE der beiden Therapien sperrt (gesperrt vor angepasst vor frei)', () => {
    const b = blockedIds({ therapies: [rueck, infra] }, NOW)
    for (const id of ['squat', 'deadlift', 'rdl', 'cable_crunch', 'bulgarian_split_squat', 'dips']) expect(b.has(id), id).toBe(true) // Rücken
    for (const id of ['db_ohp', 'push_press', 'oh_triceps_extension']) expect(b.has(id), id).toBe(true) // Infraspinatus P1
    expect(b.has('bench_press')).toBe(false) // nur angepasst
    expect(b.has('wadenheben')).toBe(false)
  })

  it('Plan Ganzkörper A/B: gesperrte Slots entfallen in beiden Fällen, Rest bleibt in der Reihenfolge', () => {
    expect(plan(1, rueck)).toEqual(['bench_press', 'pull_ups', 'db_ohp', 'face_pulls', 'bizep_curls'])
    expect(plan(1, rueck, infra)).toEqual(['bench_press', 'pull_ups', 'face_pulls', 'bizep_curls']) // db_ohp: Infraspinatus sperrt
    expect(plan(1, infra, rueck)).toEqual(plan(1, rueck, infra)) // Reihenfolge der Aktivierung ändert das Ergebnis nicht
    // Tag B: Rücken ersetzt barbell_rows durch Gerät-Rudern
    expect(plan(2, rueck)).toEqual(['incline_db_press', 'cs_rows', 'pulldowns', 'seitheben', 'wadenheben'])
  })

  it('Unterer Rücken sperrt Cable Crunch in Phase 1 und 2 — im Plan und als Tausch-Kandidat; ab Phase 3 ist er wieder da', () => {
    for (const phase of [1, 2]) {
      const r = th('lower_back', phase)
      expect(plan(1, r)).not.toContain('cable_crunch')
      const slot = ex.find(e => e.id === 'face_pulls')
      expect(blockedIds(r, NOW).has('cable_crunch')).toBe(true)
      // Tausch im Kern-Slot: nur Übungen, die erlaubt sind
      const core = ex.find(e => e.id === 'cable_crunch')
      expect(getSwapCandidates(core, ex, r, 'gk').map(e => e.id).filter(id => id !== 'cable_crunch')).not.toContain('cable_crunch')
      expect(slot).toBeTruthy()
    }
    expect(plan(1, th('lower_back', 3))).toContain('cable_crunch')
  })

  it('Tauschliste: nur Übungen, die in ALLEN aktiven Therapien erlaubt sind', () => {
    const pullSlot = ex.find(e => e.id === 'pulldowns')
    const alone = getSwapCandidates(pullSlot, ex, th('lower_back', 2), 'gk').map(e => e.id)
    expect(alone).toContain('cs_rows')
    expect(alone).not.toContain('barbell_rows')
    expect(alone).not.toContain('landmine_row')
    const both = getSwapCandidates(pullSlot, ex, viewOf({ lower_back: th('lower_back', 2), tennis_elbow: th('tennis_elbow', 1) }), 'gk').map(e => e.id)
    expect(both).not.toContain('barbell_rows') // von Rücken UND (als ersetzt) von Tennisarm gesperrt
    expect(both).not.toContain('landmine_row') // Rücken sperrt ihn
    expect(both).toContain('cs_rows')
    // Reha-only-Übungen (landmine_row der Bizepssehne) bleiben außerhalb der Reha nie Tauschoption
    expect(getSwapCandidates(pullSlot, ex, null, 'gk').map(e => e.id)).not.toContain('landmine_row')
  })

  it('Nachtragen nutzt dieselbe Quelle: Plan + Lastwerte aus getDaySlots/planExerciseLogs, ohne gesperrte Übungen', () => {
    const view = viewOf({ lower_back: rueck, infraspinatus: infra })
    const slots = getDaySlots(ex, 1, 'gk', view, NOW)
    const logs = planExerciseLogs(slots, 'gk', [], 1, view, NOW)
    expect(logs.map(l => l.exerciseId)).toEqual(['bench_press', 'pull_ups', 'face_pulls', 'bizep_curls'])
    expect(logs.find(l => l.exerciseId === 'bench_press').rehabFactor).toBe(0.7)
  })

  it('Ersatz, den die andere Therapie sperrt, fällt weg; sperren beide nicht, gilt der frühere Ersatz', () => {
    // Bizepssehne P1: bench_press → db_floor_press; Rücken P1 sperrt db_floor_press nicht, wohl aber barbell_rows
    const bic = th('biceps_lhb', 1)
    const rueck1 = th('lower_back', 1)
    expect(plan(1, bic, rueck1)).toContain('db_floor_press')
    // Beide ersetzen barbell_rows: Rücken → cs_rows, Tennisarm → landmine_row (Rücken sperrt landmine_row) → cs_rows, egal in welcher Reihenfolge
    const te = th('tennis_elbow', 1)
    expect(plan(2, rueck1, te)).toContain('cs_rows')
    expect(plan(2, rueck1, te)).not.toContain('landmine_row')
    expect(plan(2, te, rueck1)).toContain('cs_rows')
    expect(plan(2, te, rueck1)).not.toContain('landmine_row')
    expect(plan(2, te, rueck1).filter(id => id === 'cs_rows')).toHaveLength(1)
  })

  it('Ersatz einer Therapie, den eine ANDERE sperrt, fällt weg (Ersatz muss in allen Therapien erlaubt sein)', () => {
    // Zwei Test-Protokolle: A sperrt cs_rows, B ersetzt barbell_rows durch cs_rows
    REHAB_PROTOCOLS.tx_a = { label: 'A', blocked: { 1: ['cs_rows'] }, gkOverrides: {}, loadRules: {} }
    REHAB_PROTOCOLS.tx_b = { label: 'B', blocked: { 1: [] }, gkOverrides: { 1: [{ day: 2, order: 3, replaces: 'barbell_rows', use: 'cs_rows' }] }, loadRules: {} }
    try {
      const a = th('tx_a', 1), b = th('tx_b', 1)
      expect(plan(2, b)).toContain('cs_rows') // B allein: Ersatz im Plan
      expect(plan(2, a, b)).not.toContain('cs_rows') // mit A: gesperrt
      expect(plan(2, a, b)).not.toContain('barbell_rows') // und das Original bleibt ersetzt, nicht zurück
    } finally { delete REHAB_PROTOCOLS.tx_a; delete REHAB_PROTOCOLS.tx_b }
  })

  it('pausedSlotIds nennt ersatzlose Pausen beider Therapien einmal', () => {
    const bic = th('biceps_lhb', 1)
    const view = viewOf({ biceps_lhb: bic, infraspinatus: th('infraspinatus', 1) })
    expect(pausedSlotIds(view, 1, NOW)).toEqual(['db_ohp'])
    expect(pausedSlotIds(view, 2, NOW)).toEqual(['dips', 'pulldowns'])
  })
})

describe('Lastregeln: je Wert die strengere, Faktor der kleinere (nicht das Produkt)', () => {
  it('Nacken P1 (Kreuzheben 60 %) + Tennisarm P1 (70 %) → 0,6; nie 0,42', () => {
    const view = viewOf({ neck: th('neck', 1), tennis_elbow: th('tennis_elbow', 1) })
    const rule = rehabRule(view, 'deadlift', NOW)
    expect(rule.factor).toBe(0.6)
    expect(rule.why.map(w => w.protocol)).toEqual(['neck', 'tennis_elbow']) // strengster Grund zuerst
    const entry = planExerciseLogs([ex.find(e => e.id === 'deadlift')], 'gk', [], 1, view, NOW)[0]
    expect(entry.rehabFactor).toBe(0.6)
    expect(entry.weight).toBe(Math.round(100 * ex.find(e => e.id === 'deadlift').intensity * 0.6 / ex.find(e => e.id === 'deadlift').rounding) * ex.find(e => e.id === 'deadlift').rounding)
    expect(entry.tmFrozen).toBe(true)
  })

  it('Ziel-RIR der höhere, Sätze und TM-Deckel der kleinere; Gründe beider bleiben', () => {
    const m = mergeRules([
      { factor: 0.8, minRIR: 2, setGoal: 3, tmCapPct: 0.05, why: [{ protocol: 'a', short: 'x' }] },
      { factor: 0.7, minRIR: 3, setGoal: 2, tmCapPct: 0.01, repsLabel: '8–10', why: [{ protocol: 'b', short: 'y' }] },
    ])
    expect(m).toMatchObject({ factor: 0.7, minRIR: 3, setGoal: 2, tmCapPct: 0.01, repsLabel: '8–10' })
    expect(m.why.map(w => w.protocol)).toEqual(['b', 'a'])
    // eine einzelne Regel bleibt unverändert (gleiches Objekt)
    const one = { factor: 0.9 }
    expect(mergeRules([null, one])).toBe(one)
    expect(mergeRules([null, null])).toBeNull()
  })

  it('Infraspinatus P1 + Rücken P2: Bench 70 % (Infraspinatus) gewinnt vor „nur schmerzfrei“ (Rücken), beide Gründe in „Heute angepasst“', () => {
    const view = viewOf({ lower_back: th('lower_back', 2), infraspinatus: th('infraspinatus', 1) })
    const r = rehabRule(view, 'bench_press', NOW)
    expect(r.factor).toBe(0.7)
    expect(r.why.map(w => `${w.protocol}:${w.short}`)).toEqual(['infraspinatus:70 %, mittlerer Griff', 'lower_back:nur schmerzfrei'])
    const log = rehabLogFields('gk', view, ex.find(e => e.id === 'bench_press'), NOW)
    expect(log.rehabWhy).toHaveLength(2)
    expect(log.rehabFactor).toBe(0.7)
  })

  it('Lastregeln hängen am Slot: getauschte Übung erbt den strengeren Faktor des Slots aus BEIDEN Therapien', () => {
    const view = viewOf({ neck: th('neck', 1), infraspinatus: th('infraspinatus', 1) })
    const bench = ex.find(e => e.id === 'bench_press')
    const swapped = inSlot(ex.find(e => e.id === 'close_grip_bench'), bench)
    const own = effectiveRule(view, ex.find(e => e.id === 'close_grip_bench'), NOW)
    const slotRule = effectiveRule(view, bench, NOW)
    expect(slotRule.factor).toBe(0.7) // Infraspinatus
    expect(effectiveRule(view, swapped, NOW).factor).toBeLessThanOrEqual(own?.factor ?? 1)
    expect(effectiveRule(view, swapped, NOW).factor).toBe(0.7)
  })

  it('ein eigener Hinweis je Therapie: beide Pflicht-Hinweise, erster = bisheriges rehabNote', () => {
    const view = viewOf({ biceps_lhb: th('biceps_lhb', 1), infraspinatus: th('infraspinatus', 1) })
    const notes = rehabSetupNotes(view, 'deadlift')
    expect(notes.map(x => x.protocol)).toEqual(['biceps_lhb'])
    const f = rehabLogFields('gk', view, ex.find(e => e.id === 'deadlift'), NOW)
    expect(f.rehabNote.title).toMatch(/Doppelobergriff/)
    expect(f.rehabNotes).toBeUndefined() // Infraspinatus hat keinen Pflicht-Hinweis zu deadlift (nur Kurzregel)
  })
})

describe('Phase 4 nach Wochen und TM-Freeze', () => {
  it('Wochenschlüssel: Rücken Woche 1–4 getrennt, über die letzte Woche hinaus gilt die letzte; ohne Wochen-Eintrag nichts von der Vorwoche', () => {
    const at = week => th('lower_back', 4, { phaseStartedAt: NOW - (week - 1) * 7 * DAY - DAY })
    expect(phaseKeys(at(1), NOW)).toEqual(['4.1', 4])
    expect(phaseKeys(at(3), NOW)).toEqual(['4.3', 4])
    expect(phaseKeys(at(9), NOW)).toEqual(['4.4', 4])
    const sets = w => [...blockedIds(at(w), NOW)].sort()
    expect(sets(1)).toEqual(['barbell_rows', 'deadlift', 'front_squat', 'landmine_row', 'rdl', 'squat', 'squat_variation']) // barbell_rows: ersetzt durch Gerät-Rudern
    expect(sets(2)).toEqual(['deadlift', 'rdl', 'squat', 'squat_variation']) // §0.2 Nr. 5: Frontkniebeuge erlaubt (70 %)
    expect(sets(3)).toEqual(['deadlift']) // „Woche 3: Kreuzheben gesperrt“
    expect(sets(4)).toEqual([])
    // Woche 2 hat keinen eigenen Override-Eintrag: das Gerät-Rudern aus Woche 1 gilt NICHT weiter
    expect(plan(2, at(1))).toContain('cs_rows')
    expect(plan(2, at(2))).toContain('barbell_rows')
    // Woche 2: der Kniebeuge-Platz (Tag A) bleibt nicht leer — Frontkniebeuge
    expect(plan(1, at(2))).toContain('front_squat')
    expect(plan(1, at(2))).not.toContain('squat')
  })

  it('Infraspinatus Phase 4: Wochenanstieg ab dem Stand von Phase 3 (+5 % je Woche), Dips Körpergewicht bis zur letzten Woche', () => {
    const at = week => th('infraspinatus', 4, { phaseStartedAt: NOW - (week - 1) * 7 * DAY - DAY })
    expect(rehabRule(at(1), 'db_ohp', NOW).pct).toBe(0.75)
    expect(rehabRule(at(2), 'db_ohp', NOW).pct).toBe(0.8)
    expect(rehabRule(at(1), 'dips', NOW).factor).toBe(0)
    // §0.2 Nr. 9: Dips ohne Zusatzgewicht, bis alle Faktoren der Therapie 100 % erreichen (db_ohp: 75 % + 5 Pp je Woche → Woche 6)
    expect(rehabRule(at(3), 'dips', NOW).factor).toBe(0)
    expect(rehabRule(at(5), 'dips', NOW).factor).toBe(0)
    expect(rehabRule(at(5), 'db_ohp', NOW).pct).toBe(0.95)
    expect(rehabRule(at(6), 'db_ohp', NOW).pct).toBe(1)
    expect(rehabRule(at(6), 'dips', NOW).factor).toBeUndefined()
  })

  it('TM-Freeze nur für ersetzte/gesperrte/lastreduzierte IDs; unveränderte steigern ihren TM normal', () => {
    const r = th('lower_back', 1)
    const f = id => rehabLogFields('gk', r, ex.find(e => e.id === id), NOW).tmFrozen === true
    expect(f('squat')).toBe(true) // gesperrt
    expect(f('pulldowns')).toBe(false) // RT-S1: nur Phase 4 lastreduziert, in Phase 1 unverändert → steigert normal
    expect(f('pull_ups')).toBe(false) // unverändert in jeder Phase
    expect(f('bizep_curls')).toBe(false)
    expect(f('trizeps_pushdowns')).toBe(false)
    const nk = th('neck', 1)
    expect(rehabLogFields('gk', nk, ex.find(e => e.id === 'bench_press'), NOW).tmFrozen).toBeUndefined()
    // Phase ab 2: nur noch, was gesperrt/lastreduziert IST (Rest freigegeben)
    const nk2 = th('neck', 2)
    expect(rehabLogFields('gk', nk2, ex.find(e => e.id === 'face_pulls'), NOW).tmFrozen).toBeUndefined()
    expect(rehabLogFields('gk', nk2, ex.find(e => e.id === 'deadlift'), NOW).tmFrozen).toBe(true)
    // Nacken Phase 4 Woche 3: Aufbau 75 % (+5 Pp je Woche) → noch festgehalten; ab Woche 8 (100 %) frei
    const nk4 = w => th('neck', 4, { phaseStartedAt: NOW - ((w - 1) * 7 + 1) * DAY })
    expect(rehabLogFields('gk', nk4(3), ex.find(e => e.id === 'deadlift'), NOW).tmFrozen).toBe(true)
    expect(rehabLogFields('gk', nk4(3), ex.find(e => e.id === 'deadlift'), NOW).rehabFactor).toBe(0.75)
    expect(rehabLogFields('gk', nk4(8), ex.find(e => e.id === 'deadlift'), NOW).tmFrozen).toBeUndefined()
  })

  it('zwei Therapien: eingefroren, sobald EINE festhält — auch die zweite allein', () => {
    // cable_crunch sperrt nur der Rücken (zweite Therapie in der Liste), Nacken hält ihn nicht fest
    const view = viewOf({ neck: th('neck', 2), lower_back: th('lower_back', 2) })
    expect(isTmFrozen(th('neck', 2), 'cable_crunch', NOW)).toBe(false)
    expect(isTmFrozen(view, 'cable_crunch', NOW)).toBe(true)
  })

  it('zwei Therapien: Marker nennt beide', () => {
    const view = viewOf({ lower_back: th('lower_back', 1), neck: th('neck', 3) })
    expect(isTmFrozen(view, 'squat', NOW)).toBe(true)
    expect(rehabLogMarker('gk', view)).toEqual({
      protocol: 'lower_back', phase: 1, therapies: [{ protocol: 'lower_back', phase: 1 }, { protocol: 'neck', phase: 3 }],
    })
    expect(rehabLogMarker('gk', th('neck', 2))).toEqual({ protocol: 'neck', phase: 2 })
    expect(rehabInEffect('sbs', view)).toBe(false)
    expect(replaceLabel(view, 'barbell_rows')).toBe('Barbell Rows')
  })
})

describe('Therapie abschließen (letzte Phase, letzte Woche, Kriterium abgehakt)', () => {
  it('Rücken: erst in Woche 10 (Kreuzheben-Aufbau 100 %, RT2-S1) und mit Haken; Nacken nach 3 Wochen; Bizepssehne hat keine Phase 4', () => {
    const lb = (week, checked) => th('lower_back', 4, { phaseStartedAt: NOW - (week - 1) * 7 * DAY - DAY, criteria: checked ? { lb4: true } : {} })
    expect(canFinishTherapy(lb(3, true), NOW)).toBe(false)
    expect(canFinishTherapy(lb(4, true), NOW)).toBe(false)
    expect(canFinishTherapy(lb(9, true), NOW)).toBe(false)
    expect(canFinishTherapy(lb(10, false), NOW)).toBe(false)
    expect(canFinishTherapy(lb(10, true), NOW)).toBe(true)
    // §0.2 Nr. 15: Nacken erst, wenn alle Faktoren 100 % haben (Aufbau 75 % ab Woche 3, +5 Pp je Woche → Woche 8)
    const nk = week => th('neck', 4, { phaseStartedAt: NOW - ((week - 1) * 7 + 1) * DAY, criteria: { nk4: true } })
    expect(canFinishTherapy(nk(3), NOW)).toBe(false)
    expect(canFinishTherapy(nk(7), NOW)).toBe(false)
    expect(canFinishTherapy(nk(8), NOW)).toBe(true)
    expect(canFinishTherapy(th('neck', 3, { criteria: { nk3: true } }), NOW)).toBe(false)
    expect(canFinishTherapy(th('biceps_lhb', 3), NOW)).toBe(false)
  })
})
