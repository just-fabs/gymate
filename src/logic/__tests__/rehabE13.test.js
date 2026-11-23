// Fix-Runde E13 (PR #9): Regressionstests zu den 14 Befunden aus Test und Review Schritt B.
// Zeitzone fest auf Berlin: die DST-Fälle (28.03.2027, 31.10.2027) hängen an der Ortszeit.
process.env.TZ = 'Europe/Berlin'

import { describe, it, expect, vi, beforeEach } from 'vitest'
import fs from 'node:fs'
import { db } from '../../db/database'
import { resetFakeDb } from './fakeDb'
import { saveRun, getLogs, closeStaleSession, closeStale, saveSession, loadSession, loadPrefs, savePrefs } from '../rehabStore'
import {
  buildPlan, durationLabel, approxMinutes, holdFor, shouldShowWakeHint, normalizePrefs,
} from '../rehabBlock'
import {
  createPlayer, tick, view, pause, resume, skip, skipExercise, back, start, toggle, guardClock, runToSave,
  remainingS, activeSeconds, sessionRecord, planSpecOf, finishNow, resumeLabel, doneSetsOf, TAP_LOCK_MS,
} from '../rehabPlayer'
import { rehabDay, qualifyingStreak, rotationSuggestion, dayMaxPain } from '../rehabStats'
import { createWakeLock } from '../wakeLock'

vi.mock('../../db/database', async importOriginal => (await import('./fakeDb')).mockDatabase(importOriginal))

const REHAB = { active: true, protocol: 'biceps_lhb', phase: 1, side: 'right' }
const T0 = new Date('2026-11-23T09:00:00+01:00').getTime()
const plan = (opt = null, prefs = { seenIntro: { rehab_iso_biceps: true, 'rehab_iso_er_ir.er': true, 'rehab_iso_er_ir.ir': true, rehab_scap_setting: true, rehab_pendulum: true, rehab_thread_needle: true } }) =>
  buildPlan(REHAB, prefs, opt)
const fresh = (t = T0) => createPlayer(plan(), t)

beforeEach(() => resetFakeDb(db))

it('Testumgebung läuft in Europe/Berlin', () => {
  expect(new Date('2027-03-28T12:00:00Z').getTimezoneOffset()).toBe(-120)
  expect(new Date('2027-01-15T12:00:00Z').getTimezoneOffset()).toBe(-60)
})

// ─── E13-1 Doppeltipp ───────────────────────────────────────────────────────
describe('E13-1 Tipp-Sperre nach Zustandswechsel', () => {
  it('„Weiter“ + zweiter Tipp nach 130 ms: der Player läuft weiter (kein Re-Pausieren)', () => {
    const p = pause(fresh(), T0 + 5000, 'restart')
    const a = toggle(p, T0 + 20_000) // Weiter
    expect(a.paused).toBeNull()
    const b = toggle(a, T0 + 20_130) // zweiter Tipp trifft jetzt den „Pause“-Knopf
    expect(b.paused).toBeNull()
    expect(b).toBe(a)
  })
  it('„Los“ (intro) + Tipp nach 130 ms pausiert nicht', () => {
    const s0 = createPlayer(buildPlan(REHAB, {}, null), T0) // erstes Mal: intro
    expect(s0.segs[s0.idx].kind).toBe('intro')
    const { state } = start(s0, T0 + 1000)
    expect(toggle(state, T0 + 1130).paused).toBeNull()
  })
  it('nach Ablauf der Sperre pausiert ein Tipp wieder, danach Weiter nur nach der Sperre', () => {
    let s = toggle(pause(fresh(), T0, 'restart'), T0 + 1000) // Weiter
    s = toggle(s, T0 + 1000 + TAP_LOCK_MS + 1) // Pause
    expect(s.paused).toBeTruthy()
    expect(toggle(s, T0 + 1000 + TAP_LOCK_MS + 100)).toBe(s) // Doppeltipp auf „Weiter“ gleich nach Pause: ignoriert
    expect(toggle(s, T0 + 1000 + 2 * TAP_LOCK_MS + 10).paused).toBeNull()
  })
  it('Hintergrund-/Anleitung-/✕-Pause (direktes pause) ist nie gesperrt', () => {
    const s = toggle(pause(fresh(), T0, 'restart'), T0 + 1000)
    expect(pause(s, T0 + 1050, 'background').paused).toBeTruthy()
  })
})

