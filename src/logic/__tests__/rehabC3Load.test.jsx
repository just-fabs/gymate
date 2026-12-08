process.env.TZ = 'Europe/Berlin'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { db } from '../../db/database'
import { resetFakeDb } from './fakeDb'
import { saveRun, getLogs, setPain } from '../rehabStore'
import { loadBlockPlan, loadBlockDue, eccentricSuggestion, HOUR_MS, ECCENTRIC_ID } from '../rehabLoad'
import { maintenanceBlockFor } from '../rehab'
import {
  initItems, toggleItem, toggleSet, stepWeight, buildLoadRun, once, doneCount, openCount, lastEccentricKg,
  maintenancePlan, EARLY_HINT,
} from '../rehabLoadRun'
import LoadBlockView from '../../components/LoadBlockView'
import MaintenanceBlock from '../../components/MaintenanceBlock'

vi.mock('../../db/database', async importOriginal => (await import('./fakeDb')).mockDatabase(importOriginal))

const at = (y, m, d, h = 10, min = 0) => new Date(y, m - 1, d, h, min).getTime()
const reha = (over = {}) => ({
  active: true, protocol: 'biceps_lhb', phase: 2, side: 'right',
  startedAt: at(2026, 11, 22), phaseStartedAt: at(2026, 12, 1), frozenTMs: {}, ...over,
})
const NOW = at(2026, 12, 10, 19)
beforeEach(() => resetFakeDb(db))

const plan = loadBlockPlan(reha())
const finished = items => {
  let list = initItems(plan)
  for (const id of items) list = toggleItem(list, id)
  return list
}
const run = (items, weightKg, over = {}) =>
  buildLoadRun({ items, weightKg, date: '2026-12-10', phase: 2, side: 'right', startedAt: NOW - 600_000, now: NOW, ...over })

describe('Belastungsblock: Zustand und Log', () => {
  it('7 Zeilen: Aufwärmen + 6 Übungen; Haken und Satz-Kreise zählen', () => {
    let items = initItems(plan)
    expect(items).toHaveLength(7)
    expect(openCount(items)).toBe(7)
    items = toggleItem(items, 'rehab_band_er')
    items = toggleSet(items, ECCENTRIC_ID, 2)
    expect(items.find(i => i.id === ECCENTRIC_ID).doneSets).toBe(2)
    expect(doneCount(items)).toBe(1)
    items = toggleSet(items, ECCENTRIC_ID, 2) // erneut auf Satz 2 → zurück auf 1
    expect(items.find(i => i.id === ECCENTRIC_ID).doneSets).toBe(1)
    items = toggleItem(items, 'rehab_band_er') // Haken zurücknehmen
    expect(items.find(i => i.id === 'rehab_band_er').doneSets).toBe(0)
  })

  it('ohne erledigten Satz kein Log (null)', () => {
    expect(run(initItems(plan), 6)).toBeNull()
  })

  it('Gewicht landet nur an den Exzentrischen Curls und nur mit erledigtem Satz', () => {
    const r = run(finished(['rehab_band_er', ECCENTRIC_ID]), 6)
    expect(r.block).toBe('load')
    expect(r.items.find(i => i.id === ECCENTRIC_ID)).toMatchObject({ status: 'done', doneSets: 3, weightKg: 6 })
    expect(r.items.filter(i => 'weightKg' in i)).toHaveLength(1)
    const noCurl = run(finished(['rehab_band_er']), 6)
    expect(noCurl.items.find(i => i.id === ECCENTRIC_ID)).toMatchObject({ status: 'skipped', doneSets: 0 })
    expect('weightKg' in noCurl.items.find(i => i.id === ECCENTRIC_ID)).toBe(false)
    expect(r.status).toBe('partial')
    expect(run(finished(plan.map(p => p.id)), 6).status).toBe('done')
  })

  it('−/+ in 1-kg-Schritten, erster Tipp aus leerem Feld startet bei 5 kg', () => {
    expect(stepWeight(null, 1)).toBe(5)
    expect(stepWeight(null, -1)).toBe(5)
    expect(stepWeight(6, 1)).toBe(7)
    expect(stepWeight(6, -1)).toBe(5)
    expect(stepWeight(0, -1)).toBe(0)
  })
})

