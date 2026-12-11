process.env.TZ = 'Europe/Berlin'
// Fix 1 (PR #12): Soll RT-S1–S4, Kann RT-K1/K3/K4 und die Bugs B1–B6 (Teil Oberfläche/Logik) sowie das Gewichtsfeld im Belastungsblock.
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import fs from 'node:fs'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { db, EXERCISES_SEED } from '../../db/database'
import { resetFakeDb } from './fakeDb'
import { loadBlockPlan, loadWeightSetup, HOUR_MS } from '../rehabLoad'
import { initItems, toggleItem, stepWeight, buildLoadRun } from '../rehabLoadRun'
import LoadBlockView from '../../components/LoadBlockView'
import { SuggestionBannerView, GkPainCardView } from '../../components/RehabCheck'
import { painTriggers, recordGkPainBy, morningParts, morningPoll } from '../rehabCheck'
import { rehabRule, effectiveRule, rehabSwitchState, snapshotFrozenTMs } from '../rehab'
import { viewOf } from '../rehabState'
import { buildPlan, setSubline, setSideInfo } from '../rehabBlock'
import { buildCombinedPlan } from '../rehabCombine'
import { buildSegments } from '../rehabPlayer'
import { ruleLine, adjustedSheet, activeStatus, OPEN_SESSION_LINE } from '../rehabTherapyUi'
import { criteriaHeading } from '../rehabPhaseUi'
import { PhaseView } from '../../components/RehabPhase'

vi.mock('../../db/database', async importOriginal => (await import('./fakeDb')).mockDatabase(importOriginal))
beforeEach(() => resetFakeDb(db))
const src = f => fs.readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8')

const at = (y, m, d, h = 10, min = 0) => new Date(y, m - 1, d, h, min).getTime()
const NOW = at(2026, 12, 11, 10)
const reha = (protocol, phase, over = {}) => ({
  active: true, protocol, phase, side: 'right', startedAt: at(2026, 11, 20), phaseStartedAt: at(2026, 12, 1), frozenTMs: {}, ...over,
})

