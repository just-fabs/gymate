import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  lastWorkoutTs, pauseDeloadDue, tickPauseDeload, buildExerciseLogs,
  PAUSE_DELOAD_FACTOR, startManualDeload, MANUAL_DELOAD_FACTOR, MANUAL_DELOAD_SESSIONS,
} from '../autoregulation'
import { db } from '../../db/database'
import { resetFakeDb } from './fakeDb'

vi.mock('../../db/database', async importOriginal => (await import('./fakeDb')).mockDatabase(importOriginal))

beforeEach(() => resetFakeDb(db))

const DAY = 86400000
const daysAgo = n => Date.now() - n * DAY

describe('lastWorkoutTs', () => {
  it('ignoriert unfertige Einheiten', () => {
    const ts = daysAgo(3)
    expect(lastWorkoutTs([
      { completed: false, endedAt: Date.now() },
      { completed: true, endedAt: ts },
    ])).toBe(ts)
  })
  it('nimmt das Datum, wenn endedAt fehlt (Alt-Logs)', () => {
    expect(lastWorkoutTs([{ completed: true, date: '2026-01-15' }])).toBe(Date.parse('2026-01-15'))
  })
  it('null ohne abgeschlossene Einheiten', () => {
    expect(lastWorkoutTs([])).toBe(null)
    expect(lastWorkoutTs([{ completed: false, endedAt: 1 }])).toBe(null)
  })
})

describe('pauseDeloadDue', () => {
  it('13 Tage: kein Vorschlag, 15 Tage: Vorschlag', () => {
    expect(pauseDeloadDue(daysAgo(13), null, null)).toBe(false)
    expect(pauseDeloadDue(daysAgo(15), null, null)).toBe(true)
  })
  it('nicht während einer laufenden Deload-Phase', () => {
    expect(pauseDeloadDue(daysAgo(15), null, { factor: 0.9, remainingSessions: 2 })).toBe(false)
  })
  it('nicht erneut, wenn für dieses Training schon abgelehnt', () => {
    const ts = daysAgo(15)
    expect(pauseDeloadDue(ts, ts, null)).toBe(false)
    expect(pauseDeloadDue(ts, daysAgo(40), null)).toBe(true) // ältere Ablehnung zählt nicht
  })
  it('ohne Trainingshistorie kein Vorschlag', () => {
    expect(pauseDeloadDue(null, null, null)).toBe(false)
  })
})

describe('tickPauseDeload — Rückkehr auf 100 %', () => {
  it('zählt herunter und endet bei null', () => {
    const s3 = { factor: 0.9, remainingSessions: 3 }
    const s2 = tickPauseDeload(s3)
    const s1 = tickPauseDeload(s2)
    expect(s2.remainingSessions).toBe(2)
    expect(s1.remainingSessions).toBe(1)
    expect(tickPauseDeload(s1)).toBe(null)
  })
  it('null bleibt null', () => expect(tickPauseDeload(null)).toBe(null))
})

describe('buildExerciseLogs mit Deload-Faktor', () => {
  const squat = { id: 'squat', type: 'main', trainingMax: 100, intensity: 0.875, repsPerSet: 3, setGoal: 3, lastSetRIRTarget: 0, rounding: 2.5 }
  const db = { id: 'db_bench', type: 'variation', equipment: 'dumbbell', trainingMax: 30, intensity: 0.75, repsPerSet: 8, setGoal: 3, lastSetRIRTarget: 0, rounding: 5 }
  const bw = { id: 'dips', type: 'accessory', equipment: 'bodyweight', trainingMax: 0, intensity: 1, repsPerSet: 8, setGoal: 3, lastSetRIRTarget: 1, rounding: 1.25 }

  it('ohne Faktor unverändert', () => {
    expect(buildExerciseLogs([squat])[0].weight).toBe(87.5)
  })
  it('senkt die Last um 10 % und rastet auf rounding', () => {
    const [entry] = buildExerciseLogs([squat], 'sbs', {}, PAUSE_DELOAD_FACTOR)
    expect(entry.weight).toBe(80) // 100*0.9*0.875 = 78.75 -> 80 auf 2,5er-Raster
    expect(entry.weight % 2.5).toBe(0)
  })
  it('Kurzhantel bleibt im 5er-Raster', () => {
    const [entry] = buildExerciseLogs([db], 'sbs', {}, PAUSE_DELOAD_FACTOR)
    expect(entry.weight % 5).toBe(0)
    expect(entry.weight).toBeLessThan(buildExerciseLogs([db])[0].weight)
  })
  it('Körpergewichtsübung ohne Zusatz bleibt bei 0', () => {
    expect(buildExerciseLogs([bw], 'sbs', {}, PAUSE_DELOAD_FACTOR)[0].weight).toBe(0)
  })
})

describe('startManualDeload — selbst gewählter Wiedereinstieg nach Pause', () => {
  it('setzt Faktor −25 % und genau 1 Einheit, markiert als manuell', async () => {
    const state = await startManualDeload()
    expect(state.factor).toBe(MANUAL_DELOAD_FACTOR)
    expect(state.factor).toBe(0.75)
    expect(state.remainingSessions).toBe(MANUAL_DELOAD_SESSIONS)
    expect(state.remainingSessions).toBe(1)
    expect(state.manual).toBe(true)
  })
  it('schreibt den Zustand in appState unter demselben Key wie der Pausen-Deload', async () => {
    await startManualDeload()
    const stored = (await db.appState.get('pauseDeload'))?.value
    expect(stored.factor).toBe(0.75)
    expect(stored.manual).toBe(true)
  })
  it('nach EINEM Tick zurück auf 100 % (nur diese Einheit betroffen)', async () => {
    const state = await startManualDeload()
    expect(tickPauseDeload(state)).toBe(null)
  })
  it('senkt die Last bei der einen Einheit um 25 % und rastet auf rounding', () => {
    const squat = { id: 'squat', type: 'main', trainingMax: 100, intensity: 0.875, repsPerSet: 3, setGoal: 3, lastSetRIRTarget: 0, rounding: 2.5 }
    const [entry] = buildExerciseLogs([squat], 'sbs', {}, MANUAL_DELOAD_FACTOR)
    expect(entry.weight).toBe(65) // 100*0.75*0.875 = 65.625 -> 65 auf 2,5er-Raster
    expect(entry.weight % 2.5).toBe(0)
    expect(entry.weight).toBeLessThan(buildExerciseLogs([squat], 'sbs', {}, PAUSE_DELOAD_FACTOR)[0].weight) // deutlicher als der automatische 10%-Deload
  })
})
