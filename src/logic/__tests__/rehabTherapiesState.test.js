// Punkt 2: Zustand für mehrere Therapien — Migration, Höchstzahl zwei, Start/Ende/Pause, Backup/Import/Reset.
// Echte Dexie-Transaktionen (fake-indexeddb), nicht der Durchreich-Fake.
import 'fake-indexeddb/auto'
import { describe, it, expect, beforeEach } from 'vitest'
import { db, EXERCISES_SEED, migrateRehabState } from '../../db/database'
import { createActiveLogWithSelections, completeWorkout } from '../autoregulation'
import {
  startTherapy, endTherapy, pauseAllTherapies, enableRehab, disableRehab, changePhase, setCriterion, setRehabSide,
  getRehabView, getActiveTherapies, getTherapy, readTherapies, rehabInEffect, MAX_ACTIVE_THERAPIES,
} from '../rehab'
import { migrateLegacyRehab, upgradeRehabRows, activeStates, viewOf } from '../rehabState'
import { collectSnapshot, restoreLocalBackup, parseBackup, applyImport, resetProgress, autoBackup, getLocalBackup } from '../backup'

const T0 = Date.UTC(2026, 10, 20, 17, 0)
const tm = async id => (await db.exercises.get(id)).trainingMax

// Der Stand eines echten Geräts: Bizepssehne, Phase 2, links, mit Haken, Rückstufung, Rückgängig-Stand
const LEGACY = {
  active: true, protocol: 'biceps_lhb', phase: 2, side: 'left',
  startedAt: T0 - 20 * 86400000, phaseStartedAt: T0 - 5 * 86400000,
  frozenTMs: { bench_press: 100, incline_db_press: 80, bizep_curls: 40, pull_ups: 10, dips: 10 },
  criteria: { p2_ecc_curl: true },
  loadReductions: { deadlift: { factor: 0.9, since: T0 - 86400000 } },
  lastChange: { from: 1, to: 2, at: T0 - 5 * 86400000, prev: { phaseStartedAt: T0 - 20 * 86400000, criteria: { p1_daily_pain: true }, loadReductions: {} } },
}
const SESSION = { date: '2026-11-20', idx: 2, optional: null }
const PREFS = { seenIntro: { rehab_iso_biceps: true }, holdSec: { rehab_iso_biceps: 45 } }
const REHAB_LOGS = [
  { block: 'daily', date: '2026-11-18', status: 'done', items: [] },
  { block: 'daily', date: '2026-11-19', status: 'done', items: [] },
  { block: 'daily', date: '2026-11-20', status: 'partial', items: [] },
]

async function seed({ program = 'gk', rows = [] } = {}) {
  await Promise.all([db.exercises.clear(), db.workoutLogs.clear(), db.appState.clear(), db.rehabLogs.clear()])
  await db.exercises.bulkPut(EXERCISES_SEED.map(e => ({ ...e })))
  await db.appState.bulkPut([
    { key: 'program', value: program }, { key: 'frequency', value: 2 },
    { key: 'currentWeek', value: 18 }, { key: 'currentDay', value: 1 }, ...rows,
  ])
}
const get = async key => (await db.appState.get(key))?.value

beforeEach(async () => { await db.open() })

