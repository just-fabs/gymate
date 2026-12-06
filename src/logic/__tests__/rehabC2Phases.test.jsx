process.env.TZ = 'Europe/Berlin'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, it, expect, beforeEach } from 'vitest'
import { vi } from 'vitest'
import { db, getState } from '../../db/database'
import { resetFakeDb } from './fakeDb'
import { changePhase, setCriterion, undoPhaseChange } from '../rehab'
import {
  phaseActions, phaseHeader, undoToast, UNDO_MS, switchPhase, undoSwitch, endDialogInfo, endRehab,
  END_DIALOG_DEFAULT, loadRow, maintenanceRow, phaseRow, shortDate, dateTimeLabel, erhaltSummary,
} from '../rehabPhaseUi'
import { PhaseView } from '../../components/RehabPhase'
import { EndRehabSheet } from '../../components/RehabSwitch'
import { CardRow } from '../../components/RehabTodayCard'

vi.mock('../../db/database', async importOriginal => (await import('./fakeDb')).mockDatabase(importOriginal))

const at = (y, m, d, h = 10, min = 0) => new Date(y, m - 1, d, h, min).getTime()
const reha = (over = {}) => ({
  active: true, protocol: 'biceps_lhb', phase: 1, side: 'right',
  startedAt: at(2026, 11, 22), phaseStartedAt: at(2026, 11, 22), frozenTMs: {}, ...over,
})
async function seed(rehab, extra = []) {
  resetFakeDb(db)
  await db.appState.bulkPut([{ key: 'program', value: 'gk' }, { key: 'rehab', value: rehab }, ...extra])
}
const html = props => renderToStaticMarkup(<PhaseView now={at(2026, 11, 25)} {...props} />)

describe('Sperre „Weiter“ (Phase 1)', () => {
  it('gesperrt mit offenem Kriterium, Text nennt die Zahl; aktiv mit allen Haken', () => {
    const open = phaseActions(reha({ criteria: { p1_daily_pain: true } })).forward
    expect(open.locked).toBe(true)
    expect(open.label).toBe('Weiter zu Phase 2 · 1 Kriterium offen')
    expect(phaseActions(reha()).forward.label).toBe('Weiter zu Phase 2 · 2 Kriterien offen')
    const ok = phaseActions(reha({ criteria: { p1_daily_pain: true, p1_iso_pain_free: true } })).forward
    expect(ok.locked).toBe(false)
    expect(ok.label).toBe('Weiter zu Phase 2')
  })
  it('Ansicht: gesperrter Knopf trägt aria-disabled, aktiver nicht', () => {
    const locked = html({ rehab: reha() })
    expect(locked).toMatch(/aria-disabled="true"[^>]*>Weiter zu Phase 2 · 2 Kriterien offen/)
    const ready = html({ rehab: reha({ criteria: { p1_daily_pain: true, p1_iso_pain_free: true } }) })
    expect(ready).toMatch(/aria-disabled="false"[^>]*>Weiter zu Phase 2</)
  })
  it('Klick auf gesperrten Knopf ruft nichts auf (Logik: changePhase wirft)', async () => {
    await seed(reha())
    await expect(switchPhase(2)).rejects.toThrow()
    expect((await getState('rehab')).phase).toBe(1)
  })
  it('Kriterien sind Haken-Zeilen mit aria-checked, Phase 1 ohne Zurück', () => {
    const h = html({ rehab: reha({ criteria: { p1_daily_pain: true } }) })
    expect(h.match(/role="checkbox"/g)).toHaveLength(2)
    expect(h).toMatch(/role="checkbox" aria-checked="true"/)
    expect(h).not.toMatch(/Zurück zu Phase/)
    expect(h).toContain('Seit So 22.11. · Woche 1')
    expect(h).toContain('Betroffene Seite')
    expect(h).toContain('rechts')
  })
  it('Phase 2: „Zurück zu Phase 1“ immer sichtbar, auch bei offenen Kriterien', () => {
    expect(html({ rehab: reha({ phase: 2 }) })).toContain('Zurück zu Phase 1')
  })
})

