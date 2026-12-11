// Fix 1 (PR #12): Code gegen §0.2 „Auslegung der Regeln“ der Vorlage Health-Coach (RT-M1, L1–L15) sowie RT-M2/RT-M3.
// Je Punkt ein Test; jeder Test schlägt gegen den Stand ecba900 fehl (Gegenversuch in der Karten-Summary).
import { describe, it, expect } from 'vitest'
import { EXERCISES_SEED } from '../../db/database'
import { REHAB_PROTOCOLS } from '../../data/rehabProtocols'
import { LB_P4W1_EXEMPT_IDS, rampFullWeek } from '../../data/rehabTherapies'
import {
  blockedIds, rehabRule, rehabLogFields, isTmFrozen, canFinishTherapy, snapshotFrozenTMs, phase4MinWeeks, pctForWeek,
} from '../rehab'
import { getDaySlots } from '../autoregulation'
import { viewOf } from '../rehabState'
import { buildPlan, blockDurationS, setDurationS, doseLabel, holdFor } from '../rehabBlock'
import { buildCombinedPlan, orderTherapies } from '../rehabCombine'
import { loadBlockPlan } from '../rehabLoad'

const DAY = 86400000
const NOW = new Date(2026, 11, 11, 10, 0).getTime()
const ex = EXERCISES_SEED.map(e => ({ ...e, trainingMax: 100 }))
let n = 0
const th = (protocol, phase, over = {}) => ({
  active: true, protocol, phase, side: 'right', startedAt: NOW - 90 * DAY, phaseStartedAt: NOW - 3 * DAY,
  activatedAt: ++n, frozenTMs: snapshotFrozenTMs(ex, protocol), ...over,
})
/** Phase 4 in Woche `w` (Woche 1 = erste 7 Tage). */
const p4 = (protocol, w, over = {}) => th(protocol, 4, { phaseStartedAt: NOW - ((w - 1) * 7 + 1) * DAY, ...over })
const rule = (state, id) => rehabRule(state, id, NOW)
const plan = (day, ...states) => getDaySlots(ex, day, 'gk', states.length > 1 ? viewOf(Object.fromEntries(states.map(s => [s.protocol, s]))) : states[0], NOW).map(s => s.id)
const blocked = state => blockedIds(state, NOW)
const block = (protocol, phase) => REHAB_PROTOCOLS[protocol].dailyBlock[phase]
const itemsOf = (protocol, phase) => block(protocol, phase).items

describe('L1 (§0.1 (d), §0.2 Nr. 3): Einstufung = Spalte „Art“ der Vorlage', () => {
  const ART = {
    lower_back: {
      1: { lb_breathing: 'core', lb_pelvic_tilt: 'core', lb_knee_chest: 'stretch' },
      2: { lb_cat_cow: 'mobil', lb_childs_pose: 'stretch', lb_rotation_lying: 'mobil', lb_bridge_small: 'core', lb_bird_dog_half: 'core', lb_hip_flexor: 'stretch', lb_piriformis: 'stretch' },
      3: { lb_curl_up: 'core', lb_side_plank_knee: 'core', lb_bird_dog_full: 'core', lb_bridge_single: 'core', lb_dead_bug: 'core' },
      4: { lb_cat_cow: 'mobil', lb_hip_flexor: 'stretch', lb_rotation_lying: 'mobil' },
    },
    neck: {
      1: { neck_chin_tuck: 'core', neck_head_turn: 'mobil', neck_shoulder_circles: 'mobil', neck_scap_back_down: 'core' },
      2: { neck_side_bend: 'core', neck_levator: 'core', neck_head_forward: 'stretch', neck_chest_door: 'stretch', neck_tspine_open: 'mobil', neck_chin_tuck_lying: 'core' },
      3: { neck_head_lift: 'core', neck_isometric: 'core', neck_wall_angels: 'core', neck_band_row: 'core', neck_ytw: 'core' },
    },
    infraspinatus: {
      1: { ifs_iso_er: 'core', ifs_pendulum: 'mobil', ifs_cross_body: 'stretch', ifs_trigger_ball: 'mobil' },
      2: { ifs_iso_er: 'core', ifs_scap_setting: 'core', ifs_sleeper: 'stretch' },
    },
    tennis_elbow: {
      1: { te_iso_wrist: 'core', te_stretch_ext: 'stretch' },
      2: { te_stretch_ext: 'stretch', te_towel_press: 'core' },
    },
  }
  it.each(Object.keys(ART))('%s: jede Übung trägt die Art der Vorlage, die Reihenfolge der Tabelle bleibt', pid => {
    for (const [phase, table] of Object.entries(ART[pid])) {
      const items = itemsOf(pid, phase)
      expect(items.map(i => [i.id, i.cls]), `${pid} P${phase}`).toEqual(Object.entries(table))
    }
  })
  it('keine eigene Einstufung mehr: kein `coreFirst`, Katze-Kuh/Kindshaltung/Kopfdrehen sind kein Kern', () => {
    for (const p of ['lower_back', 'neck']) for (const b of Object.values(REHAB_PROTOCOLS[p].dailyBlock)) expect(b.coreFirst).toBeUndefined()
    const r = buildCombinedPlan({ rehab: [th('lower_back', 2), th('neck', 1)], capS: 60, now: NOW })
    const stay = r.groups.flatMap(g => g.items).map(i => i.key)
    for (const k of ['lb_cat_cow', 'lb_childs_pose', 'neck_head_turn']) expect(stay, k).not.toContain(k)
    expect(r.optional.map(i => i.key)).toEqual(expect.arrayContaining(['lb_cat_cow', 'lb_childs_pose', 'neck_head_turn']))
  })
})