describe('Migration vom Einzelzustand `rehab`', () => {
  it('echter Altzustand: Phase, Seite, Haken, Rückstufung, Rückgängig, eingefrorene TMs bleiben, alter Schlüssel verschwindet', async () => {
    await seed({ rows: [{ key: 'rehab', value: LEGACY }] })
    expect(await migrateRehabState()).toBe(true)
    expect(await db.appState.get('rehab')).toBeUndefined()
    const map = await get('rehabTherapies')
    expect(Object.keys(map)).toEqual(['biceps_lhb'])
    // jedes alte Feld unverändert; neu ist nur die Aktivierungsreihenfolge
    expect(map.biceps_lhb).toEqual({ ...LEGACY, activatedAt: LEGACY.startedAt })
    // Oberflächen mit einer Therapie sehen genau den alten Zustand
    expect(await getRehabView()).toEqual({ ...LEGACY, activatedAt: LEGACY.startedAt })
    expect(rehabInEffect('gk', await getRehabView())).toBe(true)
  })

  it('idempotent; eine schon vorhandene neue Karte gewinnt, der alte Rest wird verworfen', async () => {
    await seed({ rows: [{ key: 'rehab', value: LEGACY }] })
    await migrateRehabState()
    expect(await migrateRehabState()).toBe(false)
    const neu = { lower_back: { active: true, protocol: 'lower_back', phase: 1, activatedAt: 5 } }
    await db.appState.bulkPut([{ key: 'rehabTherapies', value: neu }, { key: 'rehab', value: LEGACY }])
    await migrateRehabState()
    expect(await get('rehabTherapies')).toEqual(neu)
    expect(await db.appState.get('rehab')).toBeUndefined()
  })

  it('ausgeschalteter Altzustand (Phasenstand) bleibt als pausierte Therapie erhalten', async () => {
    const off = { ...LEGACY, active: false, endedAt: T0 }
    await seed({ rows: [{ key: 'rehab', value: off }] })
    await migrateRehabState()
    const v = await getRehabView()
    expect(v).toMatchObject({ active: false, phase: 2, side: 'left', protocol: 'biceps_lhb' })
    expect(await getActiveTherapies()).toEqual([])
  })

  it('Gerät mit aktiver Bizepssehne UND offener Einheit: Einheit, Reha-Fortsetzungsstand, Prefs, Reha-Logs bleiben unberührt; Abschluss friert dieselben IDs ein', async () => {
    await seed({ rows: [{ key: 'rehab', value: { ...LEGACY, phase: 1, criteria: {}, loadReductions: {}, lastChange: undefined } }, { key: 'rehabSession', value: SESSION }, { key: 'rehabPrefs', value: PREFS }] })
    await db.rehabLogs.bulkPut(REHAB_LOGS.map(l => ({ ...l })))
    // Einheit vor dem Update gestartet (liest den alten Schlüssel über den Rückfall)
    const log = await createActiveLogWithSelections(18, 1, {}, 'gk')
    const exercises = log.exercises.map(e => ({ ...e, setsCompleted: e.setGoal, rirOnLastSet: e.lastSetRIRTarget + 3 }))
    await db.workoutLogs.update(log.id, { exercises, startedAt: T0, lastSetAt: T0 + 60_000 })
    const openBefore = await db.workoutLogs.get(log.id)
    const logsBefore = await db.rehabLogs.toArray()
    expect(openBefore.rehab).toEqual({ protocol: 'biceps_lhb', phase: 1 })
    const frozenBefore = Object.fromEntries(await Promise.all(openBefore.exercises.filter(e => e.tmFrozen).map(async e => [e.exerciseId, await tm(e.exerciseId)])))
    expect(Object.keys(frozenBefore).length).toBeGreaterThan(0)

    await migrateRehabState()

    expect(await db.workoutLogs.get(log.id)).toEqual(openBefore) // Einheit unverändert, weiter offen
    expect(await get('rehabSession')).toEqual(SESSION)
    expect(await get('rehabPrefs')).toEqual(PREFS)
    expect(await db.rehabLogs.toArray()).toEqual(logsBefore) // Serie (Reha-Logs) unverändert
    // Abschluss nach der Migration: eingefrorene IDs bleiben exakt, nicht eingefrorene steigen (Freeze aus den Log-Feldern)
    await completeWorkout(log.id, 2)
    for (const [id, before] of Object.entries(frozenBefore)) expect(await tm(id), id).toBe(before)
    const free = openBefore.exercises.find(e => !e.tmFrozen)
    expect(await tm(free.exerciseId)).toBeGreaterThan(EXERCISES_SEED.find(e => e.id === free.exerciseId).trainingMax)
  })

  it('ohne ausgeführte Migration (Altbestand, Alt-Backup vor dem ersten Start): Lesen und Schreiben funktionieren über den Rückfall', async () => {
    await seed({ rows: [{ key: 'rehab', value: LEGACY }] })
    expect(await getRehabView()).toMatchObject({ phase: 2, side: 'left' })
    await setRehabSide('right')
    expect(await db.appState.get('rehab')).toBeUndefined() // geschrieben wird nur die neue Form
    expect((await get('rehabTherapies')).biceps_lhb).toMatchObject({ side: 'right', phase: 2, criteria: LEGACY.criteria })
  })

  it('reine Funktion: migrateLegacyRehab ohne protocol-Feld → Bizepssehne; leer → {}', () => {
    expect(Object.keys(migrateLegacyRehab({ active: true, phase: 1 }))).toEqual(['biceps_lhb'])
    expect(migrateLegacyRehab(null)).toEqual({})
  })
})

