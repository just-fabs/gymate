process.env.TZ = 'Europe/Berlin'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { db, getState } from '../../db/database'
import { saveRun, getLogs } from '../rehabStore'
import { series, dayStatus } from '../rehabStats'
import {
  loadBlockDef, loadBlockPlan, loadBlockDue, lastLoadAt, eccentricSuggestion, HOUR_MS,
} from '../rehabLoad'
import {
  rehabSuggestion, morningPoll, answerMorning, applySuggestion, recordGkPain, loadCheck, painTriggers,
} from '../rehabCheck'
import { rehabRule, getRehabView } from '../rehab'
import { resetFakeDb } from './fakeDb'

vi.mock('../../db/database', async importOriginal => (await import('./fakeDb')).mockDatabase(importOriginal))

const at = (y, m, d, h = 10, min = 0) => new Date(y, m - 1, d, h, min).getTime()
const reha = (over = {}) => ({
  active: true, protocol: 'biceps_lhb', phase: 2, side: 'right',
  startedAt: at(2026, 11, 22), phaseStartedAt: at(2026, 12, 1), frozenTMs: { deadlift: 100 }, ...over,
})

const loadLog = (date, kg, pain, { h = 18, min = 40, id } = {}) => ({
  ...(id ? { id } : {}), block: 'load', date, status: 'done', finishedAt: new Date(`${date}T00:00:00`).getTime() + (h * 60 + min) * 60000,
  painDuring: pain,
  items: [{ id: 'rehab_band_er', status: 'done', doneSets: 3 }, { id: 'rehab_eccentric_curl', status: 'done', doneSets: 3, ...(kg != null ? { weightKg: kg } : {}) }],
})

describe('Belastungsblock-Daten (§5.2)', () => {
  it('erst ab Phase 2, in Phase 1 und 3 keiner; Reihenfolge Aufwärmen + 6 Übungen mit Texten und Links', () => {
    expect(loadBlockDef(reha({ phase: 1 }))).toBeNull()
    expect(loadBlockDef(reha({ phase: 3 }))).toBeNull()
    expect(loadBlockDef(reha({ active: false }))).toBeNull()
    const plan = loadBlockPlan(reha())
    expect(plan.map(p => p.id)).toEqual([
      'rehab_iso_biceps', 'rehab_band_er', 'rehab_band_ir', 'rehab_prone_ytw', 'rehab_wall_pushup_plus', 'rehab_eccentric_curl', 'hammer_curls',
    ])
    for (const p of plan.filter(x => !x.warmup && x.id !== 'hammer_curls')) expect(p.link, p.id).toMatch(/^https:/)
    expect(plan.filter(p => p.weight).map(p => p.id)).toEqual(['rehab_eccentric_curl'])
    expect(plan.every(p => p.name && p.how)).toBe(true)
  })
})

describe('48-h-Fälligkeit', () => {
  const last = loadLog('2026-12-08', 5, 2)
  const t0 = last.finishedAt
  it('ohne bisherige Durchführung sofort fällig', () => {
    expect(loadBlockDue([], at(2026, 12, 8))).toEqual({ due: true, dueAt: null, lastAt: null })
  })
  it('1 ms vor 48 h: noch nicht fällig', () => {
    const r = loadBlockDue([last], t0 + 48 * HOUR_MS - 1)
    expect(r.due).toBe(false)
    expect(r.dueAt).toBe(t0 + 48 * HOUR_MS)
  })
  it('genau 48 h: fällig', () => {
    expect(loadBlockDue([last], t0 + 48 * HOUR_MS).due).toBe(true)
  })
  it('48 h sind Realstunden, auch über die Zeitumstellung; zählt die jüngste Durchführung', () => {
    const l1 = { ...last, finishedAt: at(2027, 3, 27, 18, 40) }
    const l0 = { ...last, finishedAt: at(2027, 3, 20, 18, 40) }
    expect(lastLoadAt([l0, l1])).toBe(l1.finishedAt)
    expect(loadBlockDue([l0, l1], l1.finishedAt + 48 * HOUR_MS).dueAt).toBe(l1.finishedAt + 48 * HOUR_MS)
  })
  it('Kurzblock-Logs (daily) zählen nicht', () => {
    expect(loadBlockDue([{ block: 'daily', date: '2026-12-08', finishedAt: t0 }], t0 + 1).due).toBe(true)
  })
})