describe('Phase 3: Reha beenden', () => {
  it('statt „Weiter“ der Knopf „Reha beenden“, Zurück zu Phase 2', () => {
    const a = phaseActions(reha({ phase: 3 }))
    expect(a.forward).toMatchObject({ kind: 'end', locked: false, label: 'Reha beenden' })
    expect(a.back.label).toBe('Zurück zu Phase 2')
    expect(html({ rehab: reha({ phase: 3 }) })).not.toMatch(/Weiter zu Phase/)
  })
  it('Dialog „Reha beenden?“: Erhaltungsblock Standard AN, „empfohlen bis“ = Start + 3 Monate', () => {
    expect(END_DIALOG_DEFAULT.keepMaintenance).toBe(true)
    const info = endDialogInfo(reha({ phase: 3 }))
    expect(info.keepMaintenance).toBe(true)
    expect(info.untilLabel).toBe('22.02.')
    const h = renderToStaticMarkup(<EndRehabSheet rehab={reha({ phase: 3 })} onClose={() => {}} onConfirm={() => {}} />)
    expect(h).toContain('Reha beenden?')
    expect(h).toMatch(/role="switch" aria-checked="true"/)
    expect(h).toContain('Erhaltungsblock weiter vor dem Training')
    expect(h).toContain('empfohlen bis 22.02.')
  })
  it('Bestätigen mit Standard → Reha aus, Status Reha-Erhalt aktiv', async () => {
    await seed(reha({ phase: 3 }))
    await endRehab({ keepMaintenance: END_DIALOG_DEFAULT.keepMaintenance, now: at(2026, 12, 6) })
    expect((await getState('rehab')).active).toBe(false)
    const m = await getState('rehabMaintenance')
    expect(m).toMatchObject({ active: true, recommendedUntil: '2027-02-22' })
    expect(erhaltSummary(m)).toBe('Beendet · Erhalt läuft') // Datum nur in der Erhaltungsblock-Zeile (UX Soll 8)
  })
  it('Schalter aus im Dialog → kein Erhalt-Eintrag', async () => {
    await seed(reha({ phase: 3 }), [{ key: 'rehabMaintenance', value: { active: true, since: 1 } }])
    await endRehab({ keepMaintenance: false })
    expect((await getState('rehab')).active).toBe(false)
    expect(await getState('rehabMaintenance')).toBeUndefined()
  })
  it('endRehab außerhalb Phase 3 wirft und ändert nichts', async () => {
    await seed(reha({ phase: 2 }))
    await expect(endRehab({})).rejects.toThrow()
    expect((await getState('rehab')).active).toBe(true)
  })
})

describe('Rückgängig-Toast', () => {
  it('erscheint nach dem Wechsel, 8 s lang, dann weg', async () => {
    await seed(reha({ criteria: { p1_daily_pain: true, p1_iso_pain_free: true } }))
    const t0 = at(2026, 12, 6)
    const next = await changePhase(2, { now: t0 })
    expect(undoToast(next, t0 + 1000)).toMatchObject({ to: 2, text: 'Jetzt Phase 2' })
    expect(undoToast(next, t0 + UNDO_MS - 1)).not.toBeNull()
    expect(undoToast(next, t0 + UNDO_MS)).toBeNull()
    expect(undoToast(reha(), t0)).toBeNull()
  })
  it('Ansicht zeigt „Jetzt Phase 2“ + Rückgängig nur mit Toast', () => {
    const rehab = reha({ phase: 2, lastChange: { from: 1, to: 2, at: at(2026, 11, 25), prev: {} } })
    const t = undoToast(rehab, at(2026, 11, 25) + 500)
    expect(html({ rehab, toast: t })).toMatch(/Jetzt Phase 2[\s\S]*Rückgängig/)
    expect(html({ rehab })).not.toContain('Rückgängig')
  })
  it('Rückgängig stellt Phase, Phasenstart und Haken wieder her', async () => {
    const start = at(2026, 11, 22)
    await seed(reha({ phaseStartedAt: start, criteria: { p1_daily_pain: true, p1_iso_pain_free: true } }))
    await changePhase(2, { now: at(2026, 12, 6) })
    expect((await getState('rehab')).phase).toBe(2)
    await undoSwitch()
    const r = await getState('rehab')
    expect(r.phase).toBe(1)
    expect(r.phaseStartedAt).toBe(start)
    expect(r.criteria).toEqual({ p1_daily_pain: true, p1_iso_pain_free: true })
    expect(r.lastChange).toBeUndefined()
  })
})

