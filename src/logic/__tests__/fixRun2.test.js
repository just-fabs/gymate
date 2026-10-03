import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { db, calcWeight, EXERCISES_SEED } from '../../db/database'
import {
  calculateNewTrainingMax, tmAfterWeightEdit, closeTiming, completeWorkout,
  planEntry, pauseDeloadDue, startPauseDeload, PAUSE_DELOAD_FACTOR,
} from '../autoregulation'
import { allLoaded, prefillKey } from '../program'
import { resetProgress, localDate, exportBackup } from '../backup'
import { lastSessionDurationMs, activeDurationMs } from '../stats'
import { isValidWeight } from '../equipment'
import { collectPRs, countPRs } from '../e1rm'
import { resetFakeDb } from './fakeDb'

vi.mock('../../db/database', async importOriginal => (await import('./fakeDb')).mockDatabase(importOriginal))

beforeEach(() => resetFakeDb(db))

const squat = { id: 'squat', type: 'main', trainingMax: 100, intensity: 0.875, rounding: 2.5, repsPerSet: 5, setGoal: 3 }
const main = (setsCompleted, rirOnLastSet) =>
  calculateNewTrainingMax(squat, { setsCompleted, setGoal: 3, rirOnLastSet, lastSetRIRTarget: 0 })

describe('Fund 4 — Gewichts-Edit in der Deload-Einheit', () => {
  it('Deload: kein TM-Rückschluss (TM bleibt, nicht ~9 % zu tief)', () => {
    const exLog = { intensity: 0.875, weight: calcWeight(100 * PAUSE_DELOAD_FACTOR, 0.875, 2.5) }
    expect(tmAfterWeightEdit(squat, exLog, 80, true)).toBeNull()
  })
  it('normale Einheit: TM = Gewicht / Intensität', () => {
    expect(tmAfterWeightEdit(squat, { intensity: 0.8 }, 80, false)).toBe(100)
  })
})

describe('Fund 5 — mehr Sätze als Soll', () => {
  it('4/3 RIR+2 → +2 %', () => expect(main(4, 2)).toBeCloseTo(102))
  it('5/3 RIR+3 → +3 %', () => expect(main(5, 3)).toBeCloseTo(103))
  it('2/3 → weiterhin negativ', () => expect(main(2, 3)).toBeLessThan(100))
  it('3/3 exakt Ziel → ±0 %', () => expect(main(3, 0)).toBe(100))
})

describe('Fund 6 — planReady-Gate', () => {
  const ready = { ex: [], logs: [], pd: null, program: 'ppl', session: { week: 2, day: 1, activeLog: null } }
  it('alle Quellen geladen → bereit', () => {
    expect(allLoaded(ready.ex, ready.logs, ready.pd, ready.program, ready.session)).toBe(true)
  })
  it('program noch undefined → nicht bereit', () => {
    expect(allLoaded(ready.ex, ready.logs, ready.pd, undefined, ready.session)).toBe(false)
  })
  it('week/day (session) noch nicht geladen → nicht bereit', () => {
    expect(allLoaded(ready.ex, ready.logs, ready.pd, ready.program, undefined)).toBe(false)
  })
  it('pauseDeload null (= keine Phase) gilt als geladen', () => {
    expect(allLoaded(null)).toBe(true)
  })
})