describe('Gewichtsfeld im Belastungsblock der neuen Übungen (Seitlage-Außenrotation, Exzentrische Handgelenkstreckung)', () => {
  const CASES = [
    ['infraspinatus', 2, 'ifs_sidelying_er', 1], ['infraspinatus', 3, 'ifs_sidelying_er', 1],
    ['tennis_elbow', 2, 'te_ecc_wrist', 1], ['tennis_elbow', 3, 'te_ecc_wrist', 2],
  ]
  it.each(CASES)('%s Phase %i: genau ein Gewichtsfeld an %s, Start %s kg, Schritt 0,5 kg (Vorlage)', (pid, phase, id, start) => {
    const plan = loadBlockPlan(reha(pid, phase))
    expect(plan.filter(p => p.weight).map(p => p.id)).toEqual([id])
    const w = loadWeightSetup(plan, [], NOW, 3)
    expect([w.id, w.startKg, w.stepKg]).toEqual([id, start, 0.5])
    expect(w.suggestion.suggestedKg).toBeNull() // erstes Mal: Feld leer, Platzhalter „ca. n kg“
    expect(stepWeight(null, 1, w.startKg, w.stepKg)).toBe(start)
    expect(stepWeight(start, 1, w.startKg, w.stepKg)).toBe(start + 0.5)
    expect(stepWeight(start, -1, w.startKg, w.stepKg)).toBe(start - 0.5)
  })

  it('Ansicht: Gewichtsfeld mit Platzhalter „ca. 1 kg“, −/+ in 0,5-kg-Schritten, Hilfszeile; nur die Gewichtsübung hat es', () => {
    const rehab = reha('infraspinatus', 2)
    const plan = loadBlockPlan(rehab)
    const w = loadWeightSetup(plan, [], NOW, 3)
    const html = renderToStaticMarkup(
      <LoadBlockView rehab={rehab} plan={plan} items={initItems(plan)} header="h" early={false} guideId={null}
        weightKg={null} suggestion={w.suggestion} startKg={w.startKg} stepKg={w.stepKg}
        onBack={() => {}} onGuide={() => {}} onToggle={() => {}} onToggleSet={() => {}} onStep={() => {}} onAdopt={() => {}} onFinish={() => {}} />,
    )
    expect(html.match(/data-testid="reha-weight"/g)).toHaveLength(1)
    expect(html).toMatch(/ca\. 1 kg/)
    expect(html).toContain('Gewicht 0,5 kg weniger')
    expect(html).toContain('Gewicht 0,5 kg mehr')
    expect(html).toContain('Erstes Mal. Start mit etwa 1 kg')
    // die Seitlage-Außenrotation ist aufgeklappt (Gewichtsfeld), das Band nicht
    expect(html).toMatch(/reha-load-item-ifs_sidelying_er[\s\S]*Satz 1/)
  })

  it('das Gewicht wird im Log gespeichert (nur mit erledigtem Satz) und speist den Vorschlag: +0,5 kg nach einer Woche ohne Schmerz über 3', () => {
    const rehab = reha('tennis_elbow', 2)
    const plan = loadBlockPlan(rehab)
    let items = toggleItem(initItems(plan), 'te_ecc_wrist')
    const wid = 'te_ecc_wrist'
    const run = buildLoadRun({ items, weightKg: 1.5, date: '2026-12-01', phase: 2, side: 'right', startedAt: at(2026, 12, 1) - 1000, now: at(2026, 12, 1), protocol: 'tennis_elbow', weightIds: [wid] })
    expect(run.items.find(i => i.id === wid)).toMatchObject({ status: 'done', weightKg: 1.5 })
    expect(run.items.filter(i => 'weightKg' in i)).toHaveLength(1)
    // ohne weightIds (alter Stand) ginge das Gewicht verloren — der Container reicht sie jetzt durch
    const lost = buildLoadRun({ items, weightKg: 1.5, date: '2026-12-01', phase: 2, side: 'right', now: at(2026, 12, 1), protocol: 'tennis_elbow' })
    expect(lost.items.some(i => 'weightKg' in i)).toBe(false)
    // eine Woche später, Schmerz 2: Vorschlag 2 kg
    const logs = [{ ...run, painDuring: 2, protocol: 'tennis_elbow' }]
    const w = loadWeightSetup(plan, logs, at(2026, 12, 9), 3)
    expect([w.suggestion.lastKg, w.suggestion.suggestedKg, w.suggestion.increased]).toEqual([1.5, 2, true])
    expect(loadWeightSetup(plan, logs, at(2026, 12, 3), 3).suggestion.suggestedKg).toBe(1.5)
  })

  it('Bizepssehne bleibt: Exzentrische Curls, Start 5 kg, Schritt 1 kg', () => {
    const plan = loadBlockPlan(reha('biceps_lhb', 2))
    const w = loadWeightSetup(plan, [], NOW, 3)
    expect([w.id, w.startKg, w.stepKg]).toEqual(['rehab_eccentric_curl', 5, 1])
    expect(HOUR_MS).toBe(3_600_000)
  })
})

const ex = EXERCISES_SEED.map(e => ({ ...e, trainingMax: 100 }))
const th = (protocol, phase, over = {}) => ({ ...reha(protocol, phase), activatedAt: NOW, frozenTMs: snapshotFrozenTMs(ex, protocol), ...over })

