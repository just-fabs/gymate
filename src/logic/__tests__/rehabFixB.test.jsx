process.env.TZ = 'Europe/Berlin'
// Fix B (Oberfläche) für Reha Inkrement C. Pixelmaße (Falz, Tipphöhen im Browser) misst scripts/reha-falz.mjs
// bzw. scripts/reha-shots.mjs; hier stehen Texte, Zustände und Verdrahtung. Gegenversuch je Verdrahtung: Quelltext-Wächter.
import fs from 'node:fs'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, it, expect } from 'vitest'
import { bannerView, toastText, hasUndo, painFeedback, painOptions, painPick, painPickExercise, UNDO_TOAST_MS, TOAST_MS } from '../rehabCheckUi'
import { UNDO_WINDOW_MS } from '../rehabCheck'
import { erhaltSummary } from '../rehabPhaseUi'
import { loadBlockPlan, withSide } from '../rehabLoad'
import { maintenancePlan } from '../rehabLoadRun'
import { getProtocol } from '../rehab'
import { SuggestionBannerView, CheckToast, GkPainCardView } from '../../components/RehabCheck'
import { LoadRow } from '../../components/LoadBlockView'
import { PhaseView } from '../../components/RehabPhase'

const src = f => fs.readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8')
const reha = (over = {}) => ({ active: true, protocol: 'biceps_lhb', phase: 2, side: 'right', startedAt: 1, phaseStartedAt: 1, frozenTMs: {}, ...over })
const count = (html, re) => (html.match(re) ?? []).length

describe('B1 Falz: kompakte Zeilen (gemessen: scripts/reha-falz.mjs)', () => {
  const card = src('components/RehabTodayCard.jsx')
  it('Kurzblock-Zeile 56 px, Belastungsblock-Zeile 48 px (compact), Start-Knopf direkt unter dem Kopf', () => {
    expect(card).toMatch(/data-testid="reha-short-row"/)
    expect(card).toMatch(/className="px-4 py-1 flex items-center gap-3 min-h-\[56px\]" data-testid="reha-short-row"/)
    expect(card).toMatch(/compact \? 'py-1 min-h-\[48px\]' : 'py-2 min-h-\[56px\]'/)
    expect(card).toMatch(/title=\{info\.load\.title\} sub=\{.*\} compact/)
    expect(card).toMatch(/bg-surface rounded-2xl mb-5 overflow-hidden/)
    expect(src('screens/Dashboard.jsx')).toMatch(/<div className="wide:hidden mb-5">\{startButton\}/)
  })
})

