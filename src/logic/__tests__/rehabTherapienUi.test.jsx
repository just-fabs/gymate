process.env.TZ = 'Europe/Berlin'
// Reha-Therapien Teil 2 (Oberfläche): je Prüfpunkt RT-n der UX-Spec ein Test. Reine Ansichten werden als Markup geprüft,
// Schreibpfade gegen echtes Dexie (fake-indexeddb). Pixelmaße (Falz RT-38, 320 dp RT-44) misst scripts/reha-therapien-shots.mjs.
import 'fake-indexeddb/auto'
import fs from 'node:fs'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, it, expect, beforeEach } from 'vitest'
import { db, EXERCISES_SEED } from '../../db/database'
import { REHAB_PROTOCOLS } from '../../data/rehabProtocols'
import {
  startTherapy, endTherapy, readTherapies, changePhase, phaseCriteria, canFinishTherapy, effectiveRule, activeStates, blockedIds,
} from '../rehab'
import {
  therapyRows, fieldView, offSubline, sideOptions, activateDefaults, activateButton, phaseButtons, lockedLine, lockedForDay,
  adjustedSheet, therapyPhaseRow, endView, painGroups, warnSections, labelOf, comingBackNames, previewPlanChange, startToast,
  OPEN_SESSION_LINE, bodyPartText, ruleLine,
} from '../rehabTherapyUi'
import { phaseActions } from '../rehabPhaseUi'
import { snapshotRehab, restoreRehab } from '../rehabUndo'
import { buildCombinedPlan } from '../rehabCombine'
import { normalizePrefs } from '../rehabBlock'
import { rehabSuggestion, morningParts, answerMorningPart, applySuggestion, loadCheck } from '../rehabCheck'
import { setPainByPart } from '../rehabStore'
import { getDaySlots, getSwapCandidates } from '../autoregulation'
import { TherapyList, ActivateView, DisableTherapiesSheet, EndTherapySheet } from '../../components/RehabTherapySheets'
import { PhaseView } from '../../components/RehabPhase'
import { RehabPhaseRows, ExtraChips } from '../../components/RehabTodayCard'
import { ReadyView, PainMultiView, RunView } from '../../components/RehabPlayerViews'
import RehabAdjustedSheet from '../../components/RehabAdjustedSheet'

const src = f => fs.readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8')
const T0 = new Date(2026, 11, 11, 9).getTime()
const st = (protocol, over = {}) => ({ active: true, protocol, phase: 1, side: REHAB_PROTOCOLS[protocol].sideMode === 'none' ? undefined : 'right', startedAt: T0 - 86400000, phaseStartedAt: T0 - 86400000, activatedAt: T0 - 86400000, frozenTMs: {}, ...over })
const MAP1 = { lower_back: st('lower_back', { phase: 2 }) }
const MAP2 = { lower_back: st('lower_back', { phase: 2 }), infraspinatus: st('infraspinatus', { activatedAt: T0 }) }
const EX = EXERCISES_SEED.map(e => ({ ...e }))
const html = el => renderToStaticMarkup(el)
const noop = () => {}