// ─── E13-2 04:00 auf Ortszeit ────────────────────────────────────────────────
describe('E13-2 Tageswechsel 04:00 Ortszeit (DST)', () => {
  const day = iso => rehabDay(new Date(iso).getTime())
  it('28.03.2027 (Sommerzeit beginnt): 03:30 → Vortag, 04:01 und 04:30 → neuer Tag', () => {
    expect(day('2027-03-28T03:30:00+02:00')).toBe('2027-03-27')
    expect(day('2027-03-28T04:01:00+02:00')).toBe('2027-03-28')
    expect(day('2027-03-28T04:30:00+02:00')).toBe('2027-03-28')
  })
  it('31.10.2027 (Sommerzeit endet): 03:30 → Vortag, 03:59 → Vortag, 04:00 → neuer Tag', () => {
    expect(day('2027-10-31T03:30:00+01:00')).toBe('2027-10-30')
    expect(day('2027-10-31T03:59:00+01:00')).toBe('2027-10-30')
    expect(day('2027-10-31T04:00:00+01:00')).toBe('2027-10-31')
    expect(day('2027-10-31T02:30:00+02:00')).toBe('2027-10-30') // erste 02:30 (noch Sommerzeit)
    expect(day('2027-10-31T02:30:00+01:00')).toBe('2027-10-30') // zweite 02:30
  })
  it('25.10.2026 (Sommerzeit endet): 03:30 → 24., 04:01 → 25.', () => {
    expect(day('2026-10-25T03:30:00+01:00')).toBe('2026-10-24')
    expect(day('2026-10-25T04:01:00+01:00')).toBe('2026-10-25')
  })
  it('normaler Tag unverändert: 03:59 → Vortag, 04:01 → heute', () => {
    expect(day('2026-11-23T03:59:00+01:00')).toBe('2026-11-22')
    expect(day('2026-11-23T04:01:00+01:00')).toBe('2026-11-23')
  })
  it('closeStale am 28.03.2027 04:01 schließt den Stand von Samstag (nicht erst 05:00)', async () => {
    await saveSession({ date: '2027-03-27', idx: 0, done: [0], skipped: [], startedAt: 1, pausedMs: 0, updatedAt: 2, spec: planSpecOf(fresh(), REHAB, null) })
    const id = await closeStale(new Date('2027-03-28T04:01:00+02:00').getTime())
    expect(id).not.toBeNull()
    expect(await loadSession()).toBeNull()
  })
})

// ─── E13-3 Zeitsprung ────────────────────────────────────────────────────────
describe('E13-3 Zeitsprung-Schutz', () => {
  const running = () => resume(pause(fresh(), T0, 'restart'), T0 + 100)
  it('Tick-Lücke > 10 s ohne hidden: pausiert statt nachzurechnen (keine Phantom-Sätze)', () => {
    const s = running()
    const naive = tick(s, T0 + 100 + 300_000).state // das alte Verhalten: 8 Ereignisse
    expect(doneSetsOf(naive, 0)).toBeGreaterThan(0)
    const g = guardClock(s, T0 + 200, T0 + 300_200)
    expect(g.jumped).toBe(true)
    expect(g.state.paused.reason).toBe('jump')
    expect(g.state.paused.at).toBe(T0 + 200) // am letzten vertrauenswürdigen Zeitpunkt
    expect(doneSetsOf(g.state, 0)).toBe(0)
    expect(tick(g.state, T0 + 300_200).events).toEqual([]) // pausiert: nichts läuft
  })
  it('Uhr rückwärts → Pause', () => {
    const g = guardClock(running(), T0 + 50_000, T0 + 20_000)
    expect(g.jumped).toBe(true)
    expect(g.state.paused).toBeTruthy()
  })
  it('normale Ticks (200 ms, bis 10 s Drosselung) lösen nichts aus; pausiert/fertig auch nicht', () => {
    const s = running()
    expect(guardClock(s, T0, T0 + 200).jumped).toBe(false)
    expect(guardClock(s, T0, T0 + 10_000).jumped).toBe(false)
    expect(guardClock(s, T0, T0 + 10_001).jumped).toBe(true)
    const p = pause(s, T0 + 500)
    expect(guardClock(p, T0, T0 + 900_000).jumped).toBe(false)
  })
  it('Weiter nach dem Sprung: Satzanfang mit 3 s Vorlauf, Lücke zählt als Pause (nicht als Übungszeit)', () => {
    const g = guardClock(running(), T0 + 200, T0 + 3_600_200).state
    const r = resume(g, T0 + 3_600_300)
    expect(view(r, T0 + 3_600_300).phase).toBe('lead')
    expect(r.pausedMs).toBeGreaterThanOrEqual(3_600_000)
    expect(activeSeconds(r, T0 + 3_600_300)).toBeLessThan(5)
  })
})

