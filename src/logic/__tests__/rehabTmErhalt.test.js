// RT2-M1: Ein TM, der während der Reha frei steigen durfte, geht durch Beenden, „Reha aus“, „Statt …“, zweite Therapie,
// Phasenwechsel, „Last −10 %“ oder Rückgängig NIE verloren. Zurückgestellt wird nur, was die Reha festhielt.
// Echte Dexie-Transaktionen (fake-indexeddb).
import 'fake-indexeddb/auto'
import { describe, it, expect, beforeEach } from 'vitest'
import { db, EXERCISES_SEED } from '../../db/database'
import {
  startTherapy, endTherapy, pauseAllTherapies, changePhase, undoPhaseChange, setCriterion, applyLoadReduction,
  clearLoadReduction, updateTherapy, atomic, getTherapy, getActiveTherapies, isTmFrozen, readTherapies,
} from '../rehab'
import { viewOf } from '../rehabState'

const tm = async id => (await db.exercises.get(id)).trainingMax
const setTM = (id, v) => db.exercises.update(id, { trainingMax: v })
const view = async () => viewOf(await readTherapies())

async function seed() {
  await Promise.all([db.exercises.clear(), db.workoutLogs.clear(), db.appState.clear(), db.rehabLogs.clear()])
  await db.exercises.bulkPut(EXERCISES_SEED.map(e => ({ ...e })))
  await db.appState.bulkPut([
    { key: 'program', value: 'gk' }, { key: 'frequency', value: 2 }, { key: 'currentWeek', value: 3 }, { key: 'currentDay', value: 1 },
  ])
  await setTM('bench_press', 50) // Rücken P1–P3: frei; 4.1: festgehalten (50 %)
  await setTM('deadlift', 100) // Rücken P1–P3: gesperrt (festgehalten)
}
beforeEach(async () => { await db.open(); await seed() })

/** Rücken in Phase 3 starten; Bench trainiert frei 50 → 51,5, Kreuzheben bleibt festgehalten. */
async function backPhase3WithProgress() {
  await startTherapy({ protocol: 'lower_back', phase: 3 })
  expect(isTmFrozen(await view(), 'bench_press')).toBe(false)
  expect(isTmFrozen(await view(), 'deadlift')).toBe(true)
  await setTM('bench_press', 51.5) // wie completeWorkout: freie Übung steigert
}
const toPhase4 = async () => {
  await setCriterion('lb3', true, null, 'lower_back')
  await changePhase(4, { protocol: 'lower_back' })
  expect(isTmFrozen(await view(), 'bench_press')).toBe(true) // jetzt festgehalten (50 %)
}

