import { describe, it, expect, vi, beforeEach } from 'vitest'
import { db } from '../../db/database'
import { resetFakeDb } from './fakeDb'
import {
  saveRun, setPain, getLogs, loadPrefs, savePrefs, saveHold, markIntroSeen, loadSession, saveSession,
  clearSession, closeStaleSession, cardState,
} from '../rehabStore'
import { buildPlan } from '../rehabBlock'
import { createPlayer, tick, view, sessionRecord, planSpecOf, buildRun, restoreSession, skip } from '../rehabPlayer'
import { dayStatus, series } from '../rehabStats'

vi.mock('../../db/database', async importOriginal => (await import('./fakeDb')).mockDatabase(importOriginal))

const REHAB = { active: true, protocol: 'biceps_lhb', phase: 1, side: 'right' }
const items = (done = 4) => [{ id: 'a', status: done >= 4 ? 'done' : 'partial', plannedSets: 4, doneSets: done }]
const run = (date, status = 'done', done = status === 'done' ? 4 : 1) =>
  ({ block: 'daily', date, status, startedAt: 1, finishedAt: 2, durationSec: 500, items: items(done), phase: 1, side: 'right', painDuring: null })

beforeEach(() => resetFakeDb(db))

describe('rehabLogs: ein Haupt-Eintrag je Tag', () => {
  it('speichert mit Schmerz = null (nie abgefragt), ID wird vergeben', async () => {
    const id = await saveRun(run('2026-11-23'))
    const [l] = await getLogs()
    expect(l).toMatchObject({ id, date: '2026-11-23', status: 'done', painDuring: null, block: 'daily' })
  })

  it('späterer kompletter Lauf ersetzt „teilweise“ desselben Tages (gleiche ID)', async () => {
    const a = await saveRun(run('2026-11-23', 'partial', 5))
    const b = await saveRun(run('2026-11-23', 'done'))
    expect(b).toBe(a)
    const logs = await getLogs()
    expect(logs).toHaveLength(1)
    expect(logs[0].status).toBe('done')
  })

  it('schlechterer zweiter Teil-Lauf überschreibt den besseren nicht, wird extra', async () => {
    await saveRun(run('2026-11-23', 'partial', 8))
    await saveRun(run('2026-11-23', 'partial', 2))
    const logs = await getLogs()
    expect(logs).toHaveLength(2)
    expect(logs.find(l => l.extra)).toBeTruthy()
    expect(dayStatus(logs, '2026-11-23')).toBe('partial')
  })

  it('„Nochmal“ nach erledigt → extra:true, Serie zählt den Tag nur einmal', async () => {
    await saveRun(run('2026-11-23'))
    await saveRun(run('2026-11-23'))
    const logs = await getLogs()
    expect(logs.filter(l => l.extra)).toHaveLength(1)
    expect(series(logs, '2026-11-23')).toBe(1)
  })
})

describe('Schmerz speichern und ändern', () => {
  it('speichert sofort, ändern überschreibt, 0 ist ein gültiger Wert', async () => {
    const id = await saveRun(run('2026-11-23'))
    await setPain(id, 5)
    expect((await getLogs())[0].painDuring).toBe(5)
    await setPain(id, 2) // „Ändern“ innerhalb der 5 s
    expect((await getLogs())[0].painDuring).toBe(2)
    await setPain(id, 0)
    expect((await getLogs())[0].painDuring).toBe(0)
  })
  it('lehnt Werte außerhalb 0–10 ab', async () => {
    const id = await saveRun(run('2026-11-23'))
    await expect(setPain(id, 11)).rejects.toThrow()
    await expect(setPain(id, -1)).rejects.toThrow()
    await expect(setPain(id, 2.5)).rejects.toThrow()
    expect((await getLogs())[0].painDuring).toBeNull()
  })
})

describe('Präferenzen (rehabPrefs)', () => {
  it('Standardwerte, Merken, Intro-Flag', async () => {
    expect(await loadPrefs()).toMatchObject({ seenIntro: {}, holdSec: {}, tempoSec: null })
    await markIntroSeen('rehab_iso_biceps')
    await saveHold('rehab_iso_biceps', 45, '2026-11-23')
    const p = await loadPrefs()
    expect(p.seenIntro.rehab_iso_biceps).toBe(true)
    expect(p.holdSec.rehab_iso_biceps).toBe(45)
    expect(p.rotationRaisedOn).toBeNull() // nur Rotation setzt den Steigerungs-Marker
    expect(buildPlan(REHAB, p)[0].holdS).toBe(45)
  })
  it('Rotation geändert (Stepper oder Übernehmen): Kette beginnt neu, gleicher Wert ändert nichts', async () => {
    await saveHold('rehab_iso_er_ir', 15, '2026-11-24')
    expect((await loadPrefs()).rotationRaisedOn).toBe('2026-11-24')
    await saveHold('rehab_iso_er_ir', 15, '2026-11-27')
    expect((await loadPrefs()).rotationRaisedOn).toBe('2026-11-24')
    await savePrefs({ tipsShown: 2 })
    expect((await loadPrefs()).holdSec.rehab_iso_er_ir).toBe(15)
  })
})