describe('L2 (§0.2 Nr. 2): Bereiche — Haltezeit/Dauer als Bereich, für die 15 Min zählt die Obergrenze', () => {
  const one = (pid, phase, id, side = 'right') => buildPlan(th(pid, phase, { side }), null, null).find(i => i.id === id)
  it('Knie zur Brust 20–30 s, Pendeln und Triggerpunkt-Ball 1–2 Min, Handgelenkstreckung 30–45 s, Bird-Dog 8–10 s', () => {
    expect(one('lower_back', 1, 'lb_knee_chest').calcHoldS).toBe(30)
    expect(one('infraspinatus', 1, 'ifs_pendulum').calcHoldS).toBe(120)
    expect(one('infraspinatus', 1, 'ifs_trigger_ball').calcHoldS).toBe(120)
    expect(one('tennis_elbow', 1, 'te_iso_wrist').calcHoldS).toBe(45)
    expect(one('lower_back', 3, 'lb_bird_dog_full').calcRepHoldS).toBe(10)
  })
  it('die Zeitrechnung nimmt die Obergrenze, Sätze und Wiederholungen die Untergrenze', () => {
    const iso = one('tennis_elbow', 1, 'te_iso_wrist') // 5 Sätze, 30–45 s
    expect(iso.sets).toBe(5)
    expect(setDurationS(iso)).toBe(30)
    expect(setDurationS(iso, true)).toBe(45)
    expect(blockDurationS([iso])).toBe(5 * 45 + 4 * 10)
    const pend = one('infraspinatus', 1, 'ifs_pendulum')
    expect(blockDurationS([pend])).toBe(120)
  })
  it('die Anzeige nennt den Bereich (Bereit-Screen, Karte); feste Werte bleiben fest', () => {
    expect(doseLabel(one('tennis_elbow', 1, 'te_iso_wrist'))).toBe('5 × 30–45 s')
    expect(doseLabel(one('infraspinatus', 1, 'ifs_pendulum'))).toBe('1 × 60–120 s')
    expect(doseLabel(one('lower_back', 1, 'lb_breathing'))).toBe('1 × 120 s')
    expect(doseLabel(one('infraspinatus', 1, 'ifs_iso_er'))).toBe('4 × 20 s')
  })
  it('die Minutenangabe des Kurzblocks wird dadurch länger, nicht kürzer (Tennisarm P1: 5 × 45 s statt 5 × 30 s)', () => {
    const t = buildCombinedPlan({ rehab: [th('tennis_elbow', 1), th('infraspinatus', 1)], now: NOW }).totalS
    const lowerOnly = blockDurationS(buildPlan(th('tennis_elbow', 1), null, null).map(i => ({ ...i, calcHoldS: undefined, calcRepHoldS: undefined }))) +
      blockDurationS(buildPlan(th('infraspinatus', 1), null, null).map(i => ({ ...i, calcHoldS: undefined, calcRepHoldS: undefined })))
    expect(t).toBeGreaterThan(lowerOnly)
  })
})

