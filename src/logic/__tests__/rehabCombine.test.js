// Punkt 4: täglicher Block mit zwei Therapien — Gruppen nacheinander, Doppeltes einmal, Deckel ca. 15 Min nach der
// Kürzungsregel §0.1 der Vorlage; Belastungsblöcke zweier Therapien um 24 h versetzt. Reine Logik.
import { describe, it, expect } from 'vitest'
import { buildPlan, blockDurationS, dailyBlockDef } from '../rehabBlock'
import {
  buildCombinedPlan, orderTherapies, lastPainByTherapy, isDailyDue, warmupBlocks, CAP_S,
} from '../rehabCombine'
import { loadBlockDef, loadBlockSchedule, nextLoadBlock, loadBlockPlan, HOUR_MS, eccentricSuggestion } from '../rehabLoad'
import { REHAB_PROTOCOLS } from '../../data/rehabProtocols'

const NOW = new Date(2026, 11, 11, 10, 0).getTime()
const DAY = 24 * HOUR_MS
let seq = 0
const th = (protocol, phase, over = {}) => ({
  active: true, protocol, phase, side: 'right', startedAt: NOW - 40 * DAY, phaseStartedAt: NOW - 3 * DAY, activatedAt: ++seq, ...over,
})
const keys = r => r.plan.map(i => i.key)
const allKeys = r => [...r.groups.flatMap(g => g.items), ...r.optional].map(i => i.key).sort()
const single = (protocol, phase) => buildPlan(th(protocol, phase), null, null)

