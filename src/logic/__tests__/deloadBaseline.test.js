import { describe, it, expect, vi, beforeEach } from 'vitest'
import { db } from '../../db/database'
import { checkDeloadSuggestions, applyDeload, dismissDeload, findDeloadSuggestions } from '../autoregulation'
import { resetFakeDb } from './fakeDb'

vi.mock('../../db/database', async importOriginal => (await import('./fakeDb')).mockDatabase(importOriginal))

const squat = { id: 'squat', name: 'Squat', type: 'main', trainingMax: 100, rounding: 2.5 }
let nextId = 1
const addLog = (week, day, newTrainingMax) => db.workoutLogs.put({
  id: nextId++, week, day, completed: true,
  exercises: [{ exerciseId: 'squat', newTrainingMax }],
})
const tm = async () => (await db.exercises.get('squat')).trainingMax

beforeEach(async () => {
  resetFakeDb(db)
  nextId = 1
  await db.exercises.put(squat)
  await addLog(1, 1, 100)
  await addLog(1, 2, 98)
  await addLog(1, 3, 96.04)
})

describe('Deload-Vorschlag nach Deload/Ignorieren (Fund 2)', () => {
  it('3 Abwärts-Logs → Vorschlag', async () => {
    expect((await checkDeloadSuggestions()).map(s => s.exerciseId)).toEqual(['squat'])
  })

  it('nach applyDeload mit unveränderter Historie kein Vorschlag mehr', async () => {
    await applyDeload(['squat'])
    expect(await tm()).toBe(90)
    expect(await checkDeloadSuggestions()).toEqual([])
  })

  it('auch nach einer weiteren Einheit (+3 %, aber < altem TM) kein Vorschlag', async () => {
    await applyDeload(['squat'])
    await addLog(2, 1, 92.7)
    expect(await checkDeloadSuggestions()).toEqual([])
  })

  it('doppeltes Anwenden = genau ein −10 %-Schritt, nicht 0,81', async () => {
    await applyDeload(['squat'])
    await applyDeload(['squat'])
    expect(await tm()).toBe(90)
  })

  it('erst 3 NEUE Abwärts-Logs lösen erneut aus', async () => {
    await applyDeload(['squat'])
    await addLog(2, 1, 90)
    await addLog(2, 2, 88.2)
    expect(await checkDeloadSuggestions()).toEqual([])
    await addLog(2, 3, 86.4)
    expect((await checkDeloadSuggestions()).map(s => s.exerciseId)).toEqual(['squat'])
  })

  it('Ignorieren unterdrückt genauso — und senkt den TM nicht', async () => {
    await dismissDeload(['squat'])
    expect(await tm()).toBe(100)
    expect(await checkDeloadSuggestions()).toEqual([])
    await applyDeload(['squat']) // altes Fenster ist stillgelegt → keine Senkung
    expect(await tm()).toBe(100)
  })

  it('Baseline ist reihenfolge-unabhängig (week*10+day), nicht Einfüge-Reihenfolge', () => {
    const logs = [
      { week: 2, day: 1, completed: true, exercises: [{ exerciseId: 'squat', newTrainingMax: 90 }] },
      { week: 1, day: 3, completed: true, exercises: [{ exerciseId: 'squat', newTrainingMax: 96 }] }, // Nachtrag
    ]
    expect(findDeloadSuggestions(logs, [squat], { squat: 13 })).toEqual([])
  })
})