describe('L3 (§0.2 Nr. 13): ohne Schmerzeintrag gilt 0', () => {
  it('Rücken P2 mit Schmerz 0 und Nacken P1 ohne Eintrag: gleicher Wert → die niedrigere Phase (Nacken) zuerst', () => {
    const back = th('lower_back', 2), neck = th('neck', 1)
    expect(orderTherapies([back, neck], { lower_back: 0 }).map(s => s.protocol)).toEqual(['neck', 'lower_back'])
    expect(orderTherapies([back, neck], {}).map(s => s.protocol)).toEqual(['neck', 'lower_back'])
    // höherer Wert geht vor, auch gegen die niedrigere Phase
    expect(orderTherapies([neck, back], { lower_back: 4 }).map(s => s.protocol)).toEqual(['lower_back', 'neck'])
  })
})

describe('L4 (§0.2 Nr. 4): Rücken Phase 4 Woche 1 — 50 % für ALLE nicht gesperrten Gewichtsübungen', () => {
  const r = p4('lower_back', 1)
  it('jede Seed-Übung, die nicht gesperrt und nicht ausgenommen ist, läuft mit 50 %', () => {
    const b = blocked(r)
    for (const e of EXERCISES_SEED) {
      if (b.has(e.id) || LB_P4W1_EXEMPT_IDS.includes(e.id)) continue
      expect(rule(r, e.id)?.factor, e.id).toBe(0.5)
    }
  })
  it('ausgenommen bleiben Klimmzüge, Pushdowns, Curls (100 %)', () => {
    for (const id of LB_P4W1_EXEMPT_IDS) expect(rule(r, id)?.factor, id).toBeUndefined()
  })
  it('Dips mit 10 kg Zusatzgewicht und die Tauschübungen (Close Grip, DB-Bank, Floor Press, Landmine Press …) sind nicht mehr voll', () => {
    for (const id of ['dips', 'close_grip_bench', 'db_bench', 'db_floor_press', 'cable_lateral_raise', 'landmine_press', 'oh_triceps_extension']) expect(rule(r, id)?.factor, id).toBe(0.5)
  })
})

describe('L5 (§0.2 Nr. 5/6): Rücken Phase 4 Woche 2 und 3', () => {
  it('Woche 2: Frontkniebeuge 70 % erlaubt, Kniebeuge und Variante gesperrt, der Platz bleibt nicht leer', () => {
    const r = p4('lower_back', 2)
    expect(blocked(r).has('front_squat')).toBe(false)
    expect(blocked(r).has('squat')).toBe(true)
    expect(blocked(r).has('squat_variation')).toBe(true)
    expect(rule(r, 'front_squat').factor).toBe(0.7)
    expect(plan(1, r)).toContain('front_squat')
    expect(plan(1, r)).not.toContain('squat')
  })
  it('Phase 1 bis Woche 1: alle drei Kniebeugen gesperrt (Platz leer); Woche 3: alle drei mit 70 %', () => {
    for (const r of [th('lower_back', 1), th('lower_back', 2), th('lower_back', 3), p4('lower_back', 1)]) for (const id of ['squat', 'front_squat', 'squat_variation']) expect(blocked(r).has(id), id).toBe(true)
    const w3 = p4('lower_back', 3)
    for (const id of ['squat', 'front_squat', 'squat_variation']) { expect(blocked(w3).has(id)).toBe(false); expect(rule(w3, id).factor, id).toBe(0.7) }
  })
  it('Woche 3: RIR mindestens 3 an Kniebeugen und RDL (Technik vor Gewicht)', () => {
    const w3 = p4('lower_back', 3)
    for (const id of ['squat', 'front_squat', 'squat_variation', 'rdl']) expect(rule(w3, id).minRIR, id).toBe(3)
  })
})