describe('Kürzungsregel §0.1 (Deckel 15 Min)', () => {
  it('Beispiel Nacken P2 + Rücken P2: Summe 15 Min überschritten → Dehnungen von B (hinten), dann von A, jeweils von der letzten Übung nach vorn; nichts gelöscht', () => {
    // A = Nacken (früher aktiviert, gleiche Phase, kein Schmerzwert), B = Rücken
    const neck = th('neck', 2), back = th('lower_back', 2)
    const whole = buildCombinedPlan({ rehab: [neck, back], capS: 1e9, now: NOW }).totalS
    expect(whole).toBeGreaterThan(CAP_S) // ohne Regel läge der Block über 15 Min
    const r = buildCombinedPlan({ rehab: [neck, back], now: NOW })
    expect(r.order).toEqual(['neck', 'lower_back'])
    expect(r.optional.map(i => i.key)).toEqual(['lb_piriformis', 'lb_hip_flexor', 'lb_childs_pose', 'neck_chest_door'])
    expect(r.totalS).toBeLessThanOrEqual(CAP_S)
    // nichts gelöscht: Pflicht + optional = beide Blöcke vollständig
    expect(allKeys(r)).toEqual([...single('neck', 2), ...single('lower_back', 2)].map(i => i.key).sort())
    expect(r.overCap).toBe(false)
  })

  it('Keine Kürzung der Dosis: Sätze, Haltezeiten und Wiederholungen jeder Übung bleiben wie im Einzelblock', () => {
    const r = buildCombinedPlan({ rehab: [th('neck', 2), th('lower_back', 2)], now: NOW })
    const solo = Object.fromEntries([...single('neck', 2), ...single('lower_back', 2)].map(i => [i.key, i]))
    for (const it of [...r.groups.flatMap(g => g.items), ...r.optional]) {
      const s0 = solo[it.key]
      expect([it.sets, it.holdS ?? null, it.reps ?? null, it.restS, it.repHoldS ?? null], it.key).toEqual([s0.sets, s0.holdS ?? null, s0.reps ?? null, s0.restS, s0.repHoldS ?? null])
    }
  })

  it('Reihenfolge, in der Übungen optional werden: Dehnung B → Dehnung A → Mobilisation B → Mobilisation A (enger Deckel)', () => {
    // Einstufung allein nach der Spalte „Art“ (§0.2 Nr. 3): Kindshaltung = Dehnung, Katze-Kuh/Rotation = Mobilisation
    const FULL = [
      'lb_piriformis', 'lb_hip_flexor', 'lb_childs_pose', // Dehnungen B, von hinten
      'neck_chest_door', 'neck_head_forward', // Dehnungen A, von hinten (Seitneigung und Levator sind Kern)
      'lb_rotation_lying', 'lb_cat_cow', // Mobilisation B, von hinten
      'neck_tspine_open', // Mobilisation A
    ]
    const rehab = () => [th('neck', 2), th('lower_back', 2)]
    const tight = buildCombinedPlan({ rehab: rehab(), capS: 600, now: NOW })
    expect(tight.optional.map(i => i.key)).toEqual(FULL)
    expect(tight.totalS).toBeLessThanOrEqual(600)
    // mittlerer Deckel: genau so viele wie nötig, in derselben Reihenfolge (Präfix), nicht eine mehr
    const mid = buildCombinedPlan({ rehab: rehab(), capS: 800, now: NOW })
    expect(mid.optional.map(i => i.key)).toEqual(FULL.slice(0, mid.optional.length))
    expect(mid.optional.length).toBeGreaterThanOrEqual(4)
    expect(mid.totalS).toBeLessThanOrEqual(800)
    expect(blockDurationS([...mid.plan, mid.optional.at(-1)], { switchS: 12 })).toBeGreaterThan(800)
    // Kern allein über dem Deckel: alles Kürzbare ist optional, es bleibt über der Grenze
    const none = buildCombinedPlan({ rehab: rehab(), capS: 8 * 60, now: NOW })
    expect(none.optional.map(i => i.key)).toEqual(FULL)
    expect(none.overCap).toBe(true)
  })

  it('Kern-Übungen bleiben immer, auch über 15 Min (Hinweis overCap): Nacken P3 (alles Kern) + Tennisarm P1', () => {
    const r = buildCombinedPlan({ rehab: [th('neck', 3), th('tennis_elbow', 1)], now: NOW })
    expect(r.totalS).toBeGreaterThan(CAP_S)
    expect(r.overCap).toBe(true)
    expect(r.optional.map(i => i.key)).toEqual(['te_stretch_ext']) // einzige Dehnung; Kern (Isometrie) bleibt
    expect(keys(r)).toContain('te_iso_wrist')
    for (const k of ['neck_head_lift', 'neck_isometric', 'neck_wall_angels', 'neck_band_row', 'neck_ytw']) expect(keys(r)).toContain(k)
  })

  it('L1 (§0.1 (d), §0.2 Nr. 3): es gilt allein die Spalte „Art“ — die Regel „erste zwei Übungen = Kern“ entfällt', () => {
    const r = buildCombinedPlan({ rehab: [th('neck', 2), th('lower_back', 2)], capS: 60, now: NOW }) // Deckel absurd eng
    const stay = r.groups.flatMap(g => g.items).map(i => i.key)
    // Kern bleibt: Seitneigung, Levator (Nacken P2, ausdrücklich Kern), Chin Tuck liegend; Gesäßbrücke und Bird-Dog (Rücken P2)
    expect(stay.sort()).toEqual(['lb_bird_dog_half', 'lb_bridge_small', 'neck_chin_tuck_lying', 'neck_levator', 'neck_side_bend'])
    // Katze-Kuh und Kindshaltung (Rücken P2) sind optional-fähig
    expect(r.optional.map(i => i.key)).toEqual(expect.arrayContaining(['lb_cat_cow', 'lb_childs_pose']))
    // Rücken P1 + Nacken P1: Kopfdrehen (Mobilisation) und Knie zur Brust (Dehnung) werden optional, Kern bleibt
    const p1 = buildCombinedPlan({ rehab: [th('lower_back', 1), th('neck', 1)], capS: 60, now: NOW })
    expect(p1.optional.map(i => i.key)).toEqual(expect.arrayContaining(['lb_knee_chest', 'neck_head_turn', 'neck_shoulder_circles']))
    expect(p1.groups.flatMap(g => g.items).map(i => i.key).sort()).toEqual(['lb_breathing', 'lb_pelvic_tilt', 'neck_chin_tuck', 'neck_scap_back_down'])
  })

  it('Gewählte „optional dazu“-Übungen hängen am Ende an, die Gesamtzeit steigt mit', () => {
    const base = buildCombinedPlan({ rehab: [th('neck', 2), th('lower_back', 2)], now: NOW })
    const more = buildCombinedPlan({ rehab: [th('neck', 2), th('lower_back', 2)], extraKeys: ['lb_hip_flexor'], now: NOW })
    expect(keys(more).at(-1)).toBe('lb_hip_flexor')
    expect(more.chosen.map(i => i.key)).toEqual(['lb_hip_flexor'])
    expect(more.totalWithExtrasS).toBeGreaterThan(base.totalS)
    expect(more.totalS).toBe(base.totalS) // Pflichtteil unverändert
  })

  it('Mit nur einer Therapie gibt es keinen Deckel; der Plan entspricht dem bisherigen Einzelblock (Bizepssehne unverändert)', () => {
    const r = buildCombinedPlan({ rehab: th('biceps_lhb', 1), now: NOW })
    expect(r.capped).toBe(false)
    expect(r.optional).toEqual([])
    expect(keys(r)).toEqual(buildPlan(th('biceps_lhb', 1), null, null).map(i => i.key))
    // auch eine lange einzelne Therapie wird nicht gekürzt
    const nk3 = buildCombinedPlan({ rehab: th('neck', 3), now: NOW })
    expect(nk3.optional).toEqual([])
    expect(nk3.capped).toBe(false)
    expect(buildCombinedPlan({ rehab: th('lower_back', 2), now: NOW }).optional).toEqual([])
  })

  it('Wärme, Kühlen und Gehen laufen nebenbei und zählen nie zur Zeit', () => {
    const r = buildCombinedPlan({ rehab: [th('lower_back', 1), th('neck', 1)], now: NOW })
    expect(r.aside.map(a => a.kind).sort()).toEqual(['walk', 'walk', 'warm', 'warm'])
    expect(r.plan.some(i => /walk|heat/.test(i.key))).toBe(false)
    const sumPlan = blockDurationS(r.plan, { switchS: 12 })
    expect(r.totalS).toBe(sumPlan)
  })

  it('Seiten: „je Seite“ rechnet beide Seiten; „betroffene Seite“ bei „beide“ ebenfalls', () => {
    const rot = side => buildCombinedPlan({ rehab: th('lower_back', 2), now: NOW }).groups[0].items.find(i => i.key === 'lb_rotation_lying')
    expect(rot().sideMult).toBe(2)
    const iso = s => buildCombinedPlan({ rehab: th('infraspinatus', 1, { side: s }), now: NOW }).groups[0].items[0]
    expect(iso('right').sideMult).toBeUndefined()
    expect(iso('both').sideMult).toBe(2)
    const t1 = buildCombinedPlan({ rehab: th('infraspinatus', 1, { side: 'right' }), now: NOW }).totalS
    const t2 = buildCombinedPlan({ rehab: th('infraspinatus', 1, { side: 'both' }), now: NOW }).totalS
    expect(t2).toBeGreaterThan(t1 * 1.5)
  })
})