describe('RT2-M1: freier Fortschritt bleibt erhalten (Unterer Rücken)', () => {
  it('Beenden nach Phase 4: Bench bleibt 51,5 (A); festgehaltener Kreuzheben kommt zurück auf 100', async () => {
    await backPhase3WithProgress()
    await toPhase4()
    await setTM('deadlift', 105) // jemand ändert den festgehaltenen TM von Hand → wird zurückgestellt
    await endTherapy('lower_back')
    expect(await tm('bench_press')).toBe(51.5)
    expect(await tm('deadlift')).toBe(100)
  })

  it('„Reha aus“ nach Phase 4: Bench bleibt 51,5 (B)', async () => {
    await backPhase3WithProgress()
    await toPhase4()
    await setTM('deadlift', 105)
    await pauseAllTherapies()
    expect(await tm('bench_press')).toBe(51.5)
    expect(await tm('deadlift')).toBe(100)
  })

  it('Fortschritt in Phase 1 (frei seit RT-S1) und dann bis Phase 4: bleibt (B)', async () => {
    await startTherapy({ protocol: 'lower_back', phase: 1 })
    await setTM('bench_press', 51.5)
    await setCriterion('lb1', true, null, 'lower_back'); await changePhase(2, { protocol: 'lower_back' })
    await setCriterion('lb2', true, null, 'lower_back'); await changePhase(3, { protocol: 'lower_back' })
    await toPhase4()
    await pauseAllTherapies()
    expect(await tm('bench_press')).toBe(51.5)
  })

  it('„Statt …“: Rücken (Bench frei gestiegen, dann Phase 4) wird durch Infraspinatus ersetzt: Bench bleibt 51,5', async () => {
    await backPhase3WithProgress()
    await toPhase4()
    await startTherapy({ protocol: 'infraspinatus', side: 'right', replace: 'lower_back' })
    expect(await tm('bench_press')).toBe(51.5)
    await endTherapy('infraspinatus')
    expect(await tm('bench_press')).toBe(51.5)
  })

  it('zweite Therapie dazu (C): der Snapshot übernimmt den gestiegenen Bench-TM, nicht den alten der ersten Therapie', async () => {
    await backPhase3WithProgress()
    await startTherapy({ protocol: 'infraspinatus', side: 'right', phase: 3 }) // Bench 70 % festgehalten
    const infra = await getTherapy('infraspinatus')
    expect(infra.frozenTMs.bench_press).toBe(51.5)
    await endTherapy('infraspinatus')
    expect(await tm('bench_press')).toBe(51.5)
    await toPhase4()
    await pauseAllTherapies()
    expect(await tm('bench_press')).toBe(51.5)
  })

  it('zweite Therapie dazu, die erste hält die Übung wirklich fest: deren Wert gilt weiter (Gegenversuch)', async () => {
    await startTherapy({ protocol: 'lower_back', phase: 3 })
    await setTM('deadlift', 100)
    await startTherapy({ protocol: 'infraspinatus', side: 'right', phase: 3 })
    expect((await getTherapy('infraspinatus')).frozenTMs.deadlift ?? 100).toBe(100)
    await setTM('deadlift', 90) // festgehaltener TM wird verändert
    await endTherapy('lower_back') // Infraspinatus hält deadlift nicht → Rücken stellt zurück
    expect(await tm('deadlift')).toBe(100)
  })

  it('Phase zurück und wieder vor: Rückgängig lässt den freien TM stehen, später weiter gestiegen bleibt er', async () => {
    await backPhase3WithProgress()
    await toPhase4()
    await undoPhaseChange('lower_back') // zurück in Phase 3: Bench wieder frei
    expect(isTmFrozen(await view(), 'bench_press')).toBe(false)
    await setTM('bench_press', 53)
    await toPhase4()
    await endTherapy('lower_back')
    expect(await tm('bench_press')).toBe(53)
  })

  it('„Last −10 %“ auf eine freie Übung und Rückgängig (Toast): Bench bleibt 51,5', async () => {
    await backPhase3WithProgress()
    await applyLoadReduction('bench_press', Date.now(), 'lower_back')
    expect(isTmFrozen(await view(), 'bench_press')).toBe(true)
    expect((await getTherapy('lower_back')).frozenTMs.bench_press).toBe(51.5)
    // „Rückgängig“ im Toast entfernt die Reduktion wieder (rehabCheck.undoSuggestion → updateTherapy)
    await atomic(() => updateTherapy(r => { const { bench_press: _g, ...rest } = r.loadReductions; return { ...r, loadReductions: rest } }, 'lower_back'))
    expect(isTmFrozen(await view(), 'bench_press')).toBe(false)
    await setTM('bench_press', 52)
    await clearLoadReduction('bench_press', 'lower_back')
    await applyLoadReduction('bench_press', Date.now(), 'lower_back') // wieder festgehalten, mit dem neuen Stand
    await endTherapy('lower_back')
    expect(await tm('bench_press')).toBe(52)
  })

  it('Gegenversuch: eine nie freie Übung wird weiter auf den Stand vom Aktivieren zurückgestellt', async () => {
    await startTherapy({ protocol: 'lower_back', phase: 3 })
    await setTM('deadlift', 120)
    await changePhaseTo4OrEnd()
    expect(await tm('deadlift')).toBe(100)
  })
  async function changePhaseTo4OrEnd() { await toPhase4(); await pauseAllTherapies() }
})

describe('RT2-M1: Bizepssehne allein', () => {
  it('Phase 2: Pulldowns frei gestiegen, dann „Last −10 %“ → Beenden lässt den TM stehen; Dips (festgehalten) kommen zurück', async () => {
    await setTM('pulldowns', 60); await setTM('dips', 10)
    await startTherapy({ protocol: 'biceps_lhb', side: 'right', phase: 2 })
    expect(isTmFrozen(await view(), 'pulldowns')).toBe(false)
    expect(isTmFrozen(await view(), 'dips')).toBe(true)
    await setTM('pulldowns', 62.5)
    await setTM('dips', 12)
    await applyLoadReduction('pulldowns', Date.now(), 'biceps_lhb')
    await endTherapy('biceps_lhb')
    expect(await tm('pulldowns')).toBe(62.5)
    expect(await tm('dips')).toBe(10)
  })

  it('Phase 2 → Rückstufung auf Phase 1 (alles festgehalten) → „Reha aus“: freier Fortschritt bleibt', async () => {
    await setTM('pulldowns', 60)
    await startTherapy({ protocol: 'biceps_lhb', side: 'right', phase: 2 })
    await setTM('pulldowns', 62.5)
    await changePhase(1, { protocol: 'biceps_lhb' })
    expect(isTmFrozen(await view(), 'pulldowns')).toBe(true)
    await pauseAllTherapies()
    expect(await tm('pulldowns')).toBe(62.5)
  })

  it('Phase 1 hält weiter alles fest wie auf main: TM-Änderung von Hand wird beim Beenden zurückgestellt', async () => {
    await setTM('pulldowns', 60)
    await startTherapy({ protocol: 'biceps_lhb', side: 'right', phase: 1 })
    await setTM('pulldowns', 70)
    await endTherapy('biceps_lhb')
    expect(await tm('pulldowns')).toBe(60)
  })
})
