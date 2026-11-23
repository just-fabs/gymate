// Reha-Logs dürfen nie in TM, e1RM, Tonnage, Satzverteilung oder Fortschritt einfließen.
import 'fake-indexeddb/auto'
import { describe, it, expect, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { db, EXERCISES_SEED } from '../../db/database'
import { createActiveLogWithSelections, completeWorkout } from '../autoregulation'
import { weeklyTonnage, setsByMuscleGroup } from '../stats'
import { collectPRs, strengthGainPct, latestE1RM } from '../e1rm'

const REHAB_LOGS = [
  { block: 'daily', date: '2026-11-22', status: 'done', painDuring: 2, durationSec: 500,
    items: [{ id: 'rehab_iso_biceps', status: 'done', plannedSets: 5, doneSets: 5, holdSec: 40, weight: 999, setsCompleted: 5 }] },
]

async function setup(withRehabLogs) {
  await Promise.all([db.exercises.clear(), db.workoutLogs.clear(), db.appState.clear(), db.rehabLogs.clear()])
  await db.exercises.bulkPut(EXERCISES_SEED.map(e => ({ ...e })))
  await db.appState.bulkPut([
    { key: 'program', value: 'gk' }, { key: 'frequency', value: 2 },
    { key: 'currentWeek', value: 18 }, { key: 'currentDay', value: 1 },
  ])
  if (withRehabLogs) await db.rehabLogs.bulkAdd(REHAB_LOGS)
  const log = await createActiveLogWithSelections(18, 1, {}, 'gk')
  const exercises = log.exercises.map(e => ({ ...e, setsCompleted: e.setGoal, rirOnLastSet: e.lastSetRIRTarget + 1 }))
  await db.workoutLogs.update(log.id, { exercises, startedAt: Date.now() - 3_600_000, lastSetAt: Date.now() })
  await completeWorkout(log.id, 2)
  return {
    tms: Object.fromEntries((await db.exercises.toArray()).map(e => [e.id, e.trainingMax])),
    logs: await db.workoutLogs.toArray(),
    allExercises: await db.exercises.toArray(),
  }
}

describe('Reha-Logs sind von der Statistik getrennt', () => {
  beforeEach(async () => { await db.open() })

  it('TM, e1RM, Tonnage, Satzverteilung, Fortschritt: mit und ohne Reha-Logs identisch', async () => {
    const without = await setup(false)
    const withReha = await setup(true)
    expect(withReha.tms).toEqual(without.tms)
    expect(withReha.logs).toHaveLength(1) // Reha-Lauf ist KEINE workoutLog-Einheit
    const exById = o => Object.fromEntries(o.allExercises.map(e => [e.id, e]))
    const stat = o => ({
      tonnage: weeklyTonnage(o.logs),
      sets: setsByMuscleGroup(o.logs, exById(o)),
      gain: strengthGainPct(o.logs, exById(o)),
      e1: latestE1RM(o.logs, 'squat'),
      prs: collectPRs(o.logs, o.logs[0], exById(o)),
    })
    expect(stat(withReha)).toEqual(stat(without))
  })

  it('Statistik-/Fortschritts-Module kennen rehabLogs gar nicht (Quelltext-Wache)', () => {
    for (const f of [
      'src/logic/stats.js', 'src/logic/e1rm.js', 'src/logic/autoregulation.js', 'src/logic/calories.js',
      'src/screens/Fortschritt.jsx', 'src/components/ExerciseHistory.jsx', 'src/components/HistoryView.jsx',
    ]) {
      expect(readFileSync(new URL(`../../../${f}`, import.meta.url), 'utf8'), f).not.toMatch(/rehabLogs/)
    }
  })
})