describe('Doppeltes nur einmal (Sonderfall Bizepssehne + Infraspinatus)', () => {
  it.each([[['biceps_lhb', 'infraspinatus']], [['infraspinatus', 'biceps_lhb']]])('Außenrotation isometrisch erscheint einmal, mit der längeren Dosis: %s', order => {
    const rehab = order.map(p => th(p, 1))
    const r = buildCombinedPlan({ rehab, now: NOW })
    const flat = r.groups.flatMap(g => g.items)
    const er = flat.filter(i => i.dedupeKey === 'iso_er')
    expect(er).toHaveLength(1)
    expect(er[0]).toMatchObject({ key: 'rehab_iso_er_ir.er', forBoth: true, sets: 4 })
    expect(er[0].holdS).toBe(20) // Infraspinatus 20 s > Bizeps-Start 10 s
    expect(er[0].protocols.sort()).toEqual(['biceps_lhb', 'infraspinatus'])
    // Bizeps-Rotation ersetzt die Infraspinatus-Rotation: deren eigener Eintrag ist weg, die Innenrotation bleibt
    expect(flat.some(i => i.key === 'ifs_iso_er')).toBe(false)
    expect(flat.some(i => i.key === 'rehab_iso_er_ir.ir')).toBe(true)
    // und sie zählt einmal
    expect(blockDurationS(flat, { switchS: 12 })).toBe(r.totalS)
  })

  it('ohne zweite Therapie keine Doppelung und kein „für beide“', () => {
    const r = buildCombinedPlan({ rehab: th('biceps_lhb', 1), now: NOW })
    expect(r.groups.flatMap(g => g.items).some(i => i.forBoth)).toBe(false)
  })
})

