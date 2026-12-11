// Reha-Therapien Fix 2: RT2-S1 (Rücken-Abschluss), RT2-S2 (Regeltexte), RT2-K1/K4, B7, B9. (RT2-M1: rehabTmErhalt.test.js)
import { describe, it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import fs from 'node:fs'
import { buildCombinedPlan } from '../rehabCombine'
import { buildPlan } from '../rehabBlock'
import { rehabRule, phase4MinWeeks } from '../rehab'
import { REHAB_PROTOCOLS } from '../../data/rehabProtocols'
import { ExtraChips } from '../../components/RehabTodayCard'

const DAY = 86400000
const NOW = new Date(2026, 11, 11, 10, 0).getTime()
let n = 0
const th = (protocol, phase, over = {}) => ({
  active: true, protocol, phase, side: 'right', startedAt: NOW - 90 * DAY, phaseStartedAt: NOW - 3 * DAY, activatedAt: ++n, frozenTMs: {}, ...over,
})
const week = w => NOW - ((w - 1) * 7 + 1) * DAY
const src = p => fs.readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8')

describe('RT2-S1: Rücken schließt erst ab, wenn der Kreuzheben-Aufbau 100 % erreicht', () => {
  it('Mindestwoche 10 (70 % in Woche 4, +5 Pp je Woche); die anderen Therapien unverändert', () => {
    expect(phase4MinWeeks(REHAB_PROTOCOLS.lower_back)).toBe(10)
    expect(phase4MinWeeks(REHAB_PROTOCOLS.neck)).toBe(8)
    expect(rehabRule(th('lower_back', 4, { phaseStartedAt: week(4) }), 'deadlift', NOW).pct).toBe(0.7)
    expect(rehabRule(th('lower_back', 4, { phaseStartedAt: week(10) }), 'deadlift', NOW).pct).toBe(1)
  })
})

describe('RT2-S2: keine internen Begriffe im sichtbaren Regeltext', () => {
  const texts = []
  const walk = (v, path) => {
    if (typeof v === 'string') { if (/(^|\.)(short|note|text|hint|dose|chip|when)$/.test(path)) texts.push([path, v]); return }
    if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`)
  }
  walk(REHAB_PROTOCOLS, 'P')
  it('Texte gesammelt', () => expect(texts.length).toBeGreaterThan(200))
  it('kein „§“, „Lesart“, „Goblet“ in short/note/Kriterien/Hinweisen', () => {
    expect(texts.filter(([, v]) => /§|Lesart|Goblet/.test(v))).toEqual([])
  })
  it('Wortlaut der Tabellen: Rücken 4.1 „50 %“, Nacken P3 „70 %“, Tennisarm P3 „50 %“, Rücken P3 Rudern „50 %“', () => {
    const lb = REHAB_PROTOCOLS.lower_back.loadRules
    expect(lb['4.1'].bench_press.note).toBe('Gewichte 50 % des Standes vor der Reha.')
    expect(lb['3'].cs_rows.note).toBe('Rudern nur am Gerät oder Kabel, 50 %.')
    expect(lb['4.2'].front_squat.note).toBe('Frontkniebeuge 70 %.')
    expect(REHAB_PROTOCOLS.neck.loadRules['3'].deadlift.note).toBe('Kreuzheben, RDL 70 %.')
    expect(REHAB_PROTOCOLS.tennis_elbow.loadRules['3'].bizep_curls.note).toBe('Gewicht 50 %.')
  })
})

describe('B9: Hinweis „Körpergewicht“ entfällt, sobald der Aufbau 100 % erreicht', () => {
  it('Infraspinatus Phase 4: Dips bis Woche 5 mit Hinweis, ab Woche 6 ohne (Gewicht „KG + x“ folgt der Freigabe)', () => {
    const at = w => rehabRule(th('infraspinatus', 4, { phaseStartedAt: week(w) }), 'dips', NOW)
    expect(at(5).short).toBe('Körpergewicht')
    expect(at(5).why).toBeTruthy()
    for (const key of ['short', 'note', 'why']) expect(at(6)[key], key).toBeUndefined()
    expect(at(6).pct).toBe(1)
  })
  it('Tennisarm Phase 4: Klimmzüge ab Woche 10 ohne „ohne Zusatzgewicht“', () => {
    const at = w => rehabRule(th('tennis_elbow', 4, { phaseStartedAt: week(w) }), 'pull_ups', NOW)
    expect(at(9).short).toMatch(/ohne Zusatzgewicht/)
    expect(at(10).short).toBeUndefined()
    expect(at(10).why).toBeUndefined()
  })
})

describe('B7: „Heute länger, Kern vor Zeitlimit“ und die Zeile „Passt heute nicht in 15 Min“', () => {
  const html = combined => renderToStaticMarkup(<ExtraChips combined={combined} prefs={{}} today="2026-12-11" />)
  it('Nacken P3 + Tennisarm P1: Kern allein über 15 Min → overCap, die Karte zeigt den Hinweis', () => {
    const r = buildCombinedPlan({ rehab: [th('neck', 3), th('tennis_elbow', 1)], now: NOW })
    expect(r.overCap).toBe(true)
    expect(src('components/RehabTodayCard.jsx')).toMatch(/info\.combined\?\.overCap[^\n]*Heute länger, Kern vor Zeitlimit/)
  })
  it('„Passt heute nicht in 15 Min“ nur, wenn der Deckel etwas aus dem Pflichtteil genommen hat', () => {
    const cut = buildCombinedPlan({ rehab: [th('lower_back', 2), th('neck', 2)], now: NOW })
    expect(cut.cut).toBeGreaterThan(0)
    expect(html(cut)).toContain('Passt heute nicht in 15 Min · optional dazu')
    const bizepsInfra = buildCombinedPlan({ rehab: [th('biceps_lhb', 2), th('infraspinatus', 2)], now: NOW })
    expect(bizepsInfra.cut).toBe(0)
    expect(bizepsInfra.optional.length).toBeGreaterThan(0)
    expect(html(bizepsInfra)).not.toContain('Passt heute nicht')
    expect(html(bizepsInfra)).toContain('Optional dazu')
  })
})

describe('RT2-K1: Gleichstand der Dosis und Rückgängig-Sperre', () => {
  it('Bizepssehne + Infraspinatus, gleiche Gesamt-Haltezeit: die Dosis der Bizepssehne gilt (nicht „>=“)', () => {
    const prefs = { holdSec: { rehab_iso_er_ir: 20 } } // Bizeps 4 × 20 s = Infraspinatus 4 × 20 s
    const r = buildCombinedPlan({ rehab: [th('biceps_lhb', 1), th('infraspinatus', 1)], prefs, now: NOW })
    const er = r.groups.flatMap(g => g.items).find(i => i.dedupeKey === 'iso_er')
    expect(er.holdS).toBe(20)
    expect(er.holdKey).toBe('rehab_iso_er_ir')
    expect(er.effort).toBeNull()
  })
  it('„Rückgängig“ im Toast ist bei offener Einheit für „eine Phase zurück“ gesperrt', () => {
    expect(src('components/RehabCheck.jsx')).toMatch(/if \(openWorkout && toast\?\.undoType === 'phase'\) \{ show\(OPEN_SESSION_LINE\); return \}/)
  })
})

describe('RT2-K4 (Vorlage): Isometrik Nacken mit Anstrengung, Nacken 4.1 DB OHP wie Phase 3', () => {
  it('neck_isometric: 3–4/10', () => {
    expect([1, 2, 3].flatMap(ph => buildPlan(th('neck', ph), null, null)).find(i => i.id === 'neck_isometric').effort).toBe('3–4/10')
  })
  it('DB OHP: Phase 3 und 4.1 gleich (60 %, RIR mindestens 3)', () => {
    const r = REHAB_PROTOCOLS.neck.loadRules
    expect(r['4.1'].db_ohp).toMatchObject({ factor: 0.6, minRIR: 3 })
    expect(r['4.1'].db_ohp).toEqual(r['3'].db_ohp)
  })
})