describe('L6 (Tabelle 1.4 Woche 4, §0.2 Nr. 15): Kreuzheben startet mit 70 % und steigt um 5 Prozentpunkte je Woche bis 100 %', () => {
  it('Woche 4: 70 %, 5: 75 % … Woche 10: 100 % (ohne Faktor, TM wieder frei)', () => {
    expect(rule(p4('lower_back', 4), 'deadlift').pct).toBe(0.7)
    expect(rule(p4('lower_back', 4), 'deadlift').factor).toBe(0.7)
    expect(rule(p4('lower_back', 5), 'deadlift').factor).toBe(0.75)
    expect(rule(p4('lower_back', 9), 'deadlift').factor).toBe(0.95)
    expect(rule(p4('lower_back', 10), 'deadlift').factor).toBeUndefined()
    expect(rule(p4('lower_back', 10), 'deadlift').pct).toBe(1)
    expect(rule(p4('lower_back', 4), 'deadlift').tmCapPct).toBeUndefined()
  })
  it('Woche 3: Kreuzheben gesperrt; ab Woche 4 im Plan', () => {
    expect(blocked(p4('lower_back', 3)).has('deadlift')).toBe(true)
    expect(blocked(p4('lower_back', 4)).has('deadlift')).toBe(false)
  })
})

describe('L7 (§0.2 Nr. 6): Nacken — Frontkniebeuge und Kniebeugen-Variante tragen den Kniebeuge-Faktor', () => {
  const SQ = ['squat', 'front_squat', 'squat_variation']
  it('Phase 3: alle drei 70 %', () => { for (const id of SQ) expect(rule(th('neck', 3), id).factor, id).toBe(0.7) })
  it('Phase 4 Woche 1: 60 %; Woche 2: 70 %', () => {
    for (const id of SQ) { expect(rule(p4('neck', 1), id).factor, id).toBe(0.6); expect(rule(p4('neck', 2), id).factor, id).toBe(0.7) }
  })
  it('Phase 1–2: Kniebeuge und Variante gesperrt, Frontkniebeuge bleibt als Ersatz (60 %)', () => {
    for (const ph of [1, 2]) {
      const r = th('neck', ph)
      expect(blocked(r).has('squat')).toBe(true)
      expect(blocked(r).has('squat_variation')).toBe(true)
      expect(blocked(r).has('front_squat')).toBe(false)
      expect(rule(r, 'front_squat').factor).toBe(0.6)
    }
  })
  it('Regeltext nennt keine Goblet-Kniebeuge mehr (gibt es in der App nicht, §0.2 Nr. 14)', () => {
    expect(JSON.stringify(REHAB_PROTOCOLS.neck.loadRules)).not.toMatch(/Goblet/)
  })
})

describe('L8 (§0.2 Nr. 7/8): Nacken — Rudern', () => {
  it('Phase 1–2: Langhantel- UND Landmine-Rudern gesperrt, Kabel/Gerät-Rudern frei', () => {
    for (const ph of [1, 2]) {
      const b = blocked(th('neck', ph))
      expect(b.has('barbell_rows')).toBe(true)
      expect(b.has('landmine_row')).toBe(true)
      expect(b.has('cs_rows')).toBe(false)
    }
    expect(plan(2, th('neck', 1))).toContain('cs_rows')
  })
  it('Phase 3: Langhantel- und Landmine-Rudern 70 %, Kopf neutral; Phase 4 Woche 1: 60 %', () => {
    for (const id of ['barbell_rows', 'landmine_row']) {
      expect(rule(th('neck', 3), id).factor, id).toBe(0.7)
      expect(rule(th('neck', 3), id).short, id).toMatch(/Kopf neutral/)
      expect(rule(p4('neck', 1), id).factor, id).toBe(0.6)
    }
    expect(rule(th('neck', 3), 'cs_rows')).toBeNull()
  })
  it('Phase 4 Woche 1: Push Press bleibt gesperrt', () => { expect(blocked(p4('neck', 1)).has('push_press')).toBe(true) })
})

describe('L9 (§0.2 Nr. 8): „Bankdrücken“ = Langhantel, enger Griff, Kurzhantel, Floor Press', () => {
  const BENCH = ['bench_press', 'close_grip_bench', 'db_bench', 'db_floor_press']
  it('Infraspinatus Phase 1: 70 %; Phase 2: 80 % — für alle vier und die Schrägbank', () => {
    for (const id of [...BENCH, 'incline_db_press']) {
      expect(rule(th('infraspinatus', 1), id).factor, id).toBe(0.7)
      expect(rule(th('infraspinatus', 2), id).factor, id).toBe(0.8)
    }
  })
  it('Unterer Rücken Phase 1–2: alle vier „nur schmerzfrei“', () => {
    for (const ph of [1, 2]) for (const id of BENCH) expect(rule(th('lower_back', ph), id)?.short, id).toBe('nur schmerzfrei')
  })
})