describe('Gewichtsvorschlag Exzentrische Curls (§6.5)', () => {
  const today = at(2026, 12, 15)
  it('erstes Mal: kein Vorschlag, Platzhalter ca. 5 kg', () => {
    expect(eccentricSuggestion([], today)).toMatchObject({ suggestedKg: null, reason: 'start', startKg: 5 })
  })
  it('vor Ablauf einer Woche: letztes Gewicht', () => {
    const s = eccentricSuggestion([loadLog('2026-12-10', 5, 2)], today)
    expect(s).toMatchObject({ suggestedKg: 5, lastKg: 5, lastPain: 2, increased: false })
  })
  it('nach einer Woche ohne Schmerz > 3: +1 kg', () => {
    const s = eccentricSuggestion([loadLog('2026-12-06', 5, 2), loadLog('2026-12-10', 5, 3)], today)
    expect(s).toMatchObject({ suggestedKg: 6, increased: true, reason: 'plus' })
  })
  it('Schmerz 4 in der Woche: letztes Gewicht bleibt (kein +1)', () => {
    const s = eccentricSuggestion([loadLog('2026-12-06', 5, 2), loadLog('2026-12-10', 5, 4)], today)
    expect(s).toMatchObject({ suggestedKg: 5, increased: false })
  })
  it('Schmerz > 3 im Kurzblock der Woche blockiert ebenfalls', () => {
    const daily = { block: 'daily', date: '2026-12-12', status: 'done', painDuring: 5, items: [] }
    expect(eccentricSuggestion([loadLog('2026-12-06', 5, 2), daily], today).increased).toBe(false)
  })
  it('Schmerz nicht erfasst: kein Beweis → kein +1', () => {
    expect(eccentricSuggestion([loadLog('2026-12-06', 5, null)], today).increased).toBe(false)
  })
  it('neues Gewicht startet die Woche neu (6 kg seit 12.12. → noch kein +1)', () => {
    const s = eccentricSuggestion([loadLog('2026-12-06', 5, 2), loadLog('2026-12-12', 6, 1)], today)
    expect(s).toMatchObject({ suggestedKg: 6, lastKg: 6, increased: false })
  })
  it('Gewicht je Satz ohne erledigte Sätze zählt nicht', () => {
    const noSets = loadLog('2026-12-12', 9, 1)
    noSets.items[1].doneSets = 0
    expect(eccentricSuggestion([loadLog('2026-12-06', 5, 2), noSets], today).lastKg).toBe(5)
  })
})

describe('Speichern: rehabLogs mit block "load"', () => {
  beforeEach(() => resetFakeDb(db))
  it('Eintrag mit Gewicht wird gespeichert und ist von der Kurzblock-Serie getrennt', async () => {
    const id = await saveRun(loadLog('2026-12-08', 6, 2))
    const [row] = await getLogs()
    expect(row).toMatchObject({ id, block: 'load', painDuring: 2 })
    expect(row.items.find(i => i.id === 'rehab_eccentric_curl').weightKg).toBe(6)
    expect(series(await getLogs(), '2026-12-08')).toBe(0)
    expect(dayStatus(await getLogs(), '2026-12-08')).toBeNull()
  })
  it('Ein Haupt-Eintrag je Tag und Block: zweiter Lauf wird „extra“; Kurzblock am selben Tag unabhängig', async () => {
    await saveRun(loadLog('2026-12-08', 6, 2))
    await saveRun(loadLog('2026-12-08', 6, 1))
    await saveRun({ block: 'daily', date: '2026-12-08', status: 'done', items: [{ id: 'x', status: 'done', doneSets: 1 }] })
    const rows = await getLogs()
    expect(rows.filter(r => r.block === 'load' && !r.extra)).toHaveLength(1)
    expect(rows.filter(r => r.block === 'load' && r.extra)).toHaveLength(1)
    expect(rows.filter(r => r.block === 'daily')).toHaveLength(1)
  })
  it('ohne erledigten Satz wird nichts gespeichert; unbekannter Block wird abgelehnt', async () => {
    const empty = loadLog('2026-12-08', 6, 2); empty.items.forEach(i => { i.doneSets = 0 })
    expect(await saveRun(empty)).toBeNull()
    expect(() => saveRun({ block: 'quatsch', date: 'x', items: [] })).toThrow()
  })
})