describe('Speichern: genau ein Eintrag je Durchgang', () => {
  it('Doppeltipp und parallele Aufrufe → ein Eintrag; Gewicht steht im Log und speist den Vorschlag', async () => {
    const r = run(finished(plan.map(p => p.id)), 6)
    const save = once(x => saveRun(x))
    const [a, b, c] = await Promise.all([save(r), save(r), save(r)])
    expect(a).toBe(b); expect(b).toBe(c)
    const logs = await getLogs()
    expect(logs).toHaveLength(1)
    expect(logs[0].items.find(i => i.id === ECCENTRIC_ID).weightKg).toBe(6)
    await setPain(a, 2)
    expect((await getLogs())[0].painDuring).toBe(2)
    expect(eccentricSuggestion(await getLogs(), NOW + HOUR_MS)).toMatchObject({ lastKg: 6, lastPain: 2 })
  })

  it('Gegenprobe: ohne Schutz entstehen zwei Einträge (der zweite als extra)', async () => {
    const r = run(finished(plan.map(p => p.id)), 6) // komplett erledigt: zweiter Lauf am selben Tag wird extra
    await saveRun(r); await saveRun(r)
    expect(await getLogs()).toHaveLength(2)
  })

  it('schlägt das Speichern fehl, ist ein neuer Versuch erlaubt', async () => {
    let n = 0
    const save = once(async () => { if (n++ === 0) throw new Error('boom'); return 7 })
    await expect(save()).rejects.toThrow('boom')
    await expect(save()).resolves.toBe(7)
    await expect(save()).resolves.toBe(7)
    expect(n).toBe(2)
  })
})

describe('früh geöffnet', () => {
  const logs = [{ block: 'load', date: '2026-12-09', status: 'done', finishedAt: at(2026, 12, 9, 18, 40), painDuring: 2, items: [{ id: 'rehab_band_er', status: 'done', doneSets: 3 }] }]

  it('ändert die Fälligkeit nicht: ohne erledigten Satz wird nichts gespeichert', async () => {
    await db.rehabLogs.bulkAdd(logs)
    const before = loadBlockDue(await getLogs(), NOW)
    expect(before.due).toBe(false)
    expect(run(initItems(plan), null)).toBeNull() // Block geöffnet, nichts abgehakt → kein Speichern möglich
    const after = loadBlockDue(await getLogs(), NOW)
    expect(after).toEqual(before)
    expect(await getLogs()).toHaveLength(1)
  })

  it('Hinweis nur vor Ablauf der 48 h, kein Dialog', () => {
    const view = early => renderToStaticMarkup(
      <LoadBlockView rehab={reha()} plan={plan} items={initItems(plan)} header="Phase 2" early={early} weightKg={null} suggestion={eccentricSuggestion([], NOW)} startKg={5} />,
    )
    expect(view(true)).toContain(EARLY_HINT)
    expect(view(true)).not.toContain('role="dialog"')
    expect(view(false)).not.toContain('Sehne braucht')
    expect(loadBlockDue(logs, at(2026, 12, 11, 18, 39)).due).toBe(false)
    expect(loadBlockDue(logs, at(2026, 12, 11, 18, 40)).due).toBe(true)
  })
})

describe('Ansicht Belastungsblock', () => {
  const html = (items = initItems(plan), weightKg = 6, sug = eccentricSuggestion([], NOW)) => renderToStaticMarkup(
    <LoadBlockView rehab={reha()} plan={plan} items={items} header="Phase 2 · alle 2 Tage · zuletzt Di 8.12." early={false} weightKg={weightKg} suggestion={sug} startKg={5} />,
  )
  it('Gewichtsfeld nur an den Exzentrischen Curls, Zähler „n von 7 erledigt“', () => {
    const h = html(toggleItem(initItems(plan), 'rehab_band_er'))
    expect(h.match(/data-testid="reha-weight"/g)).toHaveLength(1)
    expect(h).toContain('Belastungsblock')
    expect(h).toContain('von 7 erledigt')
    expect(h).toContain('Block abschließen · noch 6 offen')
    expect(h.match(/role="checkbox"/g).length).toBeGreaterThanOrEqual(7)
  })
  it('Abschließen-Knopf ohne Haken gesperrt, mit allen Haken ohne „noch … offen“', () => {
    expect(html()).toMatch(/aria-disabled="true"[^>]*data-testid="reha-load-finish"|data-testid="reha-load-finish"[^>]*aria-disabled="true"/)
    const all = html(initItems(plan).map(i => ({ ...i, doneSets: i.sets })))
    expect(all).toContain('>Block abschließen<')
  })
  it('Vorschlag übernehmen erscheint nur, wenn das Feld vom Vorschlag abweicht', () => {
    const sug = eccentricSuggestion([{ block: 'load', finishedAt: at(2026, 12, 1), date: '2026-12-01', painDuring: 2, items: [{ id: ECCENTRIC_ID, doneSets: 3, weightKg: 5 }] }], NOW)
    const h = renderToStaticMarkup(<LoadBlockView rehab={reha()} plan={plan} items={initItems(plan)} header="x" early={false} weightKg={4} suggestion={sug} startKg={5} onAdopt={() => {}} onStep={() => {}} />)
    expect(h).toContain('Vorschlag übernehmen')
    const same = renderToStaticMarkup(<LoadBlockView rehab={reha()} plan={plan} items={initItems(plan)} header="x" early={false} weightKg={sug.suggestedKg} suggestion={sug} startKg={5} onAdopt={() => {}} onStep={() => {}} />)
    expect(same).not.toContain('Vorschlag übernehmen')
  })
})