describe('L10 (§0.2 Nr. 9): Phase 4 — Dips (Infraspinatus) und Klimmzüge (Tennisarm) ohne Zusatzgewicht bis alle Faktoren 100 % sind', () => {
  it('Infraspinatus: Dips Körpergewicht bis Woche 5, frei in Woche 6 (db_ohp erreicht dort 100 %); kein „verkürzter Weg“ mehr', () => {
    for (const w of [1, 3, 5]) expect(rule(p4('infraspinatus', w), 'dips').factor, `Woche ${w}`).toBe(0)
    expect(rule(p4('infraspinatus', 6), 'dips').factor).toBeUndefined()
    expect(rule(p4('infraspinatus', 6), 'db_ohp').pct).toBe(1)
    expect(JSON.stringify(rule(p4('infraspinatus', 1), 'dips'))).not.toMatch(/verkürzt|kurzer Weg/i)
    expect(REHAB_PROTOCOLS.infraspinatus.loadRules[4].dips.freeFromWeek).toBe(rampFullWeek(0.75, 0.05))
  })
  it('Tennisarm: Klimmzüge Körpergewicht bis Woche 9, frei in Woche 10 (Curls erreichen dort 100 %)', () => {
    for (const w of [1, 3, 9]) expect(rule(p4('tennis_elbow', w), 'pull_ups').factor, `Woche ${w}`).toBe(0)
    expect(rule(p4('tennis_elbow', 10), 'pull_ups').factor).toBeUndefined()
    expect(rule(p4('tennis_elbow', 10), 'bizep_curls').pct).toBe(1)
    expect(rule(p4('tennis_elbow', 9), 'bizep_curls').pct).toBe(0.95)
  })
})

describe('L11 (§0.2 Nr. 1/15, Tabellen 2.1/4.1/5.1): Phase 4 endet erst mit allen Faktoren bei 100 % und 3 Wochen beschwerdefrei', () => {
  const done = (pid, w) => p4(pid, w, { criteria: { [{ neck: 'nk4', infraspinatus: 'if4', tennis_elbow: 'te4' }[pid]]: true } })
  it('Nacken: Aufbau ab Woche 3 mit 75 %, +5 Pp je Woche; abschließen erst in Woche 8', () => {
    expect(rule(p4('neck', 2), 'deadlift').factor).toBe(0.7)
    expect(rule(p4('neck', 3), 'deadlift').factor).toBe(0.75)
    expect(rule(p4('neck', 7), 'deadlift').factor).toBe(0.95)
    expect(rule(p4('neck', 8), 'deadlift').factor).toBeUndefined()
    expect(canFinishTherapy(done('neck', 7), NOW)).toBe(false)
    expect(canFinishTherapy(done('neck', 8), NOW)).toBe(true)
    expect(canFinishTherapy(p4('neck', 8), NOW)).toBe(false) // Haken fehlt
  })
  it('Infraspinatus: Woche 6; Tennisarm: Woche 10', () => {
    expect(phase4MinWeeks(REHAB_PROTOCOLS.infraspinatus)).toBe(6)
    expect(phase4MinWeeks(REHAB_PROTOCOLS.tennis_elbow)).toBe(10)
    expect(canFinishTherapy(done('infraspinatus', 5), NOW)).toBe(false)
    expect(canFinishTherapy(done('infraspinatus', 6), NOW)).toBe(true)
    expect(canFinishTherapy(done('tennis_elbow', 9), NOW)).toBe(false)
    expect(canFinishTherapy(done('tennis_elbow', 10), NOW)).toBe(true)
  })
  it('Unterer Rücken (RT2-S1): erst Woche 10, wenn Kreuzheben 100 % erreicht (70 % ab Woche 4, +5 Pp je Woche)', () => {
    expect(canFinishTherapy(p4('lower_back', 3, { criteria: { lb4: true } }), NOW)).toBe(false)
    expect(canFinishTherapy(p4('lower_back', 4, { criteria: { lb4: true } }), NOW)).toBe(false) // Kreuzheben 70 %
    expect(canFinishTherapy(p4('lower_back', 9, { criteria: { lb4: true } }), NOW)).toBe(false) // 95 %
    expect(canFinishTherapy(p4('lower_back', 10, { criteria: { lb4: true } }), NOW)).toBe(true)
    expect(canFinishTherapy(p4('lower_back', 10), NOW)).toBe(false) // Haken fehlt
  })
  it('Kriterientext der Phase 4 nennt „alle Faktoren 100 %“ (Nacken, Infraspinatus, Tennisarm); Rücken ebenso (RT2-S1)', () => {
    for (const p of ['neck', 'infraspinatus', 'tennis_elbow']) expect(REHAB_PROTOCOLS[p].phaseCriteria[4][0].text).toBe('3 Wochen ohne Beschwerden und alle Faktoren 100 % → Therapie beenden')
    expect(REHAB_PROTOCOLS.lower_back.phaseCriteria[4][0].text).toBe('Ohne Beschwerden und alle Faktoren 100 % → Therapie beenden')
  })
  it('kein TM-Deckel statt Faktor-Aufbau mehr (Nacken 4.3, Tennisarm Phase 4); Zughilfen nur als Hinweis', () => {
    for (const id of ['squat', 'deadlift', 'rdl']) expect(rule(p4('neck', 3), id).tmCapPct, id).toBeUndefined()
    for (const id of ['deadlift', 'rdl']) { expect(rule(p4('tennis_elbow', 1), id).tmCapPct, id).toBeUndefined(); expect(rule(p4('tennis_elbow', 1), id).short, id).toMatch(/Straps/) }
  })
  it('pctForWeek: `startWeek` verschiebt den Start des Aufbaus', () => {
    expect(pctForWeek({ pctOfFrozenTM: 0.7, weeklyStep: 0.05, startWeek: 4 }, 4)).toBe(0.7)
    expect(pctForWeek({ pctOfFrozenTM: 0.7, weeklyStep: 0.05, startWeek: 4 }, 6)).toBe(0.8)
    expect(pctForWeek({ pctOfFrozenTM: 0.7, weeklyStep: 0.05 }, 2)).toBe(0.75)
  })
})