// ─── E13-4 Pausenzeit beim Überspringen ──────────────────────────────────────
describe('E13-4 Pausenzeit bleibt beim Überspringen/Zurück', () => {
  const inRest = () => {
    let s = fresh()
    s = tick(s, T0 + 40_000).state // Satz 1 (3 s Vorlauf + 40 s) → gerade in der Satzpause
    return s
  }
  it('Pause bei 10 s, 60 s später „Überspringen“, Weiter bei 80 s → pausedMs 70 000', () => {
    const base = fresh()
    const p = pause(base, T0 + 10_000)
    const sk = skip(p, T0 + 70_000).state
    expect(sk.paused.at).toBe(T0 + 70_000)
    expect(sk.pausedMs).toBe(60_000)
    const r = resume(sk, T0 + 80_000)
    expect(r.pausedMs).toBe(70_000)
  })
  it('gleiches gilt für „Zurück“ und „Übung auslassen“ in der Pause', () => {
    const p = pause(inRest(), T0 + 50_000)
    expect(back(p, T0 + 110_000).pausedMs).toBe(60_000)
    expect(skipExercise(p, T0 + 110_000).state.pausedMs).toBe(60_000)
  })
  it('aktive Zeit im Log stimmt (Dauer ohne Pausenzeit)', () => {
    const p = pause(fresh(), T0 + 10_000)
    const sk = skip(p, T0 + 70_000).state
    const fin = finishNow(resume(sk, T0 + 80_000), T0 + 90_000)
    expect(activeSeconds(fin, T0 + 90_000)).toBe(20) // 10 s + 10 s, 70 s Pause abgezogen
  })
})

// ─── E13-5 Wake Lock ─────────────────────────────────────────────────────────
describe('E13-5 Wake Lock bei Schließen während laufender Anfrage', () => {
  function slowNav() {
    const released = []
    let resolve
    const nav = {
      wakeLock: {
        request: vi.fn(() => new Promise(r => { resolve = () => r({ released: false, release: vi.fn(async () => { released.push(1) }), addEventListener() {} }) })),
      },
    }
    return { nav, released, deliver: () => resolve() }
  }
  const doc = { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} }
  it('destroy() während request(): der Lock wird beim Eintreffen sofort freigegeben, nicht aktiv', async () => {
    const { nav, released, deliver } = slowNav()
    const wl = createWakeLock(nav, doc)
    const req = wl.request()
    await wl.destroy()
    deliver()
    expect(await req).toBe(false)
    expect(wl.active).toBe(false)
    expect(released).toHaveLength(1)
  })
  it('release() während request() ebenso', async () => {
    const { nav, released, deliver } = slowNav()
    const wl = createWakeLock(nav, doc)
    const req = wl.request()
    await wl.release()
    deliver()
    await req
    expect(wl.active).toBe(false)
    expect(released).toHaveLength(1)
  })
  it('zwei gleichzeitige request() erzeugen nur eine Anfrage (kein verwaister Lock)', async () => {
    const { nav, deliver } = slowNav()
    const wl = createWakeLock(nav, doc)
    const a = wl.request(), b = wl.request()
    deliver()
    await Promise.all([a, b])
    expect(nav.wakeLock.request).toHaveBeenCalledTimes(1)
    expect(wl.active).toBe(true)
  })
})