describe('RT-S2: „Eine Phase zurück“ bei offener Einheit — Knopf sichtbar gesperrt, mit dem Hinweis der Spec', () => {
  const named = { title: 'Rücken: eine Phase zurück?', text: 'Schmerz 5 von 10 beim Kurzblock, erlaubt sind 3. Vorschlag: 2–3 Tage zurück in Phase 1.', primary: { choice: 'phase', label: 'Übernehmen' }, secondary: null, ignore: { choice: 'ignore', label: 'Ignorieren' } }
  const biceps = { title: 'Eine Stufe zurück?', text: 't', primary: { choice: 'load', label: 'Übernehmen' }, secondary: { choice: 'phase', label: 'Stattdessen: eine Phase zurück' }, ignore: { choice: 'ignore', label: 'Ignorieren' } }
  it('benannte Therapie: „Übernehmen“ ist aria-disabled, die Zeile steht darunter; „Ignorieren“ bleibt frei', () => {
    const h = renderToStaticMarkup(<SuggestionBannerView view={named} phaseLocked />)
    expect(h).toMatch(/aria-disabled="true"[^>]*>Übernehmen/)
    expect(h).toContain(OPEN_SESSION_LINE)
    expect(h).toContain('Während der Einheit nicht änderbar. Erst abschließen oder verwerfen.')
    expect(h).not.toMatch(/aria-disabled="true"[^>]*>Ignorieren/)
  })
  it('Bizepssehne allein: nur „Stattdessen: eine Phase zurück“ ist gesperrt, „Übernehmen“ (Last −10 %) geht weiter', () => {
    const h = renderToStaticMarkup(<SuggestionBannerView view={biceps} phaseLocked />)
    expect(h).toMatch(/aria-disabled="true"[^>]*>Stattdessen/)
    expect(h).not.toMatch(/aria-disabled="true"[^>]*>Übernehmen/)
    expect(h).toContain(OPEN_SESSION_LINE)
  })
  it('ohne offene Einheit: keine Sperre, keine Zeile', () => {
    const h = renderToStaticMarkup(<SuggestionBannerView view={named} />)
    expect(h).not.toContain('aria-disabled')
    expect(h).not.toContain(OPEN_SESSION_LINE)
  })
  it('Verdrahtung: Hook liest die offene Einheit live, sperrt „phase“ ohne Fehlerausgabe, Dashboard reicht phaseLocked durch', () => {
    const comp = src('components/RehabCheck.jsx')
    expect(comp).toMatch(/hasOpenWorkout\(\)/)
    expect(comp).toMatch(/if \(choice === 'phase' && openWorkout\) return/)
    expect(src('screens/Dashboard.jsx')).toMatch(/phaseLocked=\{rehabCheck\.phaseLocked\}/)
  })
})