describe('L12 (§0.2 Nr. 10): Doppelungen einmal — Dosis als Ganzes von der höheren Gesamt-Haltezeit, Platz im Bizeps-Block', () => {
  const bi = (over = {}) => th('biceps_lhb', 2, { side: 'right', ...over })
  const combined = (rehab, prefs) => buildCombinedPlan({ rehab, prefs, now: NOW })
  it('isometrische Außenrotation: einmal, im Bizeps-Block, mit der Dosis der Infraspinatus-Phase 2 (4 × 30 s statt 4 × 10 s)', () => {
    const r = combined([th('infraspinatus', 2), bi()])
    const er = r.plan.filter(i => i.dedupeKey === 'iso_er')
    expect(er).toHaveLength(1)
    const g = r.groups.find(x => x.items.some(i => i.dedupeKey === 'iso_er'))
    expect(g.protocol).toBe('biceps_lhb')
    expect(er[0].key).toBe('rehab_iso_er_ir.er')
    expect([er[0].sets, er[0].holdS]).toEqual([4, 30])
  })
  it('Gleichstand: der Bizeps-Wert gilt (Bizeps 4 × 20 s gespeichert, Infraspinatus Phase 1 4 × 20 s)', () => {
    const r = combined([th('infraspinatus', 1), th('biceps_lhb', 1)], { holdSec: { rehab_iso_er_ir: 20 } })
    const er = r.plan.find(i => i.dedupeKey === 'iso_er')
    expect(er.protocols).toEqual(expect.arrayContaining(['biceps_lhb', 'infraspinatus']))
    expect(er.key).toBe('rehab_iso_er_ir.er')
    expect(er.holdS).toBe(20)
  })
  it('Pendeln: Infraspinatus-Pendeln und optionales Bizeps-Pendeln erscheinen zusammen nur einmal', () => {
    const r = combined([th('infraspinatus', 1), th('biceps_lhb', 1)])
    const all = [...r.groups.flatMap(g => g.items), ...r.optional]
    expect(all.filter(i => i.dedupeKey === 'pendulum')).toHaveLength(1)
    expect(all.filter(i => i.id === 'rehab_pendulum')).toHaveLength(0)
  })
  it('Innenrotation gehört nur zum Bizeps-Block und bleibt', () => {
    const r = combined([th('infraspinatus', 1), th('biceps_lhb', 1)])
    expect(r.plan.map(i => i.key)).toContain('rehab_iso_er_ir.ir')
  })
})