describe('Fund 8 + 9 — Reset', () => {
  beforeEach(async () => {
    for (const s of EXERCISES_SEED) await db.exercises.put({ ...s, trainingMax: s.trainingMax + 50 })
    await db.workoutLogs.put({ id: 1, week: 3, day: 1, completed: true, endedAt: Date.now(), exercises: [] })
    await db.appState.put({ key: 'program', value: 'ppl' })
    await db.appState.put({ key: 'cardioByLog', value: { 1: true } })
    await db.appState.put({ key: 'pauseDeloadPromptedFor', value: 123 })
    await startPauseDeload(3)
  })

  it('Pausen-Deload, Prompt-Marker und cardioByLog sind nach dem Reset weg', async () => {
    await resetProgress()
    expect(await db.appState.get('pauseDeload')).toBeUndefined()
    expect(await db.appState.get('pauseDeloadPromptedFor')).toBeUndefined()
    expect(await db.appState.get('cardioByLog')).toBeUndefined()
    // Ohne Einheiten und ohne Phase schlägt auch der Pausen-Check nicht mehr an
    expect(pauseDeloadDue(null, undefined, (await db.appState.get('pauseDeload'))?.value)).toBe(false)
  })

  it('Einstellungen bleiben, TMs sind zurück auf Seed — der Neu-Lade-Stand ist der neue', async () => {
    await resetProgress()
    expect((await db.appState.get('program')).value).toBe('ppl')
    const sq = await db.exercises.get('squat')
    expect(sq.trainingMax).toBe(EXERCISES_SEED.find(s => s.id === 'squat').trainingMax)
  })
})

describe('Fund 10 — lokales Datum', () => {
  const tz = process.env.TZ
  afterEach(() => { process.env.TZ = tz })
  it('00:30 MESZ ist lokal schon der neue Tag, obwohl UTC noch der Vortag ist', () => {
    process.env.TZ = 'Europe/Berlin'
    const d = new Date('2026-06-30T22:30:00Z')
    expect(d.toISOString().split('T')[0]).toBe('2026-06-30')
    expect(localDate(d)).toBe('2026-07-01')
  })
})

describe('Fund 11 — endedAt/Pause beim Abschluss', () => {
  it('closeTiming rechnet die laufende Pause auf totalPausedMs auf', () => {
    expect(closeTiming({ pausedAt: 1000, totalPausedMs: 500 }, 4000))
      .toEqual({ endedAt: 4000, pausedAt: null, totalPausedMs: 3500 })
  })
  it('pausiert abgeschlossen → Pausenzeit zählt nicht als Trainingszeit', async () => {
    const t0 = Date.now() - 60 * 60_000
    await db.workoutLogs.put({
      id: 7, week: 1, day: 1, completed: false, exercises: [],
      startedAt: t0, pausedAt: t0 + 30 * 60_000, totalPausedMs: 0,
    })
    await completeWorkout(7, 3)
    const log = await db.workoutLogs.get(7)
    // 30 min trainiert, dann ~30 min pausiert
    expect(Math.round(activeDurationMs(log) / 60_000)).toBe(30)
    expect(log.pausedAt).toBeNull()
  })
})

describe('Fund 12 — Letzte Dauer je Programm', () => {
  it('nimmt die Einheit desselben Programms, nicht den jüngsten Tag-1-Log', () => {
    const logs = [
      { id: 1, day: 1, program: 'ppl', completed: true, startedAt: 1000, endedAt: 1000 + 40 * 60_000 },
      { id: 2, day: 1, completed: true, startedAt: 9000, endedAt: 9000 + 70 * 60_000 }, // SBS (Alt-Log ohne program)
    ]
    expect(lastSessionDurationMs(logs, { id: 3, day: 1, program: 'ppl' })).toBe(40 * 60_000)
    expect(lastSessionDurationMs(logs, { id: 3, day: 1 })).toBe(70 * 60_000)
  })
})

describe('Fund 13 — Bodyweight-Zusatz auf 0', () => {
  it('Bodyweight nimmt 0 an, Langhantel nicht', () => {
    expect(isValidWeight({ equipment: 'bodyweight' }, 0)).toBe(true)
    expect(isValidWeight({ equipment: 'barbell' }, 0)).toBe(false)
    expect(isValidWeight({}, 0)).toBe(false)
    expect(isValidWeight({ equipment: 'bodyweight' }, -1)).toBe(false)
  })
  it('TM-Rückschluss erlaubt 0 bei Bodyweight', () => {
    expect(tmAfterWeightEdit({ equipment: 'bodyweight', intensity: 1 }, {}, 0)).toBe(0)
    expect(tmAfterWeightEdit({ intensity: 1 }, {}, 0)).toBeNull()
  })
})