// ─── Morgenabfrage und Rückstufung ───────────────────────────────────────────

const gkLog = (day, over = {}) => ({ id: 1, week: 18, day: 1, completed: true, endedAt: at(2026, 12, day, 19), rehab: { protocol: 'biceps_lhb', phase: 2 }, exercises: [], ...over })
const MORNING = at(2026, 12, 9, 8) // Morgen nach Einheit am 08.12.
const base = (over = {}) => ({ rehab: reha(), workoutLogs: [gkLog(8)], rehabLogs: [], check: null, now: MORNING, ...over })

describe('Morgenabfrage (§6.6, E9 (3))', () => {
  beforeEach(() => resetFakeDb(db))
  it('am Morgen nach einer GK-Einheit fällig', () => {
    expect(morningPoll(base())).toEqual({ due: true, reason: 'due' })
  })
  it('auch am Morgen nach einem Belastungsblock (ohne GK)', () => {
    expect(morningPoll(base({ workoutLogs: [], rehabLogs: [loadLog('2026-12-08', 5, 1)] })).due).toBe(true)
  })
  it('nicht ohne Einheit am Vortag, nicht nach Kurzblock allein, nicht bei Nicht-Reha-Einheit', () => {
    expect(morningPoll(base({ workoutLogs: [] })).reason).toBe('no-session')
    expect(morningPoll(base({ workoutLogs: [], rehabLogs: [{ block: 'daily', date: '2026-12-08', status: 'done', items: [] }] })).due).toBe(false)
    expect(morningPoll(base({ workoutLogs: [gkLog(8, { rehab: undefined })] })).due).toBe(false)
    expect(morningPoll(base({ now: at(2026, 12, 10, 8) })).due).toBe(false) // zwei Tage her
  })
  it('vor 04:00 zählt noch der Vortag (kein neuer Morgen)', () => {
    expect(morningPoll(base({ now: at(2026, 12, 9, 3, 30) })).due).toBe(false)
  })
  it('höchstens EINE Abfrage pro Morgen: nach der Antwort nicht mehr, zweite Antwort wird verworfen', async () => {
    expect(await answerMorning('same', { now: MORNING })).toMatchObject({ answer: 'same' })
    const check = await loadCheck()
    expect(morningPoll(base({ check, now: MORNING + 3600000 }))).toEqual({ due: false, reason: 'answered' })
    expect(await answerMorning('better', { now: MORNING + 5000 })).toBeNull()
    expect((await loadCheck()).answers['2026-12-09'].answer).toBe('same')
  })
  it('GK und Belastungsblock am selben Vortag ergeben trotzdem nur eine Frage', async () => {
    const b = base({ rehabLogs: [loadLog('2026-12-08', 5, 1)] })
    expect(morningPoll(b).due).toBe(true)
    await answerMorning('better', { now: MORNING })
    expect(morningPoll({ ...b, check: await loadCheck() }).due).toBe(false)
  })
  it('nur gültige Antworten; nur bei aktiver Reha in gk', async () => {
    await expect(answerMorning('super')).rejects.toThrow()
    expect(morningPoll(base({ rehab: reha({ active: false }) })).due).toBe(false)
    expect(morningPoll({ ...base(), program: 'sbs' }).due).toBe(false)
  })
})