// ─── E13-6 Sperre für closeStale/saveRun ─────────────────────────────────────
describe('E13-6 parallele closeStale/saveRun', () => {
  const doneItems = [{ id: 'a', status: 'done', plannedSets: 4, doneSets: 4 }]
  const run = (date = '2026-11-23') => ({ block: 'daily', date, status: 'done', startedAt: 1, finishedAt: 2, durationSec: 500, items: doneItems, phase: 1, side: 'right', painDuring: null })
  // verzögerte Lesezugriffe: ohne Sperre sehen beide Aufrufe denselben Ausgangsstand
  function slowReads() {
    const t = db.rehabLogs, a = db.appState
    const toArray = t.toArray.bind(t), get = a.get.bind(a)
    t.toArray = async () => { const r = await toArray(); await new Promise(r2 => setTimeout(r2, 15)); return r }
    a.get = async k => { const r = await get(k); await new Promise(r2 => setTimeout(r2, 15)); return r }
  }
  it('zwei parallele saveRun für denselben Tag: genau ein Haupt-Eintrag', async () => {
    slowReads()
    await Promise.all([saveRun(run()), saveRun(run())])
    const logs = await getLogs()
    expect(logs).toHaveLength(2)
    expect(logs.filter(l => !l.extra)).toHaveLength(1)
  })
  it('zwei parallele closeStale (Shortcut-Start): ein Eintrag, Stand weg', async () => {
    const spec = planSpecOf(fresh(), REHAB, null)
    await saveSession({ date: '2026-11-22', idx: 0, done: [0], skipped: [], startedAt: 1, pausedMs: 0, updatedAt: 2, spec })
    slowReads()
    const now = new Date('2026-11-23T09:00:00+01:00').getTime()
    const [a, b] = await Promise.all([closeStale(now), closeStale(now)])
    expect([a, b].filter(x => x != null)).toHaveLength(1)
    expect(await getLogs()).toHaveLength(1)
    expect(await loadSession()).toBeNull()
  })
  it('closeStale und saveRun gleichzeitig: nie zwei Haupt-Einträge', async () => {
    const spec = planSpecOf(fresh(), REHAB, null)
    await saveSession({ date: '2026-11-22', idx: 0, done: [0], skipped: [], startedAt: 1, pausedMs: 0, updatedAt: 2, spec })
    slowReads()
    await Promise.all([closeStale(new Date('2026-11-23T09:00:00+01:00').getTime()), saveRun(run('2026-11-22'))])
    expect((await getLogs()).filter(l => !l.extra && l.date === '2026-11-22')).toHaveLength(1)
  })
  it('ein fehlschlagender Aufruf blockiert die Kette nicht', async () => {
    const orig = db.rehabLogs.add
    db.rehabLogs.add = async () => { throw new Error('boom') }
    await expect(saveRun(run())).rejects.toThrow('boom')
    db.rehabLogs.add = orig
    await expect(saveRun(run())).resolves.toBeTruthy()
  })
})