describe('RT-K4: Schalter-Zeile und Aktionen prüfen dieselbe „offene Einheit“', () => {
  it('Zeile: jede offene Einheit sperrt (nicht nur der aktuelle Platz), Aktionen wie bisher über hasOpenWorkout', () => {
    const sw = src('components/RehabSwitch.jsx')
    expect(sw).toMatch(/useLiveQuery\(\(\) => hasOpenWorkout\(\)/)
    expect(sw).toMatch(/const hasOpenSession = !!activeLog \|\| anyOpen === true/)
    expect(sw).toMatch(/hasActiveLog: hasOpenSession/)
    expect(rehabSwitchState({ ready: true, program: 'gk', rehab: { active: true }, hasActiveLog: true }).lock).toBe('session')
  })
})

describe('RT-S4: Schmerz nach der Ganzkörper-Einheit je Körperstelle — jeder Wert wirkt nur auf seine Therapie', () => {
  const back = th('lower_back', 2), elbow = th('tennis_elbow', 1)
  const marker = { protocol: 'lower_back', phase: 2, therapies: [{ protocol: 'lower_back', phase: 2 }, { protocol: 'tennis_elbow', phase: 1 }] }
  const wlog = (over = {}) => ({ id: 1, completed: true, endedAt: at(2026, 12, 10, 19), rehab: marker, exercises: [], ...over })
  const trig = (rehab, logs) => painTriggers({ rehab, workoutLogs: logs, rehabLogs: [], check: null, multi: true })
  it('Ellenbogen 5, Rücken 1: nur der Tennisarm löst einen Vorschlag aus, der Rücken nicht', () => {
    const l = wlog({ rehabPainBy: { lower_back: { value: 1, exerciseId: null, at: NOW }, tennis_elbow: { value: 5, exerciseId: 'deadlift', at: NOW } } })
    expect(trig(elbow, [l])).toHaveLength(1)
    expect(trig(elbow, [l])[0]).toMatchObject({ source: 'gk', pain: 5, exerciseId: 'deadlift' })
    expect(trig(back, [l])).toEqual([])
  })
  it('ein einzelner alter Wert (rehabPain) gehört nur der Therapie im Marker und löst nichts bei der anderen aus', () => {
    const l = wlog({ rehab: { protocol: 'lower_back', phase: 2 }, rehabPain: { value: 6, exerciseId: null, at: NOW } })
    expect(trig(back, [l])).toHaveLength(1)
    expect(trig(elbow, [l])).toEqual([])
    // Bizepssehne allein, Marker ohne Protokoll (main): wie bisher
    const old = wlog({ rehab: { phase: 2 }, rehabPain: { value: 6, exerciseId: 'deadlift', at: NOW } })
    expect(painTriggers({ rehab: th('biceps_lhb', 2), workoutLogs: [old], rehabLogs: [], check: null })).toHaveLength(1)
  })
  it('recordGkPainBy schreibt je Therapie der Körperstelle, andere Werte bleiben', async () => {
    await db.workoutLogs.put({ id: 7, completed: true, rehab: marker, exercises: [] })
    await recordGkPainBy(7, ['lower_back'], 2, null, NOW)
    await recordGkPainBy(7, ['tennis_elbow'], 5, 'deadlift', NOW + 1)
    const l = await db.workoutLogs.get(7)
    expect(l.rehabPainBy).toEqual({ lower_back: { value: 2, exerciseId: null, at: NOW }, tennis_elbow: { value: 5, exerciseId: 'deadlift', at: NOW + 1 } })
    expect(l.rehabPain).toBeUndefined()
    await expect(recordGkPainBy(7, ['lower_back'], 11)).rejects.toThrow()
  })
  it('Ansicht: je Körperstelle eine Karte mit Kopf „<Körperstelle>“ und „<Eintrag>“', () => {
    const h = renderToStaticMarkup(<GkPainCardView value={null} part="Rücken" entries="Unterer Rücken" />)
    expect(h).toContain('aria-label="Schmerz beim Training · Rücken"')
    expect(h).toContain('Unterer Rücken')
    expect(renderToStaticMarkup(<GkPainCardView value={null} />)).toContain('aria-label="Schmerz beim Training"')
  })
  it('Verdrahtung: GkPainCard fragt bei zwei Therapien je Körperstelle (painGroups) und schreibt über recordGkPainBy', () => {
    const c = src('components/RehabCheck.jsx')
    expect(c).toMatch(/painGroups\(activeStates\(map\)/)
    expect(c).toMatch(/recordGkPainBy\(log\.id, group\.protocols/)
  })
})

describe('RT-K1: Bizeps-Optionale (Pendeln, Thread the Needle) bleiben mit zwei Therapien erreichbar', () => {
  it('als „optional dazu“ wählbar; gewählt hängen sie am Ende an', () => {
    const rehab = [th('biceps_lhb', 1), th('lower_back', 2)]
    const r = buildCombinedPlan({ rehab, now: NOW })
    expect(r.optional.map(i => i.key)).toEqual(expect.arrayContaining(['rehab_pendulum', 'rehab_thread_needle']))
    const more = buildCombinedPlan({ rehab, extraKeys: ['rehab_thread_needle'], now: NOW })
    expect(more.plan.at(-1).key).toBe('rehab_thread_needle')
    expect(more.chosen.map(i => i.key)).toEqual(['rehab_thread_needle'])
    expect(more.totalS).toBe(r.totalS) // Pflichtteil unverändert
  })
  it('mit einer Therapie bleibt alles wie bisher (kein Deckel, keine zusätzlichen Chips im kombinierten Plan)', () => {
    expect(buildCombinedPlan({ rehab: th('biceps_lhb', 1), now: NOW }).optional).toEqual([])
  })
})

describe('B1: „je Seite“ und Seite „Beide“ laufen auch bei einer einzelnen Therapie beide Seiten', () => {
  const plan = (pid, phase, side) => buildPlan(th(pid, phase, { side }), null, null)
  const run = (items, id) => buildSegments(items).filter(s => s.kind === 'work' && items[s.ex].id === id)
  it('Infraspinatus „Beide“: isometrische Außenrotation 4 Sätze rechts, dann 4 links; „rechts“: nur 4', () => {
    const both = plan('infraspinatus', 1, 'both')
    const iso = both.find(i => i.id === 'ifs_iso_er')
    expect([iso.sets, iso.perSide, iso.sideMult]).toEqual([8, 4, 2])
    expect(run(both, 'ifs_iso_er')).toHaveLength(8)
    expect([0, 3, 4, 7].map(i => setSideInfo(iso, i))).toEqual([{ label: 'rechte Seite', n: 1, of: 4 }, { label: 'rechte Seite', n: 4, of: 4 }, { label: 'linke Seite', n: 1, of: 4 }, { label: 'linke Seite', n: 4, of: 4 }])
    expect(run(plan('infraspinatus', 1, 'right'), 'ifs_iso_er')).toHaveLength(4)
  })
  it('Nacken allein: Kopfdrehen läuft beide Seiten; Rücken: Knie zur Brust 2 Sätze je Seite = 4 Durchgänge', () => {
    expect(run(plan('neck', 1), 'neck_head_turn')).toHaveLength(2)
    expect(run(plan('lower_back', 1), 'lb_knee_chest')).toHaveLength(4)
    expect(run(plan('lower_back', 1), 'lb_breathing')).toHaveLength(1)
  })
  it('die Zeitangabe kennt den Seitenfaktor (Beide länger als Rechts)', () => {
    const t = side => buildCombinedPlan({ rehab: th('infraspinatus', 1, { side }), now: NOW }).totalS
    expect(t('both')).toBeGreaterThan(t('right') * 1.5)
  })
  it('Bereit-Screen/Karte: Dosis „4 × 20 s je Seite“', async () => {
    const { doseLabel } = await import('../rehabBlock')
    expect(doseLabel(plan('infraspinatus', 1, 'both').find(i => i.id === 'ifs_iso_er'))).toBe('4 × 20 s je Seite')
    expect(doseLabel(plan('lower_back', 1).find(i => i.id === 'lb_knee_chest'))).toBe('2 × 20–30 s je Seite')
  })
})

describe('B2: keine Seitenangabe bei Übungen ohne Seite', () => {
  it('Rücken/Nacken: keine „rechter Arm“-Zeile; betroffene Seite: „rechter/linker Arm“; Bizepssehne wie bisher', () => {
    const lb = buildPlan(th('lower_back', 1), null, null)
    expect(lb.map(i => setSubline(i, 0))).toEqual(['', '', 'rechte Seite · Satz 1 von 2']) // Atmung, Beckenkippen, Knie zur Brust (je Seite)
    expect(setSubline(buildPlan(th('neck', 1), null, null)[0], 0)).toBe('')
    const iso = i => buildPlan(th('infraspinatus', 1, { side: i }), null, null)[0]
    expect(setSubline(iso('right'), 0)).toBe('Satz 1 von 4 · rechter Arm')
    expect(setSubline(iso('left'), 0)).toBe('Satz 1 von 4 · linker Arm')
    const bi = buildPlan(th('biceps_lhb', 1), null, null)
    expect(bi.every(i => i.sideTag === 'rechter Arm')).toBe(true)
    expect(setSubline(bi[0], 0)).toBe('Satz 1 von 5 · rechter Arm')
    expect(setSubline(bi.find(i => i.id === 'rehab_scap_setting'), 0)).toBe('rechter Arm')
  })
  it('zwei Therapien: die Gruppe Rücken zeigt keine Seite, die Bizepssehne ihre eigene', () => {
    const r = buildCombinedPlan({ rehab: [th('lower_back', 1), th('biceps_lhb', 1, { side: 'left' })], now: NOW })
    for (const g of r.groups) for (const i of g.items) {
      if (g.protocol === 'lower_back') expect(i.sideTag === null || i.sideLabels != null, i.key).toBe(true)
      else expect(i.sideTag, i.key).toBe('linker Arm')
    }
  })
})

describe('B3: Plan-Unterzeile nennt bei zwei Lastfaktoren den gewinnenden Prozentwert', () => {
  const bench = ex.find(e => e.id === 'bench_press')
  const wk1 = { phaseStartedAt: NOW - 2 * 86400000 } // Woche 1 der Phase: Bizeps 70 %
  const biceps = th('biceps_lhb', 2, wk1), infra = th('infraspinatus', 2, wk1)
  it('Bizepssehne (70 %) + Infraspinatus (80 %): Regel „70 %“, Grund Bizepssehne — passend zum Gewicht', () => {
    const view = viewOf({ biceps_lhb: biceps, infraspinatus: infra })
    const r = effectiveRule(view, bench, NOW)
    expect(r.factor).toBe(0.7)
    expect(r.why[0]).toMatchObject({ protocol: 'biceps_lhb', short: '70 %' })
    expect(ruleLine(view, bench, NOW)).toEqual({ rule: '70 %', therapy: 'Bizepssehne' })
  })
  it('einzeln unverändert: Infraspinatus „80 %“, Bizepssehne allein ohne Unterzeile (wie main)', () => {
    expect(ruleLine(infra, bench, NOW)).toEqual({ rule: '80 %', therapy: 'Infraspinatus' })
    expect(ruleLine(biceps, bench, NOW)).toBeNull()
    expect(rehabRule(biceps, 'bench_press', NOW).why).toBeUndefined()
  })
  it('umgekehrt: Infraspinatus Phase 1 (70 %) + Bizepssehne Phase 2 (70 %): Gleichstand, erste Therapie nennt', () => {
    const view = viewOf({ biceps_lhb: biceps, infraspinatus: th('infraspinatus', 1) })
    expect(effectiveRule(view, bench, NOW).factor).toBe(0.7)
  })
})

describe('B4: Morgenabfrage fragt nur Körperstellen, deren Therapie gestern Last hatte', () => {
  const back = th('lower_back', 2), infra = th('infraspinatus', 1)
  const rehab = { ...back, therapies: [back, infra] }
  const yesterday = '2026-12-10'
  const load = { id: 1, block: 'load', date: yesterday, protocol: 'infraspinatus', finishedAt: at(2026, 12, 10, 18) }
  const ctx = (over = {}) => ({ program: 'gk', rehab, workoutLogs: [], rehabLogs: [load], check: null, now: at(2026, 12, 11, 8), ...over })
  it('nur Infraspinatus-Belastungsblock gestern → eine Frage „Rechte Schulter“, nicht der Rücken', () => {
    const p = morningParts(ctx())
    expect(p.due).toBe(true)
    expect(p.parts.map(x => x.title)).toEqual(['Rechte Schulter'])
    expect(p.total).toBe(1)
  })
  it('GK-Einheit mit beiden Therapien im Marker → beide Fragen („1 von 2“)', () => {
    const w = { id: 5, completed: true, endedAt: at(2026, 12, 10, 19), rehab: { protocol: 'lower_back', phase: 2, therapies: [{ protocol: 'lower_back' }, { protocol: 'infraspinatus' }] } }
    const p = morningParts(ctx({ rehabLogs: [], workoutLogs: [w] }))
    expect(p.parts.map(x => x.title)).toEqual(['Rücken', 'Rechte Schulter'])
    expect(p.total).toBe(2)
  })
  it('GK-Einheit mit Marker nur Rücken → nur der Rücken; ohne Last gestern → keine Frage', () => {
    const w = { id: 5, completed: true, endedAt: at(2026, 12, 10, 19), rehab: { protocol: 'lower_back', phase: 2 } }
    expect(morningParts(ctx({ rehabLogs: [], workoutLogs: [w] })).parts.map(x => x.title)).toEqual(['Rücken'])
    expect(morningParts(ctx({ rehabLogs: [] })).due).toBe(false)
  })
  it('eine Therapie bleibt wie bisher (morningPoll)', () => {
    expect(morningPoll({ program: 'gk', rehab: th('biceps_lhb', 2), workoutLogs: [], rehabLogs: [{ id: 1, block: 'load', date: yesterday }], check: null, now: at(2026, 12, 11, 8) }).due).toBe(true)
  })
})

describe('B5: Phase 4 — keine Überschrift „Bereit für Phase 5“', () => {
  it('letzte Phase: „Therapie abschließen, wenn …“; sonst „Bereit für Phase n+1, wenn …“', () => {
    expect(criteriaHeading(th('neck', 4))).toBe('Therapie abschließen, wenn …')
    expect(criteriaHeading(th('neck', 1))).toBe('Bereit für Phase 2, wenn …')
    expect(criteriaHeading(th('biceps_lhb', 2))).toBe('Bereit für Phase 3, wenn …')
    expect(src('components/RehabPhase.jsx')).not.toMatch(/Bereit für Phase \$\{nextPhase\}|Bereit für Phase \{nextPhase\}/)
  })
})

describe('B6: Wortlaut gegen Spec 03/07 und Mockup', () => {
  it('Statuszeile: „Aktiv · Phase 1 · rechts · seit heute“; ohne Seite mit Phasenname', () => {
    expect(activeStatus({ ...th('infraspinatus', 1), startedAt: NOW }, NOW)).toBe('Aktiv · Phase 1 · rechts · seit heute')
    expect(activeStatus({ ...th('lower_back', 2), startedAt: NOW - 4 * 86400000 }, NOW)).toMatch(/^Aktiv · Phase 2 · Subakut · seit /)
  })
  it('„Heute angepasst“: Lead mit Tag („Ganzkörper A · …“), unterliegende Regel mit Kurzname („Rücken: nur schmerzfrei“), Regel ohne Übungsnamen', () => {
    const view = viewOf({ lower_back: th('lower_back', 2), infraspinatus: th('infraspinatus', 1) })
    const entries = [bench(), face()]
    function bench() { const e = ex.find(x => x.id === 'bench_press'); return { id: e.id, name: e.name, exercise: e } }
    function face() { const e = ex.find(x => x.id === 'face_pulls'); return { id: e.id, name: e.name, exercise: e } }
    const sheet = adjustedSheet({ rehab: view, entries, lockedSlots: [], dayText: 'Ganzkörper A', now: NOW })
    expect(sheet.lead).toBe('Ganzkörper A · je Übung gilt die strengere Regel.')
    const b = sheet.adjusted.find(a => a.id === 'bench_press')
    expect(b.under).toBe('Rücken: nur schmerzfrei')
    expect(sheet.adjusted.find(a => a.id === 'face_pulls').note).toBe('Leicht, RIR mindestens 3.')
    expect(adjustedSheet({ rehab: th('lower_back', 2), entries, lockedSlots: [], dayText: 'Ganzkörper B', now: NOW }).lead).toBe('Ganzkörper B · Unterer Rücken, Phase 2.')
  })
})

describe('RT-44: Tippflächen ≥ 44 px auch bei der kleinen Schrift (html 14 px → Tailwind-Stufen h-10/h-11/h-12 sind nur 35/38/42 px)', () => {
  const FILES = ['screens/Dashboard.jsx', 'components/AutoFinishNotices.jsx', 'components/BottomNav.jsx', 'components/RehabPlayerViews.jsx', 'components/RehabTherapySheets.jsx', 'components/RehabSheetBase.jsx', 'index.css']
  it('keine Schaltfläche mit rem-skalierter Höhe (h-9 … h-12, w-11/w-12) auf Tippflächen der Reha-/Startseiten-Oberfläche', () => {
    const bad = []
    for (const f of FILES) {
      src(f).split('\n').forEach((line, i) => {
        if (!/<button|\.btn-primary|btn-primary \{/.test(line) && !/h-12 px-6/.test(line)) return
        if (/min-h-\[(4[4-9]|[5-9]\d)px\]/.test(line)) return // px-Mindesthöhe sichert die Tippfläche
        if (/(^|[\s"'`!])(h|w)-(9|10|11|12)(\s|"|'|`|$)/.test(line)) bad.push(`${f}:${i + 1}`)
      })
    }
    expect(bad).toEqual([])
  })
  it('.btn-primary: Mindesthöhe 48 px; Navigation mindestens 48 px; „Schließen“ im Bereit-Screen 48 × 48', () => {
    expect(src('index.css')).toMatch(/\.btn-primary \{[^}]*min-h-\[48px\]/)
    expect(src('components/BottomNav.jsx')).toMatch(/min-h-\[48px\] min-w-\[48px\]/)
    expect(src('components/RehabPlayerViews.jsx')).toMatch(/aria-label="Schließen" onClick=\{onClose\} className="w-\[48px\] h-\[48px\]/)
  })
})

describe('Mehrmals täglich (§0.2 Nr. 2: Frequenz = Untergrenze)', () => {
  it('Rücken/Nacken Phase 1 „2–3×“ → 2; Phase 2 „1–2×“ und alle anderen → 1; mehrere Therapien: der größere Wert', async () => {
    const { timesPerDay } = await import('../rehabBlock')
    expect(timesPerDay(th('lower_back', 1), NOW)).toBe(2)
    expect(timesPerDay(th('neck', 1), NOW)).toBe(2)
    expect(timesPerDay(th('lower_back', 2), NOW)).toBe(1)
    expect(timesPerDay(th('infraspinatus', 1), NOW)).toBe(1)
    expect(timesPerDay(th('biceps_lhb', 1), NOW)).toBe(1)
    expect(timesPerDay([th('infraspinatus', 1), th('neck', 1)], NOW)).toBe(2)
  })
  it('Startseite: nach „erledigt“ steht „· heute 2×“ (nur ab 2)', () => {
    expect(src('components/RehabTodayCard.jsx')).toMatch(/info\.times >= 2 && <> · heute \{info\.times\}×<\/>/)
  })
})