describe('L13 (§0.2 Nr. 15): Tennisarm Phase 3 — Zughilfen bei allen Arbeitssätzen', () => {
  it('Text und Kurzregel nennen „alle Arbeitssätze“, nicht mehr „schwere Sätze“', () => {
    for (const id of ['deadlift', 'rdl']) {
      const r = rule(th('tennis_elbow', 3), id)
      expect(r.note).toBe('Zughilfen bei allen Arbeitssätzen, Aufwärmsätze ohne.')
      expect(r.short).toMatch(/alle(n)? Arbeitssätze/)
      expect(JSON.stringify(r)).not.toMatch(/schwer/)
    }
  })
})

describe('L14 (§0.2 Nr. 2): Startgewicht = Untergrenze, nur wo die Vorlage eines nennt', () => {
  it('Infraspinatus Phase 3: Seitlage-Außenrotation hat kein eigenes Startgewicht (Gewicht läuft aus Phase 2 weiter, erstes Mal 1 kg)', () => {
    const p3 = loadBlockPlan(th('infraspinatus', 3)).find(i => i.id === 'ifs_sidelying_er')
    expect(REHAB_PROTOCOLS.infraspinatus.loadBlock.itemsByPhase[3].find(i => i.id === 'ifs_sidelying_er').startKg).toBeUndefined() // Daten: keine eigene Zahl
    expect(p3.startKg).toBe(1) // Plan: gilt die Untergrenze aus Phase 2 („1–2 kg“), nicht 2
    expect(p3.stepKg).toBe(0.5)
    expect(loadBlockPlan(th('infraspinatus', 2)).find(i => i.id === 'ifs_sidelying_er').startKg).toBe(1)
  })
  it('Tennisarm: Phase 2 „1–2 kg“ → 1, Phase 3 „2–5 kg“ → 2; Schritt 0,5', () => {
    expect(loadBlockPlan(th('tennis_elbow', 2)).find(i => i.id === 'te_ecc_wrist').startKg).toBe(1)
    expect(loadBlockPlan(th('tennis_elbow', 3)).find(i => i.id === 'te_ecc_wrist').startKg).toBe(2)
  })
})

describe('L15 (Lesart strenger, Klärung health-coach): Rücken Phase 3/4.1 „Rudern nur am Gerät oder Kabel“', () => {
  it('Landmine-Rudern ist gesperrt, Gerät/Kabel-Rudern (cs_rows) bleibt', () => {
    for (const r of [th('lower_back', 3), p4('lower_back', 1)]) {
      expect(blocked(r).has('landmine_row')).toBe(true)
      expect(blocked(r).has('cs_rows')).toBe(false)
      expect(plan(2, r)).toContain('cs_rows')
    }
    expect(blocked(p4('lower_back', 2)).has('landmine_row')).toBe(false)
  })
})

describe('RT-M2: Haltezeit je Phase — nicht aus Phase 1 übernommen', () => {
  const hold = (phase, prefs) => buildPlan(th('infraspinatus', phase), prefs, null).find(i => i.id === 'ifs_iso_er')
  it('Phase 2 gibt 30 s, auch wenn aus Phase 1 20 s gemerkt sind', () => {
    expect(hold(2, null).holdS).toBe(30)
    expect(hold(2, { holdSec: { ifs_iso_er: 20 } }).holdS).toBe(30)
    expect(hold(2, { holdSec: { 'ifs_iso_er@1': 20 } }).holdS).toBe(30)
    expect(hold(1, null).holdS).toBe(20)
  })
  it('die gemerkte Haltezeit gilt je Phase (holdKey enthält die Phase)', () => {
    expect(hold(1, null).holdKey).toBe('ifs_iso_er@1')
    expect(hold(2, null).holdKey).toBe('ifs_iso_er@2')
  })
  it('die Bizepssehne behält ihren bisherigen Schlüssel (rehab_iso_biceps)', () => {
    expect(buildPlan(th('biceps_lhb', 1), null, null).find(i => i.id === 'rehab_iso_biceps').holdKey).toBe('rehab_iso_biceps')
  })
  it('K3: feste Dosis ohne Bereich in der Vorlage lässt sich nicht verstellen (Infraspinatus 20/30 s, Atmung 2 Min)', () => {
    expect(hold(1, { holdSec: { 'ifs_iso_er@1': 10 } }).holdS).toBe(20)
    expect(hold(1, null).holdRange).toEqual([20, 20])
    expect(buildPlan(th('lower_back', 1), null, null).find(i => i.id === 'lb_breathing').holdS).toBe(120)
    // Vorlage nennt einen Bereich: Handgelenkstreckung 30–45 s → verstellbar
    expect(buildPlan(th('tennis_elbow', 1), { holdSec: { 'te_iso_wrist@1': 40 } }, null).find(i => i.id === 'te_iso_wrist').holdS).toBe(40)
    expect(holdFor({ id: 'x', holdS: 30, holdRange: [30, 45] }, { holdSec: { x: 60 } })).toBe(45)
  })
})