describe('Fortsetzungs-Stand rehabSession', () => {
  const NOW = new Date(2026, 10, 23, 9, 0).getTime()
  function sessionAfterSets() {
    const plan = buildPlan(REHAB, { seenIntro: { rehab_iso_biceps: true, 'rehab_iso_er_ir.er': true, 'rehab_iso_er_ir.ir': true, rehab_scap_setting: true } })
    let s = createPlayer(plan, NOW)
    s = tick(s, NOW + 100_000).state // 2 Sätze Bizeps geschafft
    return { s, rec: sessionRecord(s, { date: '2026-11-23', spec: planSpecOf(s, REHAB, null), now: NOW + 100_000 }) }
  }

  it('speichern, laden, löschen', async () => {
    const { rec } = sessionAfterSets()
    await saveSession(rec)
    expect((await loadSession()).date).toBe('2026-11-23')
    await clearSession()
    expect(await loadSession()).toBeNull()
  })

  it('am selben Tag: Karte zeigt „angefangen“, am Folgetag nach 04:00 wird daraus ein teilweise-Eintrag', async () => {
    const { rec } = sessionAfterSets()
    await saveSession(rec)
    expect(cardState({ logs: [], session: await loadSession(), today: '2026-11-23' })).toBe('resume')
    const build = s => buildRun(restoreSession(s, s.updatedAt), { date: s.date, phase: 1, side: 'right', now: s.updatedAt })
    // 03:59 am Folgetag: noch derselbe Reha-Tag → nichts passiert
    expect(await closeStaleSession(new Date(2026, 10, 24, 3, 59).getTime(), build)).toBeNull()
    expect(await loadSession()).not.toBeNull()
    // 04:00: umschreiben
    const id = await closeStaleSession(new Date(2026, 10, 24, 4, 0).getTime(), build)
    expect(id).toBeTypeOf('number')
    const [l] = await getLogs()
    expect(l).toMatchObject({ date: '2026-11-23', status: 'partial', painDuring: null })
    expect(l.items[0]).toMatchObject({ id: 'rehab_iso_biceps', doneSets: 2 })
    expect(await loadSession()).toBeNull()
    expect(cardState({ logs: await getLogs(), session: null, today: '2026-11-24' })).toBe('open')
  })

  it('Stand ohne einen einzigen Satz wird verworfen (kein leerer teilweise-Eintrag)', async () => {
    const plan = buildPlan(REHAB, { seenIntro: {} })
    const s = createPlayer(plan, NOW)
    await saveSession(sessionRecord(s, { date: '2026-11-22', spec: planSpecOf(s, REHAB, null), now: NOW }))
    const build = x => buildRun(restoreSession(x, x.updatedAt), { date: x.date, now: x.updatedAt })
    expect(await closeStaleSession(NOW, build)).toBeNull()
    expect(await getLogs()).toHaveLength(0)
    expect(await loadSession()).toBeNull()
  })

  it('cardState: done > resume > partial > open', () => {
    const t = '2026-11-23'
    expect(cardState({ logs: [], session: null, today: t })).toBe('open')
    expect(cardState({ logs: [run(t, 'partial')], session: null, today: t })).toBe('partial')
    expect(cardState({ logs: [run(t, 'partial')], session: { date: t }, today: t })).toBe('resume')
    expect(cardState({ logs: [run(t)], session: { date: t }, today: t })).toBe('done')
    expect(cardState({ logs: [run('2026-11-22')], session: null, today: t })).toBe('open')
  })

  it('Überspringen bis zum Ende ergibt einen speicherbaren Lauf', () => {
    const plan = buildPlan(REHAB, { seenIntro: { rehab_iso_biceps: true, 'rehab_iso_er_ir.er': true, 'rehab_iso_er_ir.ir': true, rehab_scap_setting: true } })
    let s = createPlayer(plan, NOW)
    let now = NOW
    for (let i = 0; i < 80 && !s.finished; i++) {
      now += 20_000
      // Wechsel laufen lassen (Überspringen dort ließe die kommende Übung aus), alles andere überspringen
      s = view(s, now).phase === 'switch' ? tick(s, now).state : skip(s, now).state
    }
    expect(s.finished).toBe(true)
    expect(buildRun(s, { date: 'd', now }).status).toBe('done')
  })
})