describe('Reihenfolge der Gruppen, Rhythmus, Aufwärmen', () => {
  it('höherer Schmerzwert zuerst; sonst niedrigere Phase; sonst zuerst aktiviert', () => {
    const a = th('lower_back', 2), b = th('neck', 1), c = th('infraspinatus', 1)
    expect(orderTherapies([a, b], { lower_back: 5, neck: 2 }).map(x => x.protocol)).toEqual(['lower_back', 'neck'])
    expect(orderTherapies([a, b], { lower_back: 2, neck: 5 }).map(x => x.protocol)).toEqual(['neck', 'lower_back'])
    expect(orderTherapies([a, b], {}).map(x => x.protocol)).toEqual(['neck', 'lower_back']) // niedrigere Phase
    expect(orderTherapies([b, c], {}).map(x => x.protocol)).toEqual(['neck', 'infraspinatus']) // gleiche Phase: zuerst aktiviert (b < c)
    expect(orderTherapies([c, b], {}).map(x => x.protocol)).toEqual(['neck', 'infraspinatus'])
    expect(buildCombinedPlan({ rehab: [a, b], pain: { lower_back: 6, neck: 1 }, now: NOW }).order).toEqual(['lower_back', 'neck'])
  })

  it('letzter Schmerzwert je Therapie aus den Reha-Logs (neue painBy, alte painDuring = Bizepssehne)', () => {
    const logs = [
      { block: 'daily', date: '2026-12-08', finishedAt: 1, painDuring: 4 },
      { block: 'daily', date: '2026-12-10', finishedAt: 3, painBy: { lower_back: 2, neck: 5 }, therapies: ['lower_back', 'neck'] },
      { block: 'load', date: '2026-12-09', finishedAt: 2, protocol: 'infraspinatus', painDuring: 3 },
    ]
    expect(lastPainByTherapy(logs)).toEqual({ lower_back: 2, neck: 5, infraspinatus: 3, biceps_lhb: 4 })
  })

  it('Nacken Phase 3: „jeden 2. Tag“ — heute nur fällig, wenn der letzte Durchgang ≥ 2 Tage her ist', () => {
    const nk = th('neck', 3)
    const log = date => ({ block: 'daily', date, therapies: ['neck'], items: [] })
    expect(isDailyDue(nk, [log('2026-12-10')], NOW)).toBe(false)
    expect(isDailyDue(nk, [log('2026-12-09')], NOW)).toBe(true)
    expect(isDailyDue(nk, [], NOW)).toBe(true)
    expect(isDailyDue(th('lower_back', 3), [log('2026-12-10')], NOW)).toBe(true) // Rücken Phase 3: täglich
    expect(buildCombinedPlan({ rehab: nk, logs: [log('2026-12-10')], now: NOW }).groups).toEqual([])
  })

  it('Phase 4: Nacken ohne Tagesblock („Heute kein Kurzblock“), Rücken mit 5 Min Mobilität; Phase-3-Block läuft als Aufwärmer', () => {
    const nk4 = th('neck', 4), lb4 = th('lower_back', 4)
    expect(dailyBlockDef(nk4, NOW)).toBeNull()
    expect(buildCombinedPlan({ rehab: nk4, now: NOW }).groups).toEqual([])
    const r = buildCombinedPlan({ rehab: lb4, now: NOW })
    expect(keys(r)).toEqual(['lb_cat_cow', 'lb_hip_flexor', 'lb_rotation_lying'])
    const w = warmupBlocks([nk4, lb4], null, NOW)
    expect(w.map(x => x.protocol)).toEqual(['neck', 'lower_back'])
    expect(w[0].items.map(i => i.key)).toEqual(REHAB_PROTOCOLS.neck.dailyBlock[3].items.map(i => i.id))
    expect(warmupBlocks(th('neck', 3), null, NOW)).toEqual([])
  })

  it('Rücken/Nacken/Infraspinatus/Tennisarm: kein Kurzblock-Eintrag fehlt (Phase 1–3 haben eine Tabelle)', () => {
    for (const [p, phases] of [['lower_back', [1, 2, 3]], ['neck', [1, 2, 3]], ['infraspinatus', [1, 2]], ['tennis_elbow', [1, 2]]]) {
      for (const ph of phases) expect(dailyBlockDef(th(p, ph), NOW), `${p} P${ph}`).toBeTruthy()
    }
    expect(dailyBlockDef(th('infraspinatus', 3), NOW)).toBeNull() // Phase 3 „statt Tagesblock“ → Belastungsblock
    expect(dailyBlockDef(th('tennis_elbow', 3), NOW)).toBeNull()
  })
})