describe('Rückstufungs-Vorschlag und Vorrang des Banners', () => {
  beforeEach(async () => {
    resetFakeDb(db)
    await db.appState.put({ key: 'rehab', value: reha() })
    await db.workoutLogs.put(gkLog(8))
  })
  const gkPainWorse = (value, exerciseId = 'deadlift') => gkLog(8, { rehabPain: { value, exerciseId, at: at(2026, 12, 8, 20) } })

  it('Schmerz > 3 nach GK erzeugt Vorschlag mit Übungsbezug; Schmerz = 3 nicht', () => {
    const s = rehabSuggestion(base({ workoutLogs: [gkPainWorse(5)] }))
    expect(s).toMatchObject({ source: 'gk', pain: 5, exerciseId: 'deadlift', painLimit: 3, general: false })
    expect(rehabSuggestion(base({ workoutLogs: [gkPainWorse(3)] }))).toBeNull()
  })
  it('Schmerz > 3 im Kurzblock oder Belastungsblock: allgemeiner Vorschlag ohne Übungsbezug', () => {
    for (const block of ['daily', 'load']) {
      const s = rehabSuggestion(base({ workoutLogs: [], rehabLogs: [{ id: 3, block, date: '2026-12-08', status: 'done', painDuring: 4, items: [], finishedAt: at(2026, 12, 8, 19) }] }))
      expect(s, block).toMatchObject({ source: block, general: true, options: ['phase'] })
    }
  })
  it('„schlechter“ am Morgen löst aus; „gleich/besser“ nicht', () => {
    const mk = answer => ({ answers: { '2026-12-09': { answer, at: MORNING } }, handled: {} })
    expect(rehabSuggestion(base({ check: mk('worse') }))).toMatchObject({ source: 'morning', general: true })
    expect(rehabSuggestion(base({ check: mk('same') }))).toBeNull()
    expect(rehabSuggestion(base({ check: mk('better') }))).toBeNull()
  })
  it('Phase 1: nur „Last −10 %“; ab Phase 2 zusätzlich „eine Phase zurück“', () => {
    const w = [gkPainWorse(5)]
    expect(rehabSuggestion(base({ rehab: reha({ phase: 1 }), workoutLogs: w })).options).toEqual(['load'])
    expect(rehabSuggestion(base({ workoutLogs: w })).options).toEqual(['load', 'phase'])
  })
  it('Banner hat Vorrang: bei offenem Banner keine Morgenabfrage; nach Bearbeitung wieder möglich', async () => {
    const b = base({ workoutLogs: [gkPainWorse(6)] })
    expect(rehabSuggestion(b)).not.toBeNull()
    expect(morningPoll(b)).toEqual({ due: false, reason: 'banner' })
    await applySuggestion(rehabSuggestion(b), 'ignore', { now: MORNING })
    const check = await loadCheck()
    expect(rehabSuggestion({ ...b, check })).toBeNull()
    expect(morningPoll({ ...b, check }).due).toBe(true)
  })
  it('„schlechter“ am Morgen: Banner statt weiterer Abfrage; nie beides zugleich', async () => {
    await answerMorning('worse', { now: MORNING })
    const b = base({ check: await loadCheck() })
    expect(rehabSuggestion(b)).not.toBeNull()
    expect(morningPoll(b).due).toBe(false)
  })
  it('Alte Auslöser (> 3 Tage) und Auslöser vor dem Phasenstart erzeugen kein Banner', () => {
    expect(rehabSuggestion(base({ workoutLogs: [gkPainWorse(6)], now: at(2026, 12, 14, 8) }))).toBeNull()
    expect(rehabSuggestion(base({ workoutLogs: [gkPainWorse(6)], rehab: reha({ phaseStartedAt: at(2026, 12, 9) }) }))).toBeNull()
  })
  it('Banner nur bei aktiver Reha in gk', () => {
    expect(rehabSuggestion(base({ workoutLogs: [gkPainWorse(6)], rehab: reha({ active: false }) }))).toBeNull()
    expect(rehabSuggestion({ ...base({ workoutLogs: [gkPainWorse(6)] }), program: 'sbs' })).toBeNull()
  })

  it('OHNE Bestätigung ändert sich nichts (Vorschlag berechnen, anzeigen, Zustand identisch)', async () => {
    const before = JSON.stringify(await db.appState.toArray())
    const tmBefore = JSON.stringify(await db.exercises.toArray())
    const s = rehabSuggestion(base({ workoutLogs: [gkPainWorse(7)] }))
    await recordGkPain(1, 7, 'deadlift') // Eingabe selbst speichert nur den Schmerzwert am Log
    expect(s).not.toBeNull()
    expect(JSON.stringify(await db.appState.toArray())).toBe(before)
    expect(JSON.stringify(await db.exercises.toArray())).toBe(tmBefore)
    expect((await getRehabView()).loadReductions).toBeUndefined()
    expect((await getRehabView()).phase).toBe(2)
  })

  it('recordGkPain speichert Wert + Übung am Log, prüft 0–10; daraus entsteht der Auslöser', async () => {
    await recordGkPain(1, 5, 'deadlift', at(2026, 12, 8, 20))
    expect((await db.workoutLogs.get(1)).rehabPain).toMatchObject({ value: 5, exerciseId: 'deadlift' })
    await expect(recordGkPain(1, 11)).rejects.toThrow()
    await expect(recordGkPain(1, 2.5)).rejects.toThrow()
    const logs = await db.workoutLogs.toArray()
    expect(painTriggers({ rehab: reha(), workoutLogs: logs, rehabLogs: [], check: null })).toHaveLength(1)
  })

  it('Übernehmen „Last −10 %“: Faktor 0,9 auf der Übung ab der nächsten Einheit, TM bleibt', async () => {
    const s = rehabSuggestion(base({ workoutLogs: [gkPainWorse(5)] }))
    await applySuggestion(s, 'load', { now: MORNING })
    const rehab = await getRehabView()
    expect(rehab.loadReductions.deadlift).toMatchObject({ factor: 0.9 })
    expect(rehabRule(rehab, 'deadlift')).toMatchObject({ factor: 0.9 })
    expect(rehab.phase).toBe(2)
    expect((await loadCheck()).handled[s.key].choice).toBe('load')
  })
  it('Übernehmen „eine Phase zurück“ (ab Phase 2): Phase −1, Haken zurück, Reduktionen weg', async () => {
    const s = rehabSuggestion(base({ workoutLogs: [gkPainWorse(5)] }))
    await applySuggestion(s, 'phase', { now: MORNING })
    const rehab = await getRehabView()
    expect(rehab).toMatchObject({ phase: 1, criteria: {}, phaseStartedAt: MORNING })
    expect(rehab.lastChange).toMatchObject({ from: 2, to: 1 }) // Rückgängig möglich
  })
  it('Phase 1: „eine Phase zurück“ wird abgelehnt; „Last −10 %“ ohne Übungsbezug auch', async () => {
    await db.appState.put({ key: 'rehab', value: reha({ phase: 1 }) })
    await expect(applySuggestion({ key: 'k', exerciseId: 'deadlift' }, 'phase')).rejects.toThrow()
    await expect(applySuggestion({ key: 'k', exerciseId: null }, 'load')).rejects.toThrow()
    expect((await getRehabView()).phase).toBe(1)
  })
  it('„Ignorieren“ ändert nur das Merkbuch; ein NEUER Auslöser meldet sich wieder', async () => {
    const s = rehabSuggestion(base({ workoutLogs: [gkPainWorse(5)] }))
    await applySuggestion(s, 'ignore')
    expect(await getRehabView()).toMatchObject(reha())
    const check = await loadCheck()
    const newer = gkLog(9, { id: 2, rehabPain: { value: 6, exerciseId: 'rdl', at: at(2026, 12, 9, 20) } })
    expect(rehabSuggestion(base({ workoutLogs: [gkPainWorse(5), newer], check, now: at(2026, 12, 10, 8) }))).toMatchObject({ exerciseId: 'rdl' })
  })
})