// ─── E13-7 Steigerung und Nochmal-Lauf ───────────────────────────────────────
describe('E13-7 Steigerungskette nutzt den höchsten Schmerzwert des Tages', () => {
  const L = (date, pain, extra = false) => ({ block: 'daily', date, status: 'done', painDuring: pain, ...(extra ? { extra: true } : {}) })
  const three = [L('2026-11-20', 2), L('2026-11-21', 2), L('2026-11-22', 2)]
  it('Basis: drei Tage ≤ 3 → Vorschlag 10 → 15', () => {
    expect(rotationSuggestion(three, 10)).toMatchObject({ from: 10, to: 15, days: 3 })
  })
  it('„Nochmal“-Lauf mit Schmerz 7 am letzten Tag sperrt den Vorschlag', () => {
    const logs = [...three, L('2026-11-22', 7, true)]
    expect(dayMaxPain(logs, '2026-11-22')).toBe(7)
    expect(qualifyingStreak(logs, 3)).toBe(0)
    expect(rotationSuggestion(logs, 10)).toBeNull()
  })
  it('Extra-Lauf mit Schmerz 7 an einem früheren Tag bricht die Kette dort', () => {
    const logs = [L('2026-11-20', 2), L('2026-11-20', 7, true), L('2026-11-21', 2), L('2026-11-22', 2), L('2026-11-23', 2)]
    expect(qualifyingStreak(logs, 3)).toBe(3) // 21., 22., 23.; der 20. bricht
  })
  it('Extra-Lauf mit Schmerz ≤ 3 oder ohne Wert bricht nichts', () => {
    expect(qualifyingStreak([...three, L('2026-11-22', 3, true)], 3)).toBe(3)
    expect(qualifyingStreak([...three, L('2026-11-22', null, true)], 3)).toBe(3)
  })
})

// ─── E13-9 Pausiert-Anzeige ──────────────────────────────────────────────────
describe('E13-9 Pausiert: Kopfzeile = Fläche (gleicher Satz)', () => {
  it('aus der Satzpause pausiert: Ziel ist der kommende Satz, Anzeige = Weiter-Label, Zahl = volle Haltezeit', () => {
    const s = pause(tick(fresh(), T0 + 3000 + 40_000).state, T0 + 3000 + 40_000 + 2000) // Pause nach Satz 1
    const v = view(s, T0 + 60_000)
    expect(v.phase).toBe('paused')
    expect(v.setIdx).toBe(0) // darunterliegend: gerade beendeter Satz
    expect(v.resumeExIdx).toBe(0)
    expect(v.resumeSetIdx).toBe(1) // „Weiter“ setzt an Satz 2 an
    expect(resumeLabel(s)).toBe('Weiter bei Übung 1, Satz 2')
    expect(v.resumeStartS).toBe(40)
    expect(v.resumeDoneSets).toBe(1)
  })
  it('aus dem Halten pausiert: gleicher Satz, Zahl ist die Satzdauer (nicht die Restzeit 0:14)', () => {
    const s = pause(fresh(), T0 + 3000 + 26_000) // 14 s Rest
    const v = view(s, T0 + 60_000)
    expect(v.remainingS).toBe(14)
    expect(v.resumeSetIdx).toBe(v.setIdx)
    expect(v.resumeStartS).toBe(40)
  })
  it('letzter Satz einer Übung, in der Pause: Kopfzeile zeigt die kommende Übung', () => {
    // Ende Bizeps (5 × 40 s) → Wechsel; in der Wechselpause pausieren
    let s = fresh(); let t = T0
    s = tick(s, t + 3000 + 5 * 40_000 + 4 * 10_000 + 1000).state // im Wechsel zu Übung 2
    const p = pause(s, t + 400_000)
    const v = view(p, t + 410_000)
    expect(v.resumeExIdx).toBe(1)
    expect(v.resumeSetIdx).toBe(0)
  })
})