describe('Belastungsblöcke zweier Therapien: nie am selben Tag, um 24 h versetzt', () => {
  const infra = th('infraspinatus', 2), tennis = th('tennis_elbow', 2)
  const log = (protocol, at) => ({ block: 'load', protocol, date: '2026-12-01', finishedAt: at, items: [] })

  it('Definitionen: Infraspinatus und Tennisarm Phase 2 und 3, 48 h; Bizepssehne nur Phase 2; Rücken/Nacken keiner', () => {
    expect(loadBlockDef(th('infraspinatus', 3))).toBeTruthy()
    expect(loadBlockDef(th('tennis_elbow', 3))).toBeTruthy()
    expect(loadBlockDef(th('infraspinatus', 1))).toBeNull()
    expect(loadBlockDef(th('infraspinatus', 4))).toBeNull()
    expect(loadBlockDef(th('biceps_lhb', 3))).toBeNull()
    expect(loadBlockDef(th('biceps_lhb', 2))).toBeTruthy()
    expect(loadBlockDef(th('lower_back', 2))).toBeNull()
    expect(loadBlockDef(th('infraspinatus', 2)).intervalHours).toBe(48)
    expect(loadBlockPlan(th('infraspinatus', 3)).map(i => i.id)).toEqual(['ifs_band_er_strong', 'ifs_sidelying_er', 'ifs_ytw', 'ifs_face_pulls'])
    expect(loadBlockPlan(th('tennis_elbow', 2)).map(i => i.id)).toEqual(['te_ecc_wrist', 'te_hammer_rotation'])
  })

  it('beide nie gemacht: der erste ist sofort fällig, der zweite erst 24 h später', () => {
    const s = loadBlockSchedule([infra, tennis], [], NOW)
    expect(s.map(x => x.protocol)).toEqual(['infraspinatus', 'tennis_elbow']) // zuerst aktiviert
    expect(s[0]).toMatchObject({ due: true, dueAt: null, shifted: false })
    expect(s[1]).toMatchObject({ due: false, dueAt: NOW + DAY, shifted: true })
    const { next, after } = nextLoadBlock(s)
    expect(next.protocol).toBe('infraspinatus')
    expect(after.protocol).toBe('tennis_elbow')
  })

  it('beide am selben Tag gemacht: Fälligkeit +48 h für den ersten, +72 h für den zweiten', () => {
    const t0 = NOW - 6 * HOUR_MS
    const s = loadBlockSchedule([infra, tennis], [log('infraspinatus', t0), log('tennis_elbow', t0)], NOW)
    expect(s[0].dueAt).toBe(t0 + 48 * HOUR_MS)
    expect(s[1].dueAt).toBe(t0 + 72 * HOUR_MS)
    expect(s.map(x => x.due)).toEqual([false, false])
  })

  it('einer heute gemacht, der andere wäre heute fällig: der andere wartet bis ≥ 24 h danach', () => {
    const doneNow = NOW - 2 * HOUR_MS
    const s = loadBlockSchedule([infra, tennis], [log('infraspinatus', doneNow), log('tennis_elbow', NOW - 49 * HOUR_MS)], NOW)
    const t = s.find(x => x.protocol === 'tennis_elbow')
    expect(t.dueAt).toBeGreaterThanOrEqual(doneNow + DAY)
    expect(t.due).toBe(false)
    expect(t.shifted).toBe(true)
  })

  it('Eigenschaft: bei jeder Kombination von Stand und Zeit liegen die Fälligkeiten ≥ 24 h auseinander und ≥ 24 h nach der letzten Durchführung des anderen', () => {
    let x = 12345
    const rnd = () => (x = (x * 1103515245 + 12345) % 2147483648) / 2147483648
    for (let i = 0; i < 300; i++) {
      const la = rnd() < 0.2 ? null : NOW - Math.floor(rnd() * 100) * HOUR_MS
      const lb = rnd() < 0.2 ? null : NOW - Math.floor(rnd() * 100) * HOUR_MS
      const logs = [la != null && log('infraspinatus', la), lb != null && log('tennis_elbow', lb)].filter(Boolean)
      const s = loadBlockSchedule([infra, tennis], logs, NOW)
      const at = e => e.dueAt ?? NOW
      expect(Math.abs(at(s[1]) - at(s[0]))).toBeGreaterThanOrEqual(DAY)
      for (const e of s) {
        const other = e.protocol === 'infraspinatus' ? lb : la
        if (other != null) expect(at(e)).toBeGreaterThanOrEqual(other + DAY)
      }
    }
  })

  it('mit nur einer Therapie wie bisher: letzte Durchführung + 48 h, nichts verschoben', () => {
    const t0 = NOW - 10 * HOUR_MS
    const s = loadBlockSchedule([infra], [log('infraspinatus', t0)], NOW)
    expect(s).toEqual([{ protocol: 'infraspinatus', lastAt: t0, shifted: false, dueAt: t0 + 48 * HOUR_MS, due: false }])
    // Bizepssehne: Alt-Logs ohne `protocol` gehören ihr
    const bic = loadBlockSchedule([th('biceps_lhb', 2)], [{ block: 'load', date: '2026-12-01', finishedAt: t0, items: [] }], NOW)
    expect(bic[0].dueAt).toBe(t0 + 48 * HOUR_MS)
    expect(loadBlockSchedule([th('lower_back', 2)], [], NOW)).toEqual([])
  })

  it('Gewichtsfeld auch für Seitlage-Außenrotation / Exzentrische Handgelenkstreckung (Vorschlag +0,5 kg nach einer Woche ohne Schmerz über 3)', () => {
    const wl = (id, kg, daysAgo, pain = 1) => ({
      block: 'load', protocol: 'infraspinatus', date: new Date(NOW - daysAgo * DAY).toISOString().slice(0, 10), finishedAt: NOW - daysAgo * DAY, painDuring: pain,
      items: [{ id, doneSets: 3, weightKg: kg }],
    })
    const logs = [wl('ifs_sidelying_er', 2, 9), wl('ifs_sidelying_er', 2, 7), wl('ifs_sidelying_er', 2, 2)]
    const sug = eccentricSuggestion(logs, NOW, { id: 'ifs_sidelying_er', stepKg: 0.5 })
    expect(sug).toMatchObject({ lastKg: 2, suggestedKg: 2.5, increased: true })
    // Schmerz über 3 → bleibt
    const bad = eccentricSuggestion([...logs.slice(0, 2), wl('ifs_sidelying_er', 2, 2, 5)], NOW, { id: 'ifs_sidelying_er', stepKg: 0.5 })
    expect(bad.increased).toBe(false)
    // die Exzentrischen Curls der Bizepssehne werden von dieser ID nicht berührt
    expect(eccentricSuggestion(logs, NOW, { id: 'rehab_eccentric_curl' }).lastKg).toBeNull()
  })
})