describe('ux Muss 2: „Abschalten“ 48 px', () => {
  it('Abschalten/Einschalten nutzen die 48-px-Pille wie „Nochmal“', () => {
    const card = src('components/RehabTodayCard.jsx')
    expect(card).toMatch(/const secondaryBtn = 'min-h-\[48px\] px-5 /)
    expect(card).toMatch(/className=\{secondaryBtn\}\s*>\s*\{maintenance\.active === true \? 'Abschalten' : 'Einschalten'\}/)
  })
})

describe('C-S2 / K8: GkPainCard', () => {
  const opts = [{ id: 'squat', name: 'Squat' }, { id: 'bench_press', name: 'Bench Press' }]
  it('11 Tasten, alle 56 px hoch, keine Vorauswahl, Hilfszeile wie Screen 13', () => {
    const html = renderToStaticMarkup(<GkPainCardView value={null} options={opts} />)
    expect(count(html, /<button/g)).toBe(11)
    expect(count(html, /min-h-\[56px\]/g)).toBe(11)
    expect(count(html, /aria-pressed="true"/g)).toBe(0)
    expect(html).toContain('0 = kein Schmerz, 10 = stärkster Schmerz. Wie hoch war es höchstens?')
    expect(html).not.toContain('reha-gk-pain-value')
    expect(html).not.toContain('Bei welcher Übung?')
  })
  it('Rückmeldung „n von 10 · über/unter der Grenze von 3“, Zahl orange, kein Rot', () => {
    expect(painFeedback(5)).toBe('von 10 · über der Grenze von 3')
    expect(painFeedback(3)).toBe('von 10 · unter der Grenze von 3')
    const html = renderToStaticMarkup(<GkPainCardView value={5} options={opts} />)
    expect(html).toMatch(/text-primary num">5<\/span><span class="text-sm text-muted">von 10 · über der Grenze von 3</)
    expect(html).not.toMatch(/text-(red|negative)/)
    expect(renderToStaticMarkup(<GkPainCardView value={2} options={opts} />)).toContain('von 10 · unter der Grenze von 3')
  })
  it('über der Grenze: „Bei welcher Übung?“ als ganze Zeilen ≥ 48 px, gewählt = weißer Rahmen, letzte Zeile „Keine bestimmte“', () => {
    const html = renderToStaticMarkup(<GkPainCardView value={5} options={opts} exerciseId="squat" />)
    expect(html).toContain('Bei welcher Übung?')
    const rows = html.split('role="group" aria-label="Bei welcher Übung?"')[1]
    expect(count(rows, /<button/g)).toBe(3)
    expect(count(rows, /min-h-\[48px\]/g)).toBe(3)
    expect(rows).toMatch(/aria-pressed="true" class="[^"]*border-white[^"]*"[^>]*><span[^>]*>Squat/)
    expect(rows.indexOf('Keine bestimmte')).toBeGreaterThan(rows.indexOf('Bench Press'))
    expect(rows).toMatch(/aria-pressed="false" class="[^"]*border-control[^"]*"[^>]*><span[^>]*>Bench Press/)
  })
  it('„Keine bestimmte“ ist gewählt, solange keine Übung gespeichert ist', () => {
    const html = renderToStaticMarkup(<GkPainCardView value={6} options={opts} exerciseId={null} />)
    expect(html).toMatch(/aria-pressed="true" class="[^"]*border-white[^"]*"[^>]*><span>Keine bestimmte/)
  })
  it('bis zur Grenze (≤ 3) keine Übungsfrage', () => {
    expect(renderToStaticMarkup(<GkPainCardView value={3} options={opts} />)).not.toContain('Bei welcher Übung?')
  })
  it('Auswahl: nur Übungen mit mindestens einem erledigten Satz', () => {
    const log = { exercises: [
      { exerciseId: 'squat', setsCompleted: 3 }, { exerciseId: 'bench_press', setsCompleted: 0 },
      { exerciseId: 'rdl', setsCompleted: null }, { exerciseId: 'face_pulls', setsCompleted: 1 },
    ] }
    expect(painOptions(log, { squat: { name: 'Squat' }, face_pulls: { name: 'Face Pulls' } }))
      .toEqual([{ id: 'squat', name: 'Squat' }, { id: 'face_pulls', name: 'Face Pulls' }])
    expect(painOptions(null, {})).toEqual([])
  })
  it('K8: neue Schmerzzahl setzt die gewählte Übung nicht zurück; Übungswahl gilt für die aktuelle Zahl', () => {
    expect(painPick({ value: 5, exerciseId: 'squat' }, 7)).toEqual([7, 'squat'])
    expect(painPick({ value: 5, exerciseId: 'squat' }, 2)).toEqual([2, 'squat'])
    expect(painPick(null, 4)).toEqual([4, null])
    expect(painPickExercise({ value: 5, exerciseId: 'squat' }, 'rdl')).toEqual([5, 'rdl'])
    expect(painPickExercise({ value: 5, exerciseId: 'squat' }, null)).toEqual([5, null])
    expect(painPickExercise(null, 'rdl')).toBeNull()
    const comp = src('components/RehabCheck.jsx')
    expect(comp).toMatch(/onPick=\{v => save\(\.\.\.painPick\(current, v\)\)\}/)
    expect(comp).toMatch(/const options = painOptions\(log, exercises\)/)
  })
})

describe('ux Soll 3: „Betroffene Seite · rechts ›“', () => {
  const html = (over = {}) => renderToStaticMarkup(<PhaseView rehab={reha()} {...over} />)
  it('eine Zeile in einer surface-Karte, 56 px, ganze Zeile ist ein Knopf', () => {
    const h = html()
    expect(h).toMatch(/data-testid="reha-side-card"/)
    expect(h).toMatch(/<button[^>]*data-testid="reha-side-row"[^>]*min-h-\[56px\][^>]*>[^]*?Betroffene Seite[^]*?rechts[^]*?<svg/)
    expect(h).not.toContain('Seite: rechts')
  })
  it('links, und die Auswahl erscheint nur geöffnet', () => {
    expect(html({ rehab: reha({ side: 'left' }) })).toMatch(/Betroffene Seite[^]*?links/)
    expect(html()).not.toContain('role="group" aria-label="Betroffene Seite"')
    expect(html({ sideOpen: true })).toContain('role="group" aria-label="Betroffene Seite"')
  })
  it('Tipp auf die Zeile ruft onToggleSide (Verdrahtung)', () => {
    expect(src('components/RehabPhase.jsx')).toMatch(/aria-expanded=\{sideOpen\} aria-disabled=\{locked\} onClick=\{\(\) => \{ if \(!locked\) onToggleSide\?\.\(\) \}\} data-testid="reha-side-row"/)
  })
})

describe('ux Soll 4: allgemeines Banner ohne „Ignorieren“', () => {
  const general = { key: 'k', source: 'gk', general: true, pain: 5, painLimit: 3, options: ['ack'] }
  const generalP2 = { ...general, options: ['ack', 'phase'] }
  const withLoad = { key: 'k2', source: 'gk', exerciseId: 'squat', pain: 5, painLimit: 3, options: ['load', 'ignore'] }
  it('nur „Verstanden“; ab Phase 2 zusätzlich „Stattdessen: eine Phase zurück“', () => {
    const v1 = bannerView(general)
    expect(v1.ignore).toBeNull()
    expect(v1.primary).toEqual({ choice: 'ack', label: 'Verstanden' })
    const h1 = renderToStaticMarkup(<SuggestionBannerView view={v1} />)
    expect(h1).toContain('Verstanden')
    expect(h1).not.toContain('Ignorieren')
    const h2 = renderToStaticMarkup(<SuggestionBannerView view={bannerView(generalP2)} />)
    expect(h2).toContain('Stattdessen: eine Phase zurück')
    expect(h2).not.toContain('Ignorieren')
  })
  it('Banner mit Übungsbezug behält „Ignorieren“ (Gegenprobe)', () => {
    const v = bannerView(withLoad, { name: 'Squat' })
    expect(v.ignore).toEqual({ choice: 'ignore', label: 'Ignorieren' })
    expect(renderToStaticMarkup(<SuggestionBannerView view={v} />)).toContain('Ignorieren')
  })
  it('Morgen-Banner („schlechter“) ist ebenfalls allgemein: nur „Verstanden“', () => {
    expect(bannerView({ key: 'm', source: 'morning', general: true, options: ['ack'] }).ignore).toBeNull()
  })
})

describe('ux Kann 11: Bannertext nennt die Quelle', () => {
  const g = source => bannerView({ key: source, source, general: true, pain: 5, painLimit: 3, options: ['ack'] }).text
  it('beim Training / Belastungsblock / Kurzblock', () => {
    expect(g('gk')).toBe('Schmerz 5 von 10 beim Training, erlaubt sind 3. Vorschlag: bei den Reha-Übungen heute eine Stufe leichter bleiben.')
    expect(g('load')).toContain('beim Belastungsblock')
    expect(g('daily')).toContain('beim Kurzblock')
  })
})

describe('ux Soll 5: Toast mit „Rückgängig“ (Logik: Fix A)', () => {
  it('Texte wie in der Sichtprüfung', () => {
    expect(toastText({ exerciseId: 'squat' }, 'load', { name: 'Squat' })).toBe('Squat ab der nächsten Einheit −10 %')
    expect(toastText({ phase: 2 }, 'phase')).toBe('Jetzt Phase 1 · Beruhigen')
  })
  it('nur Last und Phase lassen sich zurücknehmen; Dauer = Fenster der Logik (8 s)', () => {
    expect(['load', 'phase', 'ack', 'ignore'].map(hasUndo)).toEqual([true, true, false, false])
    expect(UNDO_TOAST_MS).toBe(8000)
    expect(UNDO_TOAST_MS).toBe(UNDO_WINDOW_MS)
    expect(TOAST_MS).toBeLessThan(UNDO_TOAST_MS)
  })
  it('Toast zeigt „Rückgängig“ nur mit onUndo, ≥ 48 px', () => {
    const on = renderToStaticMarkup(<CheckToast text="Jetzt Phase 1 · Beruhigen" onUndo={() => {}} />)
    expect(on).toMatch(/min-h-\[48px\][^>]*>Rückgängig<\/button>/)
    expect(renderToStaticMarkup(<CheckToast text="Notiert." />)).not.toContain('Rückgängig')
  })
  it('Verdrahtung: Hook ruft undoSuggestion und gibt canUndo/undo zurück, Dashboard reicht onUndo durch', () => {
    const comp = src('components/RehabCheck.jsx')
    expect(comp).toMatch(/show\(toastText\(suggestion, choice, info\), hasUndo\(choice\) \? suggestion\.key : null, choice\)/)
    expect(comp).toMatch(/await undoSuggestion\(key\)/)
    expect(comp).toMatch(/canUndo: !!toast\?\.undoKey, undo,/)
    expect(comp).toMatch(/undoKey \? UNDO_TOAST_MS : TOAST_MS/)
    expect(src('screens/Dashboard.jsx')).toMatch(/<CheckToast text=\{rehabCheck\.toast\} onUndo=\{rehabCheck\.canUndo \? rehabCheck\.undo : undefined\} \/>/)
  })
})

describe('ux Soll 6: Anleitung der Exzentrischen Curls', () => {
  const how = rehab => loadBlockPlan(rehab).find(i => i.id === 'rehab_eccentric_curl').how
  it('Seite aus dem Reha-Zustand, kein „pro Woche +1–2 kg“', () => {
    expect(how(reha())).toBe('Kurzhantel mit beiden Händen hochcurlen, oben loslassen, nur rechts in 3–4 s absenken. Ellenbogen am Körper.')
    expect(how(reha({ side: 'left' }))).toContain('nur links in 3–4 s absenken')
    expect(how(reha())).not.toMatch(/pro Woche|\+1–2 kg|Start ca\./)
  })
  it('auch der Erhaltungsblock ersetzt den Platzhalter', () => {
    const def = getProtocol(reha()).maintenanceBlock
    const m = maintenancePlan(reha({ phase: 3, side: 'left' }), def).find(i => i.id === 'rehab_eccentric_curl')
    expect(m.how).toContain('nur links')
    expect(JSON.stringify(getProtocol(reha()).loadExerciseInfo)).toContain('{seite}') // Rohdaten tragen den Platzhalter …
    expect(JSON.stringify(loadBlockPlan(reha()))).not.toContain('{seite}') // … die Pläne nie
    expect(JSON.stringify(m)).not.toContain('{seite}')
  })
  it('withSide lässt Texte ohne Platzhalter und Nicht-Texte unverändert', () => {
    expect(withSide({ a: 'x', n: 3, l: ['y'] }, reha())).toEqual({ a: 'x', n: 3, l: ['y'] })
  })
})

describe('ux Soll 8: Erhalt-Status nennt das Datum einmal', () => {
  it('Unterzeile der Schalter-Zeile „Beendet · Erhalt läuft“, Datum nur in der Erhaltungsblock-Zeile', () => {
    expect(erhaltSummary({ active: true, recommendedUntil: '2027-02-22' })).toBe('Beendet · Erhalt läuft')
    expect(erhaltSummary({ active: false })).toBe('Reha-Erhalt pausiert')
    expect(erhaltSummary(null)).toBeNull()
    const card = src('components/RehabTodayCard.jsx')
    expect(card).toMatch(/läuft vor dem Training mit\$\{maintenance\.recommendedUntil \? ` · empfohlen bis/)
    expect(src('components/RehabSwitch.jsx')).toMatch(/erhaltSummary\(maintenance\)/)
  })
})

describe('ux Kann 9/10: Y/T/W-Dosierung, Überspringen', () => {
  it('Y/T/W: „3 × 8–10 je Position · anfangs ohne Gewicht“ in einer Zeile', () => {
    const it = loadBlockPlan(reha()).find(i => i.id === 'rehab_prone_ytw')
    const html = renderToStaticMarkup(<LoadRow it={it} state={{ doneSets: 0, sets: 3 }} side="right" guideOpen={false} />)
    expect(html).toContain('3 × 8–10 je Position · anfangs ohne Gewicht')
    expect(html).not.toMatch(/Y, T, W|später 1–2 kg/)
  })
  it('andere Notizen behalten den Punkt (Gegenprobe)', () => {
    const it = loadBlockPlan(reha()).find(i => i.id === 'hammer_curls')
    const html = renderToStaticMarkup(<LoadRow it={it} state={{ doneSets: 0, sets: 2 }} side="right" guideOpen={false} />)
    expect(html).toContain('2 × 12 · leicht, Neutralgriff, ohne Schwung')
  })
  it('beide „Überspringen“ (Erhaltungsblock, Cardio Warmup) haben dieselbe 48-px-Pille', () => {
    const pill = 'min-h-[48px] text-faint hover:text-muted text-xs px-3 rounded-lg bg-raised transition-colors'
    expect(src('components/MaintenanceBlock.jsx')).toContain(pill)
    expect(src('components/CardioWarmup.jsx')).toContain(pill)
  })
})