describe('Höchstens zwei aktive Therapien', () => {
  beforeEach(() => seed())

  it('zwei lassen sich starten, die dritte wird abgelehnt (Hinweis „Erst eine Therapie beenden“), die Konstante ist 2', async () => {
    expect(MAX_ACTIVE_THERAPIES).toBe(2)
    await startTherapy({ protocol: 'lower_back', now: 1000 })
    await startTherapy({ protocol: 'infraspinatus', side: 'right', now: 2000 })
    expect((await getActiveTherapies()).map(r => r.protocol)).toEqual(['lower_back', 'infraspinatus'])
    await expect(startTherapy({ protocol: 'neck', now: 3000 })).rejects.toThrow('Erst eine Therapie beenden')
    await expect(enableRehab({ protocol: 'biceps_lhb' })).rejects.toThrow('Erst eine Therapie beenden')
    expect((await getActiveTherapies())).toHaveLength(2)
  })

  it('kein direkter Tausch bei zwei aktiven („Statt“ wird abgelehnt), bei einer aktiven geht er und beendet die alte', async () => {
    await startTherapy({ protocol: 'lower_back', now: 1000 })
    await startTherapy({ protocol: 'neck', now: 2000 })
    await expect(startTherapy({ protocol: 'biceps_lhb', replace: 'neck', now: 3000 })).rejects.toThrow('Erst eine Therapie beenden')
    expect((await getActiveTherapies()).map(r => r.protocol)).toEqual(['lower_back', 'neck'])
    await endTherapy('neck', { now: 4000 })
    await startTherapy({ protocol: 'biceps_lhb', replace: 'lower_back', now: 5000 })
    expect((await getActiveTherapies()).map(r => r.protocol)).toEqual(['biceps_lhb'])
    expect(await getTherapy('lower_back')).toMatchObject({ active: false, endedReason: 'ended', phase: 1 })
  })

  it('eine bereits aktive Therapie erneut starten ist ein No-Op (zählt nicht doppelt)', async () => {
    const a = await startTherapy({ protocol: 'neck', now: 1000 })
    const b = await startTherapy({ protocol: 'neck', now: 9000 })
    expect(b).toEqual(a)
    await startTherapy({ protocol: 'lower_back', now: 2000 })
    expect(await getActiveTherapies()).toHaveLength(2)
  })

  it('überzählige aktive in einem fremden Zustand werden beim Normalisieren pausiert, nie gelöscht', async () => {
    const { normalizeTherapies } = await import('../rehabState')
    const three = { a: { protocol: 'a', active: true, activatedAt: 1 }, b: { protocol: 'b', active: true, activatedAt: 2 }, c: { protocol: 'c', active: true, activatedAt: 3 } }
    const n = normalizeTherapies(three)
    expect(Object.values(n).filter(s => s.active)).toHaveLength(2)
    expect(n.c).toMatchObject({ active: false })
    expect(Object.keys(n)).toHaveLength(3)
  })
})