describe('Karte „Reha heute“: Zeilen C/D/E', () => {
  const p2 = reha({ phase: 2 })
  const log = finishedAt => ({ block: 'load', date: '2026-12-08', status: 'done', finishedAt, items: [] })
  it('C: letzte Durchführung Di 8.12., 18:40 → „fällig ab Do 10.12., 18:40“', () => {
    const last = at(2026, 12, 8, 18, 40)
    const row = loadRow(p2, [log(last)], at(2026, 12, 9, 9, 0))
    expect(row).toMatchObject({ state: 'waiting', dueLabel: 'Do 10.12., 18:40', sub: 'alle 2 Tage · ca. 20 Min' })
  })
  it('D: ab genau 48 h „jetzt fällig“, auch ohne bisherigen Block', () => {
    const last = at(2026, 12, 8, 18, 40)
    expect(loadRow(p2, [log(last)], at(2026, 12, 10, 18, 40)).state).toBe('due')
    expect(loadRow(p2, [log(last)], at(2026, 12, 10, 18, 39)).state).toBe('waiting')
    expect(loadRow(p2, [], at(2026, 12, 9)).state).toBe('due')
  })
  it('Phase 1 und 3 haben keine Belastungsblock-Zeile', () => {
    expect(loadRow(reha(), [], Date.now())).toBeNull()
    expect(loadRow(reha({ phase: 3 }), [], Date.now())).toBeNull()
  })
  it('E: Erhaltungsblock-Info mit Übungszahl und „empfohlen bis“; Zähler orange ab > 0', () => {
    expect(maintenanceRow(reha({ phase: 3 }), null).sub).toBe('läuft vor dem Training mit · 3 Übungen · empfohlen bis 22.02.')
    expect(phaseRow(reha({ phase: 2, criteria: { p2_ecc_curl: true } }))).toMatchObject({ title: 'Phase 2 · Aufbauen', sub: 'Kriterien für Phase 3', counter: '1 von 2', hot: true })
    expect(phaseRow(reha()).hot).toBe(false)
  })
  it('Zeile: tippbar = button mit Chevron, Info = div ohne Chevron', () => {
    const tap = renderToStaticMarkup(<CardRow title="Belastungsblock" onClick={() => {}} />)
    expect(tap).toMatch(/^<button/)
    expect(tap).toContain('<svg')
    const info = renderToStaticMarkup(<CardRow title="Erhaltungsblock" />)
    expect(info).toMatch(/^<div/)
    expect(info).not.toContain('<svg')
  })
  it('Datumsformat', () => {
    expect(shortDate(at(2026, 11, 22))).toBe('So 22.11.')
    expect(dateTimeLabel(at(2026, 12, 10, 18, 40))).toBe('Do 10.12., 18:40')
  })
})

describe('Seite', () => {
  it('Ansicht: Auswahl nur bei geöffnetem Textknopf, links wird angezeigt', () => {
    expect(html({ rehab: reha({ side: 'left' }) })).toMatch(/Betroffene Seite<\/span><span class="flex[^>]*><span class="text-base">links</)
    expect(html({ rehab: reha(), sideOpen: false })).not.toContain('aria-label="Betroffene Seite"')
    expect(html({ rehab: reha(), sideOpen: true })).toContain('aria-label="Betroffene Seite"')
  })
})