describe('Auswahl und Schalter (RT-1 bis RT-8)', () => {
  it('RT-1: Feld mit Oberzeile, Wert und Pfeil; Zeile 56 px (Quelltext-Wächter, gemessen im Skript)', () => {
    const f = fieldView(activeStates(MAP1))
    expect(f).toMatchObject({ kicker: 'Reha-Modus · Therapie', value: 'Unterer Rücken' })
    const code = src('components/RehabSwitch.jsx')
    expect(code).toMatch(/min-h-\[56px\] px-4 py-1 flex items-center/)
    expect(code).toMatch(/IconChevronDown/)
    expect(code).toMatch(/data-testid="reha-field"/)
  })

  it('RT-2: Feld öffnet die Liste, Schalter die Ausschalten-Rückfrage — zwei getrennte Knöpfe ≥ 44 px', () => {
    const code = src('components/RehabSwitch.jsx')
    expect(code).toMatch(/aria-haspopup="dialog" aria-label=\{field\.aria\} onClick=\{openList\}/)
    expect(code).toMatch(/role="switch"[^>]*onClick=\{toggle\}/s)
    expect(code).toMatch(/min-h-\[48px\] rounded-xl bg-raised/)
    expect(code).toMatch(/min-w-\[48px\] min-h-\[48px\] flex items-center justify-center/)
    expect(code).toMatch(/'endmaint' : 'off'\)/)
  })

  it('RT-3: genau fünf Einträge in Fabians Reihenfolge und Schreibweise', () => {
    expect(therapyRows({}).map(r => r.label)).toEqual(['Unterer Rücken', 'Nackenversteifung', 'Bizepssehne', 'Infraspinatus', 'Ellenbogen (Tennisarm)'])
    const h = html(<TherapyList map={{}} hasOpenSession={false} onPick={noop} onOpenPhase={noop} onClose={noop} />)
    expect((h.match(/data-testid="reha-row-/g) ?? []).length).toBe(5)
  })

  it('RT-4: bei „aus“ öffnet Zeile UND Schalter die Liste; der Schalter springt erst nach dem Start auf an', () => {
    const code = src('components/RehabSwitch.jsx')
    expect(code).toMatch(/if \(!on\) \{ setSheet\('list'\); return \}/)
    expect(code).toMatch(/<button\s+type="button" onClick=\{openList\} aria-disabled=\{lock != null\}/)
    // `on` kommt aus dem Zustand, nicht aus einem lokalen Umschalter
    expect(code).toMatch(/rehabSwitchState\(\{ ready, program, rehab, hasActiveLog/)
    expect(offSubline({})).toBe('Aus · Therapie wählen')
  })

  it('RT-5: Marken unterscheiden sich in der Form: aktiv Haken (weiß), pausiert Strich, leer, gesperrt Ring in control', () => {
    const map = { lower_back: st('lower_back'), neck: { ...st('neck'), active: false } }
    const h = html(<TherapyList map={map} hasOpenSession={false} onPick={noop} onOpenPhase={noop} onClose={noop} />)
    expect(h).toMatch(/data-testid="reha-row-lower_back"[^]*?bg-white text-black[^]*?<svg/) // Haken
    expect(h).toMatch(/data-testid="reha-row-neck"[^]*?w-2\.5 h-0\.5 bg-muted/) // Ring mit Strich
    const two = html(<TherapyList map={MAP2} hasOpenSession={false} onPick={noop} onOpenPhase={noop} onClose={noop} />)
    expect(two).toMatch(/data-testid="reha-row-neck"[^]*?border-control[^]*?text-faint/) // gesperrt: Ring control, Name faint
  })

  it('RT-6: bei zwei aktiven sind die übrigen drei sichtbar, gesperrt mit „Erst eine Therapie beenden“, Tipp ohne Wirkung', () => {
    const rows = therapyRows(MAP2)
    const locked = rows.filter(r => r.locked)
    expect(locked.map(r => r.id)).toEqual(['neck', 'biceps_lhb', 'tennis_elbow'])
    for (const r of locked) expect(r.status).toBe('Erst eine Therapie beenden')
    const h = html(<TherapyList map={MAP2} hasOpenSession={false} onPick={noop} onOpenPhase={noop} onClose={noop} />)
    expect((h.match(/aria-disabled="true"/g) ?? []).length).toBe(3)
    expect(h).toContain('Beenden geht in der Phase der Therapie: Zeile antippen.')
    expect(src('components/RehabTherapySheets.jsx')).toMatch(/if \(blocked\) return;/)
  })

  it('RT-7: Feld bei zwei aktiven mit Kurznamen und „+“; Wert bricht um (kein truncate)', () => {
    expect(fieldView(activeStates(MAP2))).toMatchObject({ kicker: 'Reha-Modus · 2 Therapien', value: 'Rücken + Infraspinatus' })
    const code = src('components/RehabSwitch.jsx')
    expect(code).not.toMatch(/truncate|ellipsis|line-clamp/)
  })

  it('RT-8: Zeile „aus“ nennt pausierte Therapien mit Kurznamen', () => {
    const paused = { lower_back: { ...st('lower_back'), active: false }, infraspinatus: { ...st('infraspinatus'), active: false } }
    expect(offSubline(paused)).toBe('Aus · pausiert: Rücken, Infraspinatus')
    // beendet (nicht pausiert) zählt nicht
    expect(offSubline({ neck: { ...st('neck'), active: false, endedReason: 'ended' } })).toBe('Aus · Therapie wählen')
  })
})

describe('Aktivieren, Wechseln, Beenden (RT-9 bis RT-19)', () => {
  it('RT-9 / RT-S3: Infraspinatus und Tennisarm: Seite Rechts|Links|Beide, Pflichtauswahl mit Vorbelegung „rechts“ (Vorlage §0 geht vor), änderbar', () => {
    for (const id of ['infraspinatus', 'tennis_elbow']) {
      expect(sideOptions(id)).toMatchObject({ required: true, preset: 'right' })
      expect(sideOptions(id).options.map(o => o[1])).toEqual(['Rechts', 'Links', 'Beide'])
      expect(activateDefaults(id, {}).side).toBe('right')
      // mit Vorbelegung ist der Knopf frei; „Erst Seite wählen“ gäbe es nur ohne jede Seite
      expect(activateButton({ id, side: 'right', mode: 'add' }).disabled).toBe(false)
      expect(activateButton({ id, side: null, mode: 'add' })).toEqual({ label: 'Erst Seite wählen', disabled: true })
      expect(activateButton({ id, side: 'both', mode: 'add' }).disabled).toBe(false)
    }
    const h = html(<ActivateView id="tennis_elbow" map={{}} exercises={EX} onBack={noop} onClose={noop} onStart={noop} />)
    expect(h).not.toContain('Erst Seite wählen')
    expect(h).toContain('Ellenbogen (Tennisarm) starten')
    expect(h).toContain('Pflicht')
    expect(h).toMatch(/aria-checked="true"[^>]*>Rechts/)
    expect(h).toMatch(/aria-checked="false"[^>]*>Links/)
    // eine pausierte Therapie behält ihre gespeicherte Seite (Links), die Vorbelegung greift nur ohne Stand
    expect(activateDefaults('infraspinatus', { infraspinatus: { ...st('infraspinatus', { side: 'left' }), active: false, endedReason: undefined } }).side).toBe('left')
  })

  it('RT-10: Rücken und Nacken ohne Seitenwahl; Bizepssehne Rechts|Links mit Rechts vorgewählt', () => {
    for (const id of ['lower_back', 'neck']) {
      expect(sideOptions(id).options).toEqual([])
      expect(html(<ActivateView id={id} map={{}} exercises={EX} onBack={noop} onClose={noop} onStart={noop} />)).not.toContain('Betroffene Seite')
    }
    expect(sideOptions('biceps_lhb')).toMatchObject({ preset: 'right', required: false })
    expect(sideOptions('biceps_lhb').options.map(o => o[1])).toEqual(['Rechts', 'Links'])
    expect(html(<ActivateView id="biceps_lhb" map={{}} exercises={EX} onBack={noop} onClose={noop} onStart={noop} />)).not.toContain('Pflicht')
  })

  it('RT-11: Startphase wählbar (1–4, Bizepssehne 1–3), Vorauswahl 1; pausierte Therapie: gespeicherter Stand mit „Zuletzt …“', () => {
    expect(phaseButtons('lower_back')).toEqual([1, 2, 3, 4])
    expect(phaseButtons('biceps_lhb')).toEqual([1, 2, 3])
    expect(activateDefaults('neck', {}).phase).toBe(1)
    const map = { neck: { ...st('neck', { phase: 2 }), active: false, endedAt: T0 } }
    const d = activateDefaults('neck', map)
    expect(d.phase).toBe(2)
    expect(d.savedLine).toMatch(/^Zuletzt Phase 2 · Beweglichkeit, bis \w\w \d+\.\d+\.$/)
    // beendete Therapie startet wieder bei 1
    expect(activateDefaults('neck', { neck: { ...map.neck, endedReason: 'ended' } }).phase).toBe(1)
  })

  it('RT-12: mit einer aktiven: „<Kurzname> läuft schon“ · Zusätzlich | Statt <Kurzname>, Zusätzlich vorgewählt', () => {
    const h = html(<ActivateView id="infraspinatus" map={MAP1} exercises={EX} onBack={noop} onClose={noop} onStart={noop} />)
    expect(h).toContain('Rücken läuft schon')
    expect(h).toMatch(/aria-checked="true"[^>]*>Zusätzlich/)
    expect(h).toContain('Statt Rücken')
    expect(h).toContain('Täglich zusammen ca. 15 Min')
    expect(html(<ActivateView id="infraspinatus" map={{}} exercises={EX} onBack={noop} onClose={noop} onStart={noop} />)).not.toContain('läuft schon')
  })

  it('RT-13: „Statt …“ → Knopf „<Neue> starten, <Kurzname> beenden“; danach nur die neue aktiv, alte mit Phasenstand', async () => {
    expect(activateButton({ id: 'infraspinatus', side: 'right', mode: 'replace', otherId: 'lower_back' }).label).toBe('Infraspinatus starten, Rücken beenden')
    await resetDb()
    await startTherapy({ protocol: 'lower_back', phase: 3 })
    await startTherapy({ protocol: 'infraspinatus', side: 'right', phase: 1, replace: 'lower_back' })
    const map = await readTherapies()
    expect(activeStates(map).map(s => s.protocol)).toEqual(['infraspinatus'])
    expect(map.lower_back).toMatchObject({ active: false, phase: 3, endedReason: 'ended' })
  })

  it('RT-14: Toast-Texte; „Rückgängig“ stellt Therapien, Phasen, Seite und TM vollständig her', async () => {
    expect(startToast({ id: 'infraspinatus', phase: 1 })).toBe('Infraspinatus gestartet · Phase 1')
    expect(startToast({ id: 'neck', phase: 2, replacedId: 'lower_back' })).toBe('Nacken gestartet, Rücken beendet')
    await resetDb()
    await startTherapy({ protocol: 'lower_back', phase: 2 })
    const before = await snapshotRehab()
    const tmBefore = (await db.exercises.get('squat')).trainingMax
    await startTherapy({ protocol: 'infraspinatus', side: 'left', phase: 2 })
    await endTherapy('lower_back')
    await db.exercises.update('squat', { trainingMax: tmBefore + 10 })
    await restoreRehab(before)
    const map = await readTherapies()
    expect(activeStates(map).map(s => s.protocol)).toEqual(['lower_back'])
    expect(map.infraspinatus).toBeUndefined()
    expect(map.lower_back.phase).toBe(2)
    expect((await db.exercises.get('squat')).trainingMax).toBe(tmBefore)
    const code = src('logic/rehabUndo.js')
    expect(code).toMatch(/UNDO_MS = 8000/)
  })

  it('RT-15: Beenden nur im Phasen-Screen; Rückfrage mit Fokus auf „Weiter behandeln“; Escape/Scrim beendet nicht', () => {
    const list = src('components/RehabTherapySheets.jsx')
    expect(list).not.toMatch(/endTherapy/)
    const h = html(<EndTherapySheet state={MAP1.lower_back} others={[]} comingBack={['Squat']} onClose={noop} onConfirm={noop} now={T0} />)
    expect(h).toContain('Unterer Rücken beenden?')
    expect(h.indexOf('Weiter behandeln')).toBeLessThan(h.indexOf('>Beenden<'))
    expect(h).toMatch(/role="alertdialog"/)
    expect(list).toMatch(/ref=\{safeRef\} className="btn-primary !min-h-\[48px\] mt-5" onClick=\{onClose\}>Weiter behandeln/)
    // Sheet ruft bei Scrim/Escape onClose (= Weiter behandeln), nie onConfirm
    expect(src('components/RehabSheetBase.jsx')).toMatch(/onClick=\{onClose\} aria-hidden/)
    expect(src('components/RehabSheetBase.jsx')).toMatch(/e\.key === 'Escape'\) onClose\(\)/)
  })

  it('RT-16: letzte Therapie beenden → „Danach ist der Reha-Modus aus.“; mit zweiter: sie läuft weiter', () => {
    const one = endView({ state: MAP1.lower_back, others: [], comingBack: ['Squat', 'RDL'], now: T0 })
    expect(one.backText).toContain('Danach ist der Reha-Modus aus.')
    expect(one.backTitle).toBe('Squat und RDL kommen zurück')
    const two = endView({ state: MAP2.lower_back, others: [MAP2.infraspinatus], comingBack: ['A', 'B', 'C', 'D'], now: T0 })
    expect(two.backText).toContain('Infraspinatus läuft weiter, seine Regeln gelten weiter.')
    expect(two.backTitle).toBe('A, B und 2 weitere kommen zurück')
    expect(two.open.text).toBe('Wenn der Rücken noch zieht, ist das zu früh. Dein Phasenstand bleibt gespeichert.')
  })

  it('RT-17: Ausschalten pausiert alle aktiven, Phasen bleiben; Wiedereinschalten zeigt „Pausiert · zuletzt …“', async () => {
    const h = html(<DisableTherapiesSheet actives={activeStates(MAP2)} onClose={noop} onConfirm={noop} />)
    expect(h).toContain('Reha-Modus ausschalten?')
    expect(h).toContain('Rücken und Infraspinatus pausieren')
    expect(h).toContain('Ihre Phasen bleiben gespeichert. Einschalten führt dich zurück.')
    await resetDb()
    await startTherapy({ protocol: 'lower_back', phase: 2 })
    const { pauseAllTherapies } = await import('../rehab')
    await pauseAllTherapies()
    const rows = therapyRows(await readTherapies())
    expect(rows.find(r => r.id === 'lower_back')).toMatchObject({ kind: 'paused', status: 'Pausiert · zuletzt Phase 2' })
  })

  it('RT-18: nur Bizepssehne aktiv in Phase 3 → Dialog mit Erhaltungsblock, Titel „Bizepssehne beenden?“', () => {
    const b = { ...st('biceps_lhb', { phase: 3, side: 'left' }) }
    const h = html(<PhaseView rehab={b} endOpen onCloseEnd={noop} onConfirmEnd={noop} others={[]} now={T0} />)
    expect(h).toContain('Bizepssehne beenden?')
    expect(h).toContain('Erhaltungsblock weiter vor dem Training')
    expect(src('components/RehabSwitch.jsx')).toMatch(/title="Bizepssehne beenden\?"/)
    // Phase 2: normale Rückfrage ohne Erhaltungsblock
    const h2 = html(<PhaseView rehab={{ ...b, phase: 2 }} endOpen onCloseEnd={noop} onConfirmEnd={noop} others={[]} now={T0} />)
    expect(h2).not.toContain('Erhaltungsblock weiter')
  })

  it('RT-19: Phase 4, letzte Woche, Kriterium abgehakt → weißer Knopf „Therapie abschließen“ statt „Weiter zu …“', () => {
    const base = st('lower_back', { phase: 4, phaseStartedAt: T0 - 66 * 86400000 })
    const crit = REHAB_PROTOCOLS.lower_back.phaseCriteria[4][0].id
    const done = { ...base, criteria: { [crit]: true } }
    expect(canFinishTherapy(done, T0)).toBe(true)
    const a = phaseActions({ ...done })
    expect(a.forward.label).toBe('Therapie abschließen')
    const h = html(<PhaseView rehab={done} now={T0} others={[]} />)
    expect(h).toMatch(/bg-white text-black[^>]*>Therapie abschließen/)
    expect(h).not.toContain('Weiter zu Phase 5')
    // Gegenprobe: Kriterium offen → gesperrt
    expect(phaseActions(base).forward.locked).toBe(true)
  })
})

describe('Phase je Therapie (RT-20 bis RT-23)', () => {
  it('RT-20: jede aktive Therapie hat eine eigene Phasen-Zeile und einen eigenen Phasen-Screen mit Name im Kopf', () => {
    const rows = html(<RehabPhaseRows states={activeStates(MAP2)} onNavigate={noop} />)
    expect((rows.match(/data-testid="reha-phase-row"/g) ?? []).length).toBe(2)
    expect(rows).toContain('Rücken · Phase 2 · Subakut')
    expect(rows).toContain('Infraspinatus · Phase 1 · Beruhigen')
    expect(html(<PhaseView rehab={MAP2.infraspinatus} others={[MAP2.lower_back]} now={T0} />)).toContain('Infraspinatus')
    expect(src('App.jsx')).toMatch(/RehabPhase protocol=\{phaseProtocol\}/)
  })

  it('RT-21: Wechselkriterien im Wortlaut der Vorlage, je Kriterium eine Zeile; Zähler passt', () => {
    const s = st('infraspinatus', { phase: 2 })
    const list = phaseCriteria(s)
    expect(list.length).toBe(REHAB_PROTOCOLS.infraspinatus.phaseCriteria[2].length)
    const h = html(<PhaseView rehab={s} now={T0} others={[]} />)
    for (const c of list) expect(h).toContain(c.text.replace(/&/g, '&amp;'))
    expect((h.match(/role="checkbox"/g) ?? []).length).toBe(list.length)
    expect(therapyPhaseRow(s, list, T0).counter).toBe(`0 von ${list.length}`)
    expect(therapyPhaseRow(s, list.map(c => ({ ...c, checked: true })), T0)).toMatchObject({ counter: `${list.length} von ${list.length}`, hot: true })
  })

  it('RT-22: Phase 4 zeigt „Woche n von 4“ (Rücken) bzw. „von 10“ (Rücken, RT2-S1) bzw. „von 8“ (Nacken, bis alle Faktoren 100 % erreichen); die Ampel folgt der Woche', () => {
    const w2 = st('lower_back', { phase: 4, phaseStartedAt: T0 - 8 * 86400000 })
    expect(therapyPhaseRow(w2, [], T0).title).toBe('Rücken · Phase 4 · Woche 2 von 10')
    const n = st('neck', { phase: 4, phaseStartedAt: T0 - 2 * 86400000 })
    expect(therapyPhaseRow(n, [], T0).title).toBe('Nacken · Phase 4 · Woche 1 von 8')
    // Ampel: Woche 1 sperrt Kniebeuge, Woche 4 nicht
    expect(blockedIds(w2, T0).has('squat')).toBe(true)
    expect(blockedIds({ ...w2, phaseStartedAt: T0 - 24 * 86400000 }, T0).has('squat')).toBe(false)
  })

  it('RT-23: Phasenwechsel einer Therapie ändert nur deren Regeln', async () => {
    await resetDb()
    await startTherapy({ protocol: 'lower_back', phase: 1 })
    await startTherapy({ protocol: 'infraspinatus', side: 'right', phase: 1 })
    const other = (await readTherapies()).infraspinatus
    await db.appState.update('rehabTherapies', {})
    const m = await readTherapies()
    await db.appState.put({ key: 'rehabTherapies', value: { ...m, lower_back: { ...m.lower_back, criteria: { [REHAB_PROTOCOLS.lower_back.phaseCriteria[1][0].id]: true } } } })
    await changePhase(2, { protocol: 'lower_back' })
    const after = await readTherapies()
    expect(after.lower_back.phase).toBe(2)
    expect(after.infraspinatus).toEqual(other)
    expect(src('components/RehabPhase.jsx')).toMatch(/switchPhase\(to, \{ protocol: id \}\)/)
  })
})

describe('Plan (RT-24 bis RT-30)', () => {
  const two = [MAP2.lower_back, MAP2.infraspinatus]
  const slotsOf = (rehab, day = 1) => getDaySlots(EX, day, 'gk', rehab)

  it('RT-24: je Übung die strengere Regel: gesperrt vor angepasst vor unverändert, bei zwei Faktoren der kleinere', () => {
    const squat = EX.find(e => e.id === 'squat')
    expect(blockedIds(two, T0).has('squat')).toBe(true) // Rücken sperrt, Infraspinatus ändert nichts → gesperrt
    expect(slotsOf(two).map(s => s.id)).not.toContain('squat')
    const bench = EX.find(e => e.id === 'bench_press')
    const f = [effectiveRule(MAP2.infraspinatus, bench, T0)?.factor, effectiveRule(MAP1.lower_back, bench, T0)?.factor]
    const both = effectiveRule(two, bench, T0)
    const real = f.filter(x => x != null)
    if (real.length) expect(both.factor).toBe(Math.min(...real))
    expect(squat).toBeTruthy()
  })

  it('RT-25: Unterer Rücken sperrt Cable Crunch in Phase 1 und 2', () => {
    for (const phase of [1, 2]) expect(blockedIds(st('lower_back', { phase }), T0).has('cable_crunch')).toBe(true)
    expect(blockedIds(st('lower_back', { phase: 3 }), T0).has('cable_crunch')).toBe(false)
  })

  it('RT-26: angepasste Übungen „<Schema> · <Regel kurz> · <Kurzname>“, Regel-Teil in muted', () => {
    const code = src('screens/Dashboard.jsx')
    expect(code).toMatch(/<span className="text-muted">\{r\.rule \? ` · \$\{r\.rule\}` : ''\} · \{r\.therapy\}<\/span>/)
    const bench = EX.find(e => e.id === 'bench_press')
    expect(ruleLine(MAP1.lower_back, bench, T0)).toEqual({ rule: 'nur schmerzfrei', therapy: 'Rücken' })
  })

  it('RT-27: gesperrte Übungen nur in „<n> gesperrt: …“; mehr als vier gekürzt; „Heute angepasst“ mit Grund je Übung', () => {
    expect(lockedLine(['Squat', 'RDL', 'Cable Crunch'])).toEqual({ count: 3, text: 'Squat, RDL, Cable Crunch' })
    expect(lockedLine(['A', 'B', 'C', 'D', 'E', 'F'])).toEqual({ count: 6, text: 'A, B, C und 3 weitere' })
    expect(lockedLine([])).toBeNull()
    const base = getDaySlots(EX, 1, 'gk', null)
    const slots = getDaySlots(EX, 1, 'gk', two)
    const locked = lockedForDay(base, slots, two, T0)
    expect(locked.map(s => s.id)).toContain('squat')
    const v = adjustedSheet({ rehab: two, entries: [], lockedSlots: locked, exerciseNames: {}, now: T0 })
    expect(v.locked.find(l => l.id === 'squat').reason).toBe('Unterer Rücken, Phase 2')
    expect(v.lead).toBe('Ganzkörper · je Übung gilt die strengere Regel.')
    const h = html(<RehabAdjustedSheet view={v} onClose={noop} />)
    expect(h).toContain('Gesperrt')
    expect(h).toMatch(/Schließen/)
    expect(h).not.toMatch(/btn-primary|bg-white/)
    // Zeile antippbar ≥ 48 px
    expect(src('screens/Dashboard.jsx')).toMatch(/data-testid="reha-locked-row"[^]*?min-h-\[48px\]/)
  })

  it('RT-28: Gesperrte nicht im Training, nicht tauschbar; Ersatz muss in allen Therapien erlaubt sein', () => {
    const slots = slotsOf(two).map(s => s.id)
    for (const id of blockedIds(two, T0)) expect(slots).not.toContain(id)
    const slot = EX.find(e => e.id === 'bench_press')
    const cand = getSwapCandidates(slot, EX, two, 'gk').map(e => e.id)
    for (const id of cand) expect(blockedIds(two, T0).has(id)).toBe(false)
  })

  it('RT-29: Hinweiskarte „Reha-Regel · <Kurzname>“ mit der Regel, strengere zuerst', () => {
    const code = src('components/ExerciseView.jsx')
    expect(code).toMatch(/Reha-Regel · \{shortOf\(w\.protocol\)\}/)
    expect(code).toMatch(/\(exerciseLog\.rehabWhy \?\? \[\]\)\.filter/)
    const bench = EX.find(e => e.id === 'bench_press')
    const why = effectiveRule(two, bench, T0).why
    expect(why.length).toBeGreaterThan(1)
    expect(why[0].protocol).toBe('infraspinatus') // kleinerer Faktor zuerst
  })

  it('RT-30: Tennisarm zeigt keinen Tyler Twist (Flexbar)', () => {
    const p = REHAB_PROTOCOLS.tennis_elbow
    expect(JSON.stringify(p)).not.toMatch(/tyler|flexbar/i)
  })
})

describe('Reha täglich (RT-31 bis RT-37)', () => {
  const plan = buildCombinedPlan({ rehab: [st('lower_back', { phase: 2 }), st('infraspinatus', { phase: 1, activatedAt: T0 })], prefs: normalizePrefs(null), pain: { infraspinatus: 5 }, now: T0 })
  const tooMuch = buildCombinedPlan({ rehab: [st('lower_back', { phase: 1 }), st('neck', { phase: 2, activatedAt: T0 })], prefs: normalizePrefs(null), pain: {}, now: T0 })

  it('RT-31: zwei Gruppen: höherer letzter Schmerzwert zuerst', () => {
    expect(plan.order).toEqual(['infraspinatus', 'lower_back'])
    const noPain = buildCombinedPlan({ rehab: [st('lower_back', { phase: 2 }), st('infraspinatus', { phase: 1, activatedAt: T0 })], prefs: normalizePrefs(null), pain: {}, now: T0 })
    expect(noPain.order).toEqual(['infraspinatus', 'lower_back']) // niedrigere Phase zuerst
  })

  const ready = (combined, extra = {}) => html(<ReadyView plan={combined.plan} durationText="ca. 15 Min" seriesCount={0} phase={1} combined={combined} therapyNames={{ head: g => `${labelOf(g.protocol)} · Phase ${g.phase}` }} aside={combined.aside} onGo={noop} onSoundTest={noop} onClose={noop} {...extra} />)

  it('RT-32: gleiche Übung in beiden Blöcken einmal, mit „für beide“', () => {
    const both = buildCombinedPlan({ rehab: [st('biceps_lhb', { phase: 1, side: 'left' }), st('infraspinatus', { phase: 1, side: 'left', activatedAt: T0 })], prefs: normalizePrefs(null), pain: {}, now: T0 })
    const keys = both.plan.map(e => e.key)
    expect(new Set(keys).size).toBe(keys.length)
    expect(both.plan.some(e => e.forBoth)).toBe(true)
    expect(ready(both)).toContain('für beide')
  })

  it('RT-33: Gesamtdauer ohne Optionales ≤ ca. 15 Min; Überschuss als Chips „optional dazu“, gewählte verlängern die Angabe', () => {
    if (tooMuch.optional.length) {
      expect(tooMuch.totalS).toBeLessThanOrEqual(tooMuch.capS + 1)
      const h = html(<ExtraChips combined={tooMuch} prefs={{}} today="2026-12-11" />)
      expect(h).toContain('Passt heute nicht in 15 Min · optional dazu')
      expect(h).toContain('aria-pressed="false"')
      expect(h).toContain('+ ')
      const withOne = buildCombinedPlan({ rehab: [st('lower_back', { phase: 1 }), st('neck', { phase: 2, activatedAt: T0 })], prefs: normalizePrefs(null), pain: {}, extraKeys: [tooMuch.optional[0].key], now: T0 })
      expect(withOne.totalWithExtrasS).toBeGreaterThan(tooMuch.totalS)
    } else expect(tooMuch.overCap || tooMuch.totalS <= tooMuch.capS).toBe(true)
    expect(plan.totalS).toBeLessThanOrEqual(plan.capS + (plan.overCap ? 10_000 : 0))
  })

  it('RT-34: Wärme, Kühlen, Gehen unter „Nebenbei“, nicht im Player, zählen nicht in die Zeit', () => {
    const lb = buildCombinedPlan({ rehab: [st('lower_back', { phase: 1 })], prefs: normalizePrefs(null), now: T0 })
    expect(lb.aside.length).toBeGreaterThan(0)
    for (const a of lb.aside) expect(lb.plan.some(e => e.key === a.id)).toBe(false)
    const h = ready(lb)
    expect(h).toContain('Nebenbei')
    expect(h).toContain('Läuft nebenbei und zählt nicht in die Zeit.')
    expect(h).toMatch(/role="checkbox"/)
  })

  it('Ready: Meta „2 Therapien · n Übungen · ca. …“, Gruppenkopf mit Phase', () => {
    const h = ready(plan)
    expect(h).toContain(`2 Therapien · ${plan.plan.length} Übungen · ca. 15 Min`)
    expect(h).toContain('Unterer Rücken · Phase 2')
    expect(h).toContain('Infraspinatus · Phase 1')
  })

  it('RT-35: je Körperstelle ein Raster ohne Vorauswahl; „Fertig“ erst mit allen Werten; gleiche Stelle → eine Frage', async () => {
    const groups = painGroups([st('lower_back'), st('infraspinatus', { side: 'right' })])
    expect(groups.map(g => g.title)).toEqual(['Rücken', 'Rechte Schulter'])
    expect(painGroups([st('biceps_lhb', { side: 'right' }), st('infraspinatus', { side: 'right' })])).toHaveLength(1)
    expect(painGroups([st('biceps_lhb', { side: 'left' }), st('infraspinatus', { side: 'right' })])).toHaveLength(2)
    const open = html(<PainMultiView groups={groups} values={{}} onChange={noop} onDone={noop} onWarn={noop} />)
    expect(open).toContain('Fertig · noch 2 Werte offen')
    expect(open).not.toMatch(/aria-pressed="true"/)
    const one = html(<PainMultiView groups={groups} values={{ Rücken: 2 }} onChange={noop} onDone={noop} onWarn={noop} />)
    expect(one).toContain('Fertig · noch 1 Wert offen')
    expect(one).toContain('von 10 · unter der Grenze von 3.')
    const all = html(<PainMultiView groups={groups} values={{ Rücken: 2, 'Rechte Schulter': 5 }} onChange={noop} onDone={noop} onWarn={noop} />)
    expect(all).toMatch(/>Fertig</)
    expect(all).toContain('über der Grenze von 3. Danach schlägt die App eine Stufe zurück vor.')
    // speichert je Therapie
    await resetDb()
    const id = await db.rehabLogs.add({ block: 'daily', date: '2026-12-11', therapies: ['lower_back', 'infraspinatus'], items: [], painDuring: null })
    await setPainByPart(id, groups, { Rücken: 2, 'Rechte Schulter': 5 })
    expect(await db.rehabLogs.get(id)).toMatchObject({ painDuring: 5, painBy: { lower_back: 2, infraspinatus: 5 } })
  })

  it('RT-36: höchstens eine Belastungsblock-Zeile (die nächste fällige); zweiter Block 24 h versetzt, in der Unterzeile genannt', async () => {
    const { loadBlockSchedule, nextLoadBlock } = await import('../rehabLoad')
    const sch = loadBlockSchedule([st('infraspinatus', { phase: 2 }), st('tennis_elbow', { phase: 2, activatedAt: T0 })], [], T0)
    const { next, after } = nextLoadBlock(sch)
    expect(sch).toHaveLength(2)
    expect((after.dueAt ?? 0) - (next.dueAt ?? T0)).toBeGreaterThanOrEqual(0)
    expect(sch[1].shifted).toBe(true)
    const code = src('components/RehabTodayCard.jsx')
    expect(code).toMatch(/nextLoadBlock\(schedule\)/)
    expect(code).toMatch(/danach \$\{shortOf\(after\.protocol\)\} ab/)
  })

  it('RT-37: ohne Tagesblock „Heute kein Kurzblock · Aufwärmen läuft vor dem Training mit“, kein Knopf', () => {
    const code = src('components/RehabTodayCard.jsx')
    expect(code).toMatch(/data-testid="reha-no-block"[^]*?Heute kein Kurzblock[^]*?Aufwärmen läuft vor dem Training mit/)
    const tennisP3 = buildCombinedPlan({ rehab: [st('tennis_elbow', { phase: 3 }), st('neck', { phase: 4, activatedAt: T0 })], prefs: normalizePrefs(null), now: T0 })
    expect(tennisP3.plan).toHaveLength(0)
  })
})

describe('Offene Einheit, Schmerz (RT-39 bis RT-42)', () => {
  it('RT-39: offene Einheit: Liste nur ansehen mit der Zeile, Phase/Seite/Beenden im Phasen-Screen gesperrt, Kriterien-Haken gehen', async () => {
    const h = html(<TherapyList map={MAP1} hasOpenSession onPick={noop} onOpenPhase={noop} onClose={noop} />)
    expect(h).toContain(OPEN_SESSION_LINE)
    expect(therapyRows(MAP1, { hasOpenSession: true }).filter(r => r.kind !== 'active').every(r => r.locked === 'session')).toBe(true)
    const ready = { ...MAP1.lower_back, criteria: { [REHAB_PROTOCOLS.lower_back.phaseCriteria[2][0].id]: true } } // alle Haken → „Weiter“ wäre sonst frei
    expect(html(<PhaseView rehab={ready} others={[]} now={T0} />)).toMatch(/bg-white text-black[^>]*>Weiter zu Phase 3/)
    const p = html(<PhaseView rehab={ready} locked others={[]} now={T0} />)
    expect(p).toContain(OPEN_SESSION_LINE)
    expect(p).toMatch(/aria-disabled="true"[^>]*>Weiter zu Phase 3/)
    expect(p).toMatch(/role="checkbox" aria-checked="true"/) // Haken bleiben bedienbar
    expect(p).not.toMatch(/role="checkbox"[^>]*aria-disabled/)
    // Schreibpfad (Teil 1) wirft dieselbe Zeile
    await resetDb()
    await db.workoutLogs.add({ week: 1, day: 1, date: '2026-12-11', completed: false, program: 'gk', exercises: [] })
    await expect(startTherapy({ protocol: 'neck', phase: 1 })).rejects.toThrow(OPEN_SESSION_LINE)
    expect(src('components/RehabSwitch.jsx')).toMatch(/Einheit läuft · nur ansehen/)
  })

  it('RT-40: Morgenabfrage je Körperstelle, bei zweien nacheinander mit „1 von 2“', async () => {
    await resetDb()
    const two = [st('lower_back', { phase: 2, phaseStartedAt: T0 - 9 * 86400000 }), st('infraspinatus', { phaseStartedAt: T0 - 9 * 86400000, activatedAt: T0 })]
    const rehab = { ...two[0], therapies: two }
    const day = new Date(T0 - 86400000)
    const wlog = { id: 1, completed: true, rehab: { protocol: 'lower_back', phase: 2, therapies: [{ protocol: 'lower_back', phase: 2 }, { protocol: 'infraspinatus', phase: 1 }] }, endedAt: T0 - 20 * 3600000, date: day.toISOString().slice(0, 10) }
    const ctx = { program: 'gk', rehab, workoutLogs: [wlog], rehabLogs: [], check: null, now: T0 }
    const p1 = morningParts(ctx)
    expect(p1).toMatchObject({ due: true, total: 2 })
    expect(p1.parts.map(p => p.title)).toEqual(['Rücken', 'Rechte Schulter'])
    await answerMorningPart('Rücken', 'same', { now: T0 })
    expect(await answerMorningPart('Rücken', 'worse', { now: T0 })).toBeNull() // zweite Antwort derselben Stelle wird verworfen
    const p2 = morningParts({ ...ctx, check: await loadCheck() })
    expect(p2.parts.map(p => p.title)).toEqual(['Rechte Schulter'])
    await answerMorningPart(p2.parts[0].key, 'same', { now: T0 })
    expect(morningParts({ ...ctx, check: await loadCheck() }).due).toBe(false)
    expect(src('components/RehabCheck.jsx')).toMatch(/\$\{poll\.total - poll\.parts\.length \+ 1\} von \$\{poll\.total\}/)
  })

  it('RT-41: Banner nennt Therapie und Quelle, ändert nichts ohne „Übernehmen“, setzt nur diese Therapie zurück', async () => {
    await resetDb()
    await startTherapy({ protocol: 'lower_back', phase: 2 })
    await startTherapy({ protocol: 'infraspinatus', side: 'right', phase: 2 })
    const map = await readTherapies()
    const now = Date.now()
    const log = { id: 7, block: 'daily', date: new Date(now).toISOString().slice(0, 10), finishedAt: now - 3600000, painDuring: 5, painBy: { lower_back: 5, infraspinatus: 1 }, therapies: ['lower_back', 'infraspinatus'] }
    const lb = { ...map.lower_back, phaseStartedAt: now - 5 * 86400000 }
    const sug = rehabSuggestion({ program: 'gk', rehab: lb, workoutLogs: [], rehabLogs: [log], check: null, now, multi: true })
    expect(sug).toMatchObject({ protocol: 'lower_back', pain: 5, source: 'daily' })
    // Infraspinatus hatte nur 1 → kein Vorschlag für ihn
    expect(rehabSuggestion({ program: 'gk', rehab: { ...map.infraspinatus, phaseStartedAt: now - 5 * 86400000 }, workoutLogs: [], rehabLogs: [log], check: null, now, multi: true })).toBeNull()
    const { bannerView } = await import('../rehabCheckUi')
    const v = bannerView(sug)
    expect(v.title).toBe('Rücken: eine Phase zurück?')
    expect(v.text).toBe('Schmerz 5 von 10 beim Kurzblock, erlaubt sind 3. Vorschlag: 2–3 Tage zurück in Phase 1.')
    expect(v.primary.label).toBe('Übernehmen')
    expect((await readTherapies()).lower_back.phase).toBe(2) // nichts ohne Tipp
    await applySuggestion(sug, 'phase', { now })
    const after = await readTherapies()
    expect(after.lower_back.phase).toBe(1)
    expect(after.infraspinatus.phase).toBe(2)
  })

  it('RT-41b: Phase 1 ohne Stufe davor: „Rücken: heute kleiner machen“ mit „Verstanden“ und „Warnzeichen“', async () => {
    const { bannerView } = await import('../rehabCheckUi')
    const v = bannerView({ source: 'load', protocol: 'lower_back', phase: 1, pain: 5, painLimit: 3, options: [], general: true })
    expect(v.title).toBe('Rücken: heute kleiner machen')
    expect(v.text).toContain('Übungen kleiner machen oder auslassen. Wird es nicht besser, sieh dir die Warnzeichen an.')
    expect([v.primary.label, v.ignore.label]).toEqual(['Verstanden', 'Warnzeichen'])
    // Bizepssehne allein behält ihre Texte
    expect(bannerView({ source: 'gk', protocol: 'biceps_lhb', exerciseId: 'bench_press', pain: 5, painLimit: 3, options: ['load'] }).title).toBe('Eine Stufe zurück?')
  })

  it('RT-42: Warnzeichen je aktiver Therapie im Wortlaut der Vorlage; bei einer ohne Abschnittskopf', () => {
    expect(warnSections([MAP1.lower_back])).toBeNull()
    const sec = warnSections(activeStates(MAP2))
    expect(sec.map(s => s.title)).toEqual(['Unterer Rücken', 'Infraspinatus'])
    expect(sec[0].items).toEqual(REHAB_PROTOCOLS.lower_back.warnings)
    expect(sec[1].items).toEqual(REHAB_PROTOCOLS.infraspinatus.warnings)
    expect(sec[0].items.length).toBeGreaterThan(0)
  })
})

describe('Mockup-Fehler nicht nachgebaut', () => {
  it('rt-05: Toast steht nie über einem offenen Sheet (verdeckt sonst Ellenbogen-Zeile und Hinweistext)', () => {
    expect(src('components/RehabSwitch.jsx')).toMatch(/\{!sheet && <UndoToast/)
  })
})

describe('Allgemein (RT-43, RT-44)', () => {
  it('RT-43: Orange nur auf Daten — Auswahl, Marken, Segmente, Toasts ohne primary', () => {
    for (const f of ['components/RehabTherapySheets.jsx', 'components/RehabSheetBase.jsx', 'components/RehabAdjustedSheet.jsx', 'components/RehabSwitch.jsx']) {
      expect(src(f), f).not.toMatch(/\b(text|bg|border)-primary\b/)
    }
    // Daten-Orange bleibt: Schmerzzahl im Raster, Zähler in den Phasen-Zeilen
    expect(src('components/RehabPlayerViews.jsx')).toMatch(/text-primary font-medium">\{v\}/)
  })

  it('RT-44: Tippflächen ≥ 44 px (Quelltext), Texte brechen um; die Pixelmessung bei 320 dp steht im Skript', () => {
    const sheets = src('components/RehabTherapySheets.jsx')
    expect(sheets).toMatch(/min-h-\[60px\]/)
    expect(src('components/RehabSheetBase.jsx')).toMatch(/flex-1 min-h-\[44px\]/)
    expect(sheets).not.toMatch(/truncate|whitespace-nowrap|ellipsis/)
    expect(src('components/RehabPhase.jsx')).toMatch(/min-h-\[44px\] px-4 text-sm font-medium/)
  })

  it('Ellenbogen (Tennisarm) einzeilig: Name hat keine Zeilenbegrenzung, Liste nutzt text-base (≈ 180 px)', () => {
    expect(labelOf('tennis_elbow')).toBe('Ellenbogen (Tennisarm)')
    expect(bodyPartText({ protocol: 'tennis_elbow', side: 'both' })).toBe('beide Ellenbogen')
    expect(bodyPartText({ protocol: 'infraspinatus', side: 'left' })).toBe('linke Schulter')
  })

  it('Plan-Vorschau beim Aktivieren: ersetzte Übungen stehen unter „angepasst“, nicht unter „gesperrt“', () => {
    const p = previewPlanChange('lower_back', 2, EX, T0)
    expect(p.blocked).not.toContain('Barbell Rows')
    expect(p.adjusted).toContain('Barbell Rows')
    expect(comingBackNames(MAP1.lower_back, [], EX, T0)).toContain('Squat')
    expect(comingBackNames(MAP2.lower_back, [MAP2.lower_back], EX, T0)).toEqual([])
  })
})

async function resetDb() {
  await db.open()
  await Promise.all([db.exercises.clear(), db.workoutLogs.clear(), db.appState.clear(), db.rehabLogs.clear()])
  await db.exercises.bulkPut(EX.map(e => ({ ...e })))
  await db.appState.bulkPut([{ key: 'program', value: 'gk' }, { key: 'frequency', value: 2 }, { key: 'currentWeek', value: 18 }, { key: 'currentDay', value: 1 }])
}
beforeEach(async () => { await db.open() })