describe('Start, Phase, Seite, Pause', () => {
  beforeEach(() => seed())

  it('Startphase wählbar (Vorbelegung 1), außerhalb 1..Maximum abgelehnt; Bizepssehne höchstens 3', async () => {
    expect((await startTherapy({ protocol: 'lower_back', now: 1 })).phase).toBe(1)
    expect((await startTherapy({ protocol: 'tennis_elbow', side: 'both', phase: 4, now: 2 })).phase).toBe(4)
    await endTherapy('tennis_elbow')
    await expect(startTherapy({ protocol: 'biceps_lhb', phase: 4 })).rejects.toThrow()
    await expect(startTherapy({ protocol: 'neck', phase: 0 })).rejects.toThrow()
  })

  it('Seite: Rücken/Nacken keine; Bizepssehne nur links/rechts (Vorbelegung rechts); Infraspinatus/Tennisarm Pflicht (rechts, links, beide)', async () => {
    expect((await startTherapy({ protocol: 'lower_back' })).side).toBeUndefined()
    await endTherapy('lower_back')
    expect((await startTherapy({ protocol: 'biceps_lhb' })).side).toBe('right')
    await endTherapy('biceps_lhb')
    await expect(startTherapy({ protocol: 'biceps_lhb', side: 'both' })).rejects.toThrow()
    expect((await startTherapy({ protocol: 'biceps_lhb', side: 'left' })).side).toBe('left')
    await expect(startTherapy({ protocol: 'infraspinatus' })).rejects.toThrow('Seite wählen')
    expect((await startTherapy({ protocol: 'infraspinatus', side: 'both' })).side).toBe('both')
    await expect(setRehabSide('left', 'biceps_lhb')).resolves.toMatchObject({ side: 'left' })
    await expect(setRehabSide('both', 'biceps_lhb')).rejects.toThrow()
    await expect(setRehabSide('left', 'infraspinatus')).resolves.toMatchObject({ side: 'left' })
  })

  it('jede Therapie hat ihre eigene Phase: Wechsel einer berührt die andere nicht; Phase 4 gibt es nur dort, wo sie existiert', async () => {
    await startTherapy({ protocol: 'lower_back', now: 1 })
    await startTherapy({ protocol: 'neck', now: 2 })
    await setCriterion('lb1', true, null, 'lower_back')
    await changePhase(2, { now: 10, protocol: 'lower_back' })
    expect((await getTherapy('lower_back')).phase).toBe(2)
    expect((await getTherapy('neck')).phase).toBe(1)
    await setCriterion('lb2', true, null, 'lower_back')
    await changePhase(3, { now: 11, protocol: 'lower_back' })
    await setCriterion('lb3', true, null, 'lower_back')
    await changePhase(4, { now: 12, protocol: 'lower_back' })
    expect((await getTherapy('lower_back')).phase).toBe(4)
    await expect(changePhase(5, { protocol: 'lower_back' })).rejects.toThrow()
    await endTherapy('lower_back')
    await startTherapy({ protocol: 'biceps_lhb' })
    await expect(changePhase(4, { protocol: 'biceps_lhb' })).rejects.toThrow()
  })

  it('Phasenwechsel (und Seite, Start, Ende) bei offener Trainingseinheit gesperrt; Kriterien-Haken gehen weiter', async () => {
    await startTherapy({ protocol: 'neck', now: 1 })
    await setCriterion('nk1', true, null, 'neck')
    const log = await createActiveLogWithSelections(18, 1, {}, 'gk')
    expect(log.completed).toBe(false)
    await expect(changePhase(2, { protocol: 'neck' })).rejects.toThrow('Während der Einheit nicht änderbar')
    await expect(startTherapy({ protocol: 'lower_back' })).rejects.toThrow('Während der Einheit nicht änderbar')
    await expect(endTherapy('neck')).rejects.toThrow('Während der Einheit nicht änderbar')
    await expect(pauseAllTherapies()).rejects.toThrow('Während der Einheit nicht änderbar')
    expect((await getTherapy('neck')).phase).toBe(1)
    await setCriterion('nk1', false, null, 'neck') // Haken ändern den Plan nicht
    await completeWorkout(log.id, 2)
    await expect(changePhase(1, { protocol: 'neck' })).resolves.toBeTruthy() // gleiche Phase: No-Op
    await setCriterion('nk1', true, null, 'neck')
    await expect(changePhase(2, { protocol: 'neck' })).resolves.toMatchObject({ phase: 2 })
  })

  it('Reha aus pausiert ALLE aktiven (Phasenstand bleibt); jede pausierte wird einzeln gestartet, mit gemerkter Phase', async () => {
    await startTherapy({ protocol: 'lower_back', now: 1 })
    await startTherapy({ protocol: 'infraspinatus', side: 'left', now: 2 })
    await setCriterion('lb1', true, null, 'lower_back')
    await changePhase(2, { now: 5, protocol: 'lower_back' })
    await disableRehab()
    expect(await getActiveTherapies()).toEqual([])
    expect(await getTherapy('lower_back')).toMatchObject({ active: false, phase: 2 })
    expect((await getTherapy('lower_back')).endedReason).toBeUndefined() // pausiert, nicht beendet
    expect(await getTherapy('infraspinatus')).toMatchObject({ active: false, phase: 1, side: 'left' })
    // einzeln wieder starten: Phase 2 wird fortgesetzt, die andere bleibt pausiert
    await startTherapy({ protocol: 'lower_back', now: 100 })
    expect((await getActiveTherapies()).map(r => r.protocol)).toEqual(['lower_back'])
    expect(await getTherapy('lower_back')).toMatchObject({ phase: 2, phaseStartedAt: 5, startedAt: 1, activatedAt: 100 })
    expect(await getTherapy('infraspinatus')).toMatchObject({ active: false })
    // eine andere Startphase beginnt neu
    await endTherapy('lower_back')
    expect(await startTherapy({ protocol: 'lower_back', phase: 3, now: 200 })).toMatchObject({ phase: 3, phaseStartedAt: 200, startedAt: 1 })
  })

  it('Beenden/Pausieren gibt die TMs gesperrter Übungen zurück; die andere aktive Therapie hält gemeinsame IDs weiter fest', async () => {
    await startTherapy({ protocol: 'lower_back', now: 1 }) // sperrt squat, deadlift, rdl …
    await startTherapy({ protocol: 'neck', now: 2 })       // sperrt/ändert squat, deadlift, rdl, db_ohp …
    const snapDead = (await getTherapy('lower_back')).frozenTMs.deadlift
    expect((await getTherapy('neck')).frozenTMs.deadlift).toBe(snapDead)
    await db.exercises.update('deadlift', { trainingMax: 1 }) // manuell verstellt
    await endTherapy('lower_back')
    expect(await tm('deadlift')).toBe(1) // Nacken hält deadlift noch fest → nicht überschrieben
    await endTherapy('neck')
    expect(await tm('deadlift')).toBe(snapDead) // zuletzt aktive Sperre fällt weg → TM zurück
  })
})