// ─── E13-10 Tippflächen (Quelltext-Wächter; Messung per Sichtprüfung) ────────
describe('E13-10 Tippflächen', () => {
  const src = fs.readFileSync(new URL('../../components/RehabPlayerViews.jsx', import.meta.url), 'utf8')
  it('Steuerleiste ≥ 64 px und nicht schrumpfbar', () => {
    expect(src).toMatch(/const ghostBtn = 'h-16 min-h-\[64px\] shrink-0/)
    expect(src).toMatch(/const whiteBtn = 'h-16 min-h-\[64px\] shrink-0/)
  })
  it('Schmerztasten ≥ 56 px, ✕ und Anleitung ≥ 48 px', () => {
    expect(src).toMatch(/h-14 min-h-\[56px\]/)
    expect(src).toMatch(/aria-label="Block beenden"[^>]*min-h-\[48px\] min-w-\[48px\]/)
    expect(src).toMatch(/onClick=\{onGuide\} className="min-w-\[88px\] h-12 min-h-\[48px\]/)
  })
})

// ─── E13-11 Wake-Lock-Hinweis einmalig ───────────────────────────────────────
describe('E13-11 Wake-Lock-Hinweis nur einmal', () => {
  it('nur ohne API und solange nicht gezeigt; Merker bleibt in den Prefs', async () => {
    expect(shouldShowWakeHint(true, normalizePrefs({}))).toBe(false)
    expect(shouldShowWakeHint(false, normalizePrefs({}))).toBe(true)
    await savePrefs({ wakeHintShown: true })
    expect(shouldShowWakeHint(false, await loadPrefs())).toBe(false)
  })
})

// ─── E13-12 Dauer aus einer Quelle ───────────────────────────────────────────
describe('E13-12 Dauer-Anzeige Karte = Player', () => {
  const variants = [
    plan(), plan('rehab_pendulum'), plan('rehab_thread_needle'),
    buildPlan(REHAB, { seenIntro: {}, holdSec: { rehab_iso_er_ir: 15 } }, null),
    buildPlan(REHAB, { seenIntro: {}, holdSec: { rehab_iso_er_ir: 30 } }, 'rehab_pendulum'),
  ]
  it.each(variants.map((p, i) => [i, p]))('Variante %i: „ca. N Min“ der Karte = „noch ca. N Min“ im Player zu Beginn', (_, p) => {
    const s = createPlayer(p, T0)
    const card = durationLabel(p)
    const player = `ca. ${approxMinutes(remainingS(s, T0))} Min`
    expect(player).toBe(card)
  })
  it('Beispiel: 496 s → 8 Min, 656 s → 11 Min', () => {
    expect(approxMinutes(496)).toBe(8)
    expect(approxMinutes(656)).toBe(11)
    expect(approxMinutes(10)).toBe(1)
  })
})

// ─── E13-13 leerer Abbruch ───────────────────────────────────────────────────
describe('E13-13 „Jetzt beenden“ ohne erledigten Satz speichert nichts', () => {
  const ctx = { date: '2026-11-23', phase: 1, side: 'right', now: T0 + 5000 }
  it('runToSave liefert null ohne erledigten Satz, sonst den Lauf (partial)', () => {
    expect(runToSave(finishNow(fresh(), T0 + 5000), ctx)).toBeNull()
    const s = tick(fresh(), T0 + 3000 + 40_000).state // Satz 1 erledigt
    expect(runToSave(finishNow(s, T0 + 50_000), ctx)).toMatchObject({ status: 'partial' })
  })
  it('saveRun mit 0 Sätzen schreibt keinen Eintrag und gibt null zurück', async () => {
    const run = { block: 'daily', date: '2026-11-23', status: 'partial', startedAt: 1, finishedAt: 2, durationSec: 5, items: [{ id: 'a', status: 'skipped', plannedSets: 5, doneSets: 0 }], phase: 1, side: 'right', painDuring: null }
    expect(await saveRun(run)).toBeNull()
    expect(await getLogs()).toHaveLength(0)
  })
})

// ─── E13-14 Stepper-Deckel ───────────────────────────────────────────────────
describe('E13-14 Rotations-Stepper höchstens 30 s', () => {
  it('Plan: Außen-/Innenrotation haben holdRange [5, 30]; gespeicherte 60 s werden auf 30 geklemmt', () => {
    const p = buildPlan(REHAB, { holdSec: { rehab_iso_er_ir: 60 } }, null)
    const rot = p.filter(e => e.holdKey === 'rehab_iso_er_ir')
    expect(rot).toHaveLength(2)
    for (const e of rot) { expect(e.holdRange).toEqual([5, 30]); expect(e.holdS).toBe(30) }
  })
  it('Bizeps behält 5–60 s', () => {
    expect(buildPlan(REHAB, {}, null).find(e => e.key === 'rehab_iso_biceps').holdRange).toEqual([5, 60])
  })
})