describe('Fund 14 — keine Schein-Rekorde bei Bodyweight', () => {
  const byId = { dips: { id: 'dips', equipment: 'bodyweight' }, squat }
  const entry = (exerciseId, weight) => ({ exerciseId, weight, repsPerSet: 8, setsCompleted: 3, rirOnLastSet: 2 })
  const logs = [
    { id: 1, week: 1, day: 1, completed: true, exercises: [entry('dips', 1.25), entry('squat', 80)] },
    { id: 2, week: 1, day: 2, completed: true, exercises: [entry('dips', 2.5), entry('squat', 85)] },
  ]
  it('collectPRs: Squat ja, Dips nein', () => {
    expect(Object.keys(collectPRs(logs, logs[1], byId))).toEqual(['squat'])
  })
  it('countPRs zählt nur den Squat-Rekord', () => {
    expect(countPRs(logs, byId)).toBe(1)
  })
})

describe('Fund 15 — Fortschritt-Kachel = Planquelle', () => {
  it('PPL-Volumeneinheit: leichter als TM × Basis-%', () => {
    const plan = planEntry(squat, 'ppl', [], 1)
    expect(plan.setGoal).toBe(5)
    expect(plan.weight).toBe(calcWeight(100, Math.round(0.875 * 0.94 * 100) / 100, 2.5))
    expect(plan.weight).toBeLessThan(calcWeight(100, 0.875, 2.5))
  })
  it('Deload: −10 % auf den TM', () => {
    expect(planEntry(squat, 'sbs', [], PAUSE_DELOAD_FACTOR).weight).toBe(calcWeight(90, 0.875, 2.5))
  })
})

describe('Fund 16 — Export ohne initDB', () => {
  it('exportBackup läuft gegen die DB und stempelt lastBackupAt', async () => {
    const click = vi.fn()
    vi.stubGlobal('document', { createElement: () => ({ click }) })
    vi.useFakeTimers()
    try {
      await db.exercises.put(squat)
      await exportBackup()
      expect(click).toHaveBeenCalledOnce()
      expect((await db.appState.get('lastBackupAt')).value).toBeTypeOf('number')
    } finally {
      vi.useRealTimers()
      vi.unstubAllGlobals()
    }
  })
})

describe('V1 — Accessories nur mit vollen Sätzen', () => {
  const curl = { type: 'accessory', trainingMax: 20 }
  it('1/3 Sätze mit RIR +2 → keine Erhöhung', () => {
    expect(calculateNewTrainingMax(curl, { setsCompleted: 1, setGoal: 3, rirOnLastSet: 4, lastSetRIRTarget: 2 })).toBe(20)
  })
  it('3/3 → +2,5 kg wie bisher', () => {
    expect(calculateNewTrainingMax(curl, { setsCompleted: 3, setGoal: 3, rirOnLastSet: 4, lastSetRIRTarget: 2 })).toBe(22.5)
  })
})

describe('V3 — Nachtrag-Vorbelegung', () => {
  const base = { loaded: true, allExercises: [], allLogs: [], program: 'ppl', day: 2 }
  it('vor load() kein Schlüssel (keine SBS-Default-Zeilen)', () => {
    expect(prefillKey({ ...base, loaded: false })).toBeNull()
    expect(prefillKey({ ...base, allLogs: undefined })).toBeNull()
  })
  it('Log-Update ändert den Schlüssel nicht → Zeilen bleiben; Tag-Wechsel schon', () => {
    const k = prefillKey(base)
    expect(k).toBe('ppl:2')
    expect(prefillKey({ ...base, allLogs: [{ id: 1 }] })).toBe(k)
    expect(prefillKey({ ...base, day: 3 })).not.toBe(k)
  })
})