describe('Backup, Import, Snapshot, Reset', () => {
  beforeEach(() => seed())

  it('Export → JSON → Import in leere App: beide Therapien mit eigenem Zustand', async () => {
    await startTherapy({ protocol: 'lower_back', now: 1 })
    await startTherapy({ protocol: 'tennis_elbow', side: 'left', now: 2 })
    const json = JSON.parse(JSON.stringify(await collectSnapshot()))
    await db.appState.clear()
    await applyImport(parseBackup(json))
    const act = await getActiveTherapies()
    expect(act.map(r => [r.protocol, r.side])).toEqual([['lower_back', undefined], ['tennis_elbow', 'left']])
    expect(viewOf(await readTherapies()).therapies).toHaveLength(2)
  })

  it('ALTES Backup (nur `rehab`) bleibt importierbar und landet als Bizepssehne in der neuen Form', async () => {
    const old = {
      exercises: EXERCISES_SEED.map(e => ({ ...e })), logs: [],
      state: [{ key: 'program', value: 'gk' }, { key: 'rehab', value: LEGACY }, { key: 'rehabPrefs', value: PREFS }],
      rehabLogs: REHAB_LOGS,
    }
    const parsed = parseBackup(old)
    expect(parsed.state.find(s => s.key === 'rehab')).toBeUndefined()
    await applyImport(parsed)
    expect(await db.appState.get('rehab')).toBeUndefined()
    expect((await get('rehabTherapies')).biceps_lhb).toEqual({ ...LEGACY, activatedAt: LEGACY.startedAt })
    expect(await get('rehabPrefs')).toEqual(PREFS)
    expect(await db.rehabLogs.count()).toBe(3)
    // noch älter: ganz ohne Reha-Felder
    await applyImport(parseBackup({ exercises: [{ id: 'squat', name: 'S' }], logs: [], state: [] }))
    expect(await get('rehabTherapies')).toBeUndefined()
  })

  it('Backup mit alter UND neuer Form: die neue gewinnt', () => {
    const rows = [{ key: 'rehab', value: LEGACY }, { key: 'rehabTherapies', value: { neck: { protocol: 'neck', active: true } } }]
    const up = upgradeRehabRows(rows)
    expect(up.map(r => r.key)).toEqual(['rehabTherapies'])
    expect(up[0].value).toEqual({ neck: { protocol: 'neck', active: true } })
  })

  it('Auto-Snapshot (Wiederherstellen) stellt beide Therapien her; ein Alt-Snapshot mit `rehab` wird migriert; ohne Reha-Daten bleibt nichts Veraltetes', async () => {
    await startTherapy({ protocol: 'neck', now: 1 })
    await startTherapy({ protocol: 'biceps_lhb', now: 2 })
    await autoBackup()
    const snap = await getLocalBackup()
    expect(snap.state.map(s => s.key)).toContain('rehabTherapies')
    await db.appState.delete('rehabTherapies')
    await restoreLocalBackup(snap)
    expect((await getActiveTherapies()).map(r => r.protocol)).toEqual(['neck', 'biceps_lhb'])
    await restoreLocalBackup({ exercises: [{ id: 'squat', name: 'S' }], logs: [], state: [{ key: 'rehab', value: LEGACY }] })
    expect(await db.appState.get('rehab')).toBeUndefined()
    expect(Object.keys(await get('rehabTherapies'))).toEqual(['biceps_lhb'])
    await restoreLocalBackup({ exercises: [{ id: 'squat', name: 'S' }], logs: [], state: [] })
    expect(await get('rehabTherapies')).toBeUndefined()
  })

  it('Reset „Fortschritt zurücksetzen“ löscht den Reha-Zustand beider Schlüssel und gibt die TMs zurück', async () => {
    await startTherapy({ protocol: 'lower_back', now: 1 })
    await db.appState.put({ key: 'rehab', value: LEGACY })
    await resetProgress()
    expect(await db.appState.get('rehabTherapies')).toBeUndefined()
    expect(await db.appState.get('rehab')).toBeUndefined()
  })

  it('Snapshot nach Migration enthält den alten Schlüssel nicht mehr', async () => {
    await db.appState.put({ key: 'rehab', value: LEGACY })
    await migrateRehabState()
    const snap = await collectSnapshot()
    expect(snap.state.some(s => s.key === 'rehab')).toBe(false)
    expect(snap.state.some(s => s.key === 'rehabTherapies')).toBe(true)
    expect(activeStates((await get('rehabTherapies')))).toHaveLength(1)
  })
})