describe('RT-M3: Y/T/W Infraspinatus Phase 3 — „2 Sätze x 8–10 je Position“', () => {
  it('2 Sätze, 8–10 Wiederholungen, je Position', () => {
    const y = loadBlockPlan(th('infraspinatus', 3)).find(i => i.id === 'ifs_ytw')
    expect([y.sets, y.reps, y.note]).toEqual([2, [8, 10], 'je Position · anfangs ohne Gewicht'])
  })
  it('alle Belastungsübungen Infraspinatus/Tennisarm gegen die Vorlage (Sätze × Wiederholungen/Haltezeit)', () => {
    const want = {
      infraspinatus: { 2: { ifs_band_er: [3, 12], ifs_sidelying_er: [3, 12] }, 3: { ifs_band_er_strong: [3, 12], ifs_sidelying_er: [3, 12], ifs_ytw: [2, 8], ifs_face_pulls: [3, 15] } },
      tennis_elbow: { 2: { te_ecc_wrist: [3, 15], te_hammer_rotation: [2, 15] }, 3: { te_ecc_wrist: [3, 12], te_sup_pron: [2, 12], te_hammer_hold: [3, null], te_reverse_curl: [2, 12] } },
    }
    for (const [pid, phases] of Object.entries(want)) for (const [ph, table] of Object.entries(phases)) {
      const got = Object.fromEntries(loadBlockPlan(th(pid, Number(ph))).map(i => [i.id, [i.sets, i.reps?.[0] ?? null]]))
      expect(got, `${pid} P${ph}`).toEqual(table)
    }
    // Nacken Phase 3: Y/T/W 3 Positionen × 2 Sätze
    expect(itemsOf('neck', 3).find(i => i.id === 'neck_ytw').sets).toBe(6)
  })
})

describe('RT-S1: TM-Freeze nur für ersetzte, gesperrte und lastreduzierte IDs — auch in Phase 1', () => {
  const frozen = (state, id) => rehabLogFields('gk', state, ex.find(e => e.id === id), NOW).tmFrozen === true
  it('Rücken Phase 1: Wadenheben, Face Pulls, Seitheben, Bench Press (unverändert/„nur schmerzfrei“) steigern normal', () => {
    const r = th('lower_back', 1)
    for (const id of ['wadenheben', 'face_pulls', 'seitheben', 'bench_press', 'pulldowns', 'incline_db_press']) expect(frozen(r, id), id).toBe(false)
    for (const id of ['squat', 'deadlift', 'rdl', 'barbell_rows', 'cable_crunch', 'dips', 'bulgarian_split_squat']) expect(frozen(r, id), id).toBe(true) // gesperrt/ersetzt
  })
  it('Nacken, Infraspinatus, Tennisarm Phase 1: Lastreduzierte und Gesperrte bleiben eingefroren, Unveränderte nicht', () => {
    expect(frozen(th('neck', 1), 'deadlift')).toBe(true) // 60 %
    expect(frozen(th('neck', 1), 'bench_press')).toBe(false)
    expect(frozen(th('infraspinatus', 1), 'bench_press')).toBe(true) // 70 %
    expect(frozen(th('infraspinatus', 1), 'wadenheben')).toBe(false)
    expect(frozen(th('tennis_elbow', 1), 'deadlift')).toBe(true)
    expect(frozen(th('tennis_elbow', 1), 'squat')).toBe(false)
  })
  it('Bizepssehne Phase 1 bleibt wie auf main: alles in frozenTMs festgehalten', () => {
    const b = th('biceps_lhb', 1)
    expect(isTmFrozen(b, 'face_pulls', NOW)).toBe(true)
    expect(isTmFrozen(b, 'bench_press', NOW)).toBe(true)
  })
})