describe('Erhaltungsblock vor GK A/B', () => {
  const maint = { active: true, since: at(2026, 12, 28), recommendedUntil: '2027-03-28' }
  it('nur in Phase 3 und im Reha-Erhalt, nur an GK A und B', () => {
    const p3 = reha({ phase: 3 })
    for (const day of [1, 2]) expect(maintenanceBlockFor({ program: 'gk', rehab: p3, maintenance: null, day })).not.toBeNull()
    expect(maintenanceBlockFor({ program: 'gk', rehab: p3, maintenance: null, day: 3 })).toBeNull()
    expect(maintenanceBlockFor({ program: 'sbs', rehab: p3, maintenance: null, day: 1 })).toBeNull()
    expect(maintenanceBlockFor({ program: 'ppl', rehab: p3, maintenance: null, day: 1 })).toBeNull()
    for (const phase of [1, 2]) expect(maintenanceBlockFor({ program: 'gk', rehab: reha({ phase }), maintenance: null, day: 1 })).toBeNull()
    const ended = reha({ phase: 3, active: false })
    expect(maintenanceBlockFor({ program: 'gk', rehab: ended, maintenance: maint, day: 2 })).toMatchObject({ mode: 'erhalt' })
    expect(maintenanceBlockFor({ program: 'gk', rehab: ended, maintenance: { ...maint, active: false }, day: 2 })).toBeNull()
    expect(maintenanceBlockFor({ program: 'gk', rehab: null, maintenance: null, day: 1 })).toBeNull()
  })

  it('Ansicht: drei Übungen, Überspringen, Gewichtsfeld nur an den Curls, letztes Gewicht vorbelegt', () => {
    const p3 = reha({ phase: 3 })
    const def = maintenanceBlockFor({ program: 'gk', rehab: p3, maintenance: null, day: 1 })
    expect(maintenancePlan(p3, def).map(p => p.id)).toEqual(['rehab_band_er', ECCENTRIC_ID, 'rehab_prone_ytw'])
    const logs = [{ block: 'load', finishedAt: 5, items: [{ id: ECCENTRIC_ID, doneSets: 3, weightKg: 7 }] }]
    expect(lastEccentricKg(logs)).toBe(7)
    const h = renderToStaticMarkup(<MaintenanceBlock rehab={p3} def={def} logs={logs} />)
    expect(h).toContain('Erhaltungsblock')
    expect(h).toContain('Überspringen')
    expect(h.match(/data-testid="reha-weight"/g)).toHaveLength(1)
    expect(h).toContain('>7<')
    const done = renderToStaticMarkup(<MaintenanceBlock rehab={p3} def={def} initial="skipped" />)
    expect(done).toContain('Übersprungen')
    expect(done).not.toContain('Überspringen')
  })

  it('Speichern als block maintenance, Haupteintrag der Belastung bleibt unberührt', async () => {
    const r = buildLoadRun({ items: toggleItem(initItems([{ id: 'rehab_band_er', sets: 2 }, { id: ECCENTRIC_ID, sets: 2 }]), ECCENTRIC_ID), weightKg: 6, block: 'maintenance', date: '2026-12-29', phase: 3, now: NOW })
    await saveRun(r)
    const [l] = await getLogs()
    expect(l.block).toBe('maintenance')
    expect(loadBlockDue(await getLogs(), NOW).due).toBe(true) // zählt nicht als Belastungsblock
    expect(lastEccentricKg(await getLogs())).toBe(6)
  })
})
