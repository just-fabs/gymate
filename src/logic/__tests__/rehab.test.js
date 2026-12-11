import { describe, it, expect, vi, beforeEach } from 'vitest'
import { db, EXERCISES_SEED, missingSeedExercises, initDB } from '../../db/database'
import {
  getDaySlots, getSwapCandidates, planExerciseLogs, createActiveLogWithSelections,
  completeWorkout, calculateNewTrainingMax, findDeloadSuggestions, applyDeload,
  startPauseDeload,
} from '../autoregulation'
import {
  enableRehab, disableRehab, blockedIds, frozenIdsFor, rehabInEffect, rehabLogFields,
  rehabSwitchState, isTmFrozen, getRehabView } from '../rehab'
import { REHAB_PROTOCOLS } from '../../data/rehabProtocols'
import { collectSnapshot, restoreLocalBackup, resetProgress } from '../backup'
import { resetFakeDb } from './fakeDb'
import fixture from './fixtures/rehabBackup.json'

vi.mock('../../db/database', async importOriginal => (await import('./fakeDb')).mockDatabase(importOriginal))

const NEW_IDS = ['db_floor_press', 'straight_arm_pulldown', 'landmine_row', 'landmine_press']
const PROTO = REHAB_PROTOCOLS.biceps_lhb

/** Ist-Stand (Backup 22.11.26): Seed-Übungen mit den echten TMs. */
const withBackupTMs = (ex = EXERCISES_SEED) =>
  ex.map(e => ({ ...e, trainingMax: fixture.trainingMax[e.id] ?? e.trainingMax }))

async function seedDb({ withNew = true } = {}) {
  resetFakeDb(db)
  const all = withBackupTMs().filter(e => withNew || !NEW_IDS.includes(e.id))
  await db.exercises.bulkPut(all)
  await db.appState.bulkPut([
    { key: 'program', value: fixture.program },
    { key: 'frequency', value: fixture.frequency },
    { key: 'currentWeek', value: fixture.currentWeek },
    { key: 'currentDay', value: 1 },
  ])
}

const tm = async id => (await db.exercises.get(id)).trainingMax
const reha = (over = {}) => ({
  active: true, protocol: 'biceps_lhb', phase: 1, side: 'right',
  startedAt: 1, phaseStartedAt: 1,
  frozenTMs: {}, ...over,
})
const ids = list => list.map(e => e.id)

/** Eine Einheit starten und mit gegebener RIR-Überschreitung vollständig abschließen. */
async function doSession(week, day, rirBonus) {
  const log = await createActiveLogWithSelections(week, day, {}, 'gk')
  const exercises = log.exercises.map(e => ({
    ...e, setsCompleted: e.setGoal, rirOnLastSet: e.lastSetRIRTarget + rirBonus,
  }))
  await db.workoutLogs.update(log.id, { exercises })
  await completeWorkout(log.id, 2)
  return db.workoutLogs.get(log.id)
}

describe('Override-Auflösung Phase 1 (§4.1)', () => {
  const all = withBackupTMs()
  const r = reha()

  it('GK A: genau die Belegung aus 4.1 in Reihenfolge', () => {
    expect(ids(getDaySlots(all, 1, 'gk', r))).toEqual([
      'squat', 'db_floor_press', 'straight_arm_pulldown', 'rdl',
      'face_pulls', 'trizeps_pushdowns', 'cable_crunch',
    ])
  })

  it('GK B: genau die Belegung aus 4.1 in Reihenfolge', () => {
    expect(ids(getDaySlots(all, 2, 'gk', r))).toEqual([
      'deadlift', 'db_floor_press', 'landmine_row', 'bulgarian_split_squat', 'seitheben', 'wadenheben',
    ])
  })

  it('Ersatz-Slots tragen die ersetzte ID (Chip „ersetzt Schrägbank“)', () => {
    const b = getDaySlots(all, 2, 'gk', r)
    expect(b.find(e => e.id === 'db_floor_press').rehabReplaces).toBe('incline_db_press')
    expect(b.find(e => e.id === 'landmine_row').rehabReplaces).toBe('barbell_rows')
    expect(getDaySlots(all, 1, 'gk', r).find(e => e.id === 'db_floor_press').rehabReplaces).toBe('bench_press')
  })

  it('ohne Reha / inaktiv / anderes Programm: Normalplan unverändert', () => {
    const normalA = ids(getDaySlots(all, 1, 'gk'))
    expect(normalA).toEqual(['squat', 'bench_press', 'pull_ups', 'rdl', 'db_ohp', 'face_pulls', 'bizep_curls', 'cable_crunch'])
    expect(ids(getDaySlots(all, 1, 'gk', reha({ active: false })))).toEqual(normalA)
    expect(ids(getDaySlots(all, 1, 'sbs', r))).toEqual(ids(getDaySlots(all, 1, 'sbs')))
    expect(rehabInEffect('ppl', r)).toBe(false)
    expect(rehabInEffect('gk', r)).toBe(true)
  })

  it('Lastregeln: Sätze/Wdh/RIR/Faktoren und echte Gewichte aus dem Backup', () => {
    const plan = day => Object.fromEntries(
      planExerciseLogs(getDaySlots(all, day, 'gk', r), 'gk', [], 1, r).map(p => [p.exerciseId, p])
    )
    const a = plan(1)
    const b = plan(2)
    // Ersatzübungen: RPE 6 ≙ Ziel-RIR ≥ 3
    expect(a.db_floor_press).toMatchObject({ setGoal: 3, repsPerSet: 8, repsLabel: '8–10', lastSetRIRTarget: 3, rpe: 6, replaces: 'bench_press', weight: 25 })
    expect(b.db_floor_press.replaces).toBe('incline_db_press')
    expect(a.straight_arm_pulldown).toMatchObject({ setGoal: 3, lastSetRIRTarget: 3, weight: 20 })
    expect(b.landmine_row).toMatchObject({ setGoal: 3, repsPerSet: 10, lastSetRIRTarget: 3, weight: 25 })
    // E9 (2): deadlift/rdl Ziel-RIR ≥ 2, sonst unverändert (97,5 kg wie im Mockup)
    expect(b.deadlift).toMatchObject({ lastSetRIRTarget: 2, weight: 97.5, setGoal: 3, repsPerSet: 3 })
    expect(a.rdl.lastSetRIRTarget).toBe(2)
    // Pushdowns 3 × 12, RIR 2
    expect(a.trizeps_pushdowns).toMatchObject({ setGoal: 3, repsPerSet: 12, lastSetRIRTarget: 2 })
    // face_pulls: Faktor 0,7 (22,5 → 15), RIR ≥ 3, TM eingefroren
    expect(a.face_pulls.weight).toBe(15)
    expect(a.face_pulls.lastSetRIRTarget).toBe(3)
    // seitheben: 2 × 15, Faktor 0,7 (16 → 11,2 → 10 gesamt = 2 × 5)
    expect(b.seitheben).toMatchObject({ setGoal: 2, repsPerSet: 15, weight: 10 })
    // unveränderte Übungen: keine Reha-Felder
    expect(a.squat.lastSetRIRTarget).toBe(0)
    expect(b.wadenheben.replaces).toBeUndefined()
  })

  it('Pflicht-Hinweise für deadlift, rdl, squat, db_floor_press', () => {
    for (const id of ['deadlift', 'rdl', 'squat', 'db_floor_press']) {
      const f = rehabLogFields('gk', r, { id })
      expect(f.rehabNote?.title, id).toBeTruthy()
    }
    expect(rehabLogFields('gk', r, { id: 'deadlift' }).rehabNote.title).toMatch(/kein Wechselgriff/)
    expect(rehabLogFields('gk', r, { id: 'rdl' }).rehabNote.title).toMatch(/kein Wechselgriff/)
    expect(rehabLogFields('sbs', r, { id: 'deadlift' })).toEqual({})
  })
})

describe('Sperrliste Phase 1 (Plan, Tausch, Nachtragen)', () => {
  const all = withBackupTMs()
  const r = reha()
  const BLOCKED = PROTO.blocked[1]

  it('blockedIds = §6.3 blocked[1] (+ landmine_press erst ab Phase 2)', () => {
    const set = blockedIds(r)
    for (const id of BLOCKED) expect(set.has(id), id).toBe(true)
    expect(set.has('landmine_press')).toBe(true)
    expect(blockedIds(reha({ phase: 2 })).has('landmine_press')).toBe(false)
    expect(blockedIds(reha({ active: false })).size).toBe(0)
  })

  it('Plan: keine gesperrte ID an Tag A/B', () => {
    for (const day of [1, 2]) {
      const planIds = ids(getDaySlots(all, day, 'gk', r))
      for (const id of BLOCKED) expect(planIds, `${id} Tag ${day}`).not.toContain(id)
    }
  })

  it('Tausch: kein Slot bietet eine gesperrte ID als Kandidat an', () => {
    for (const day of [1, 2]) {
      for (const slot of getDaySlots(all, day, 'gk', r)) {
        const cand = ids(getSwapCandidates(slot, all, r))
        expect(cand, `Slot ${slot.id}`).toContain(slot.id)
        for (const id of BLOCKED) expect(cand, `${id} in ${slot.id}`).not.toContain(id)
      }
    }
    // Gegenprobe: ohne Reha wären sie tauschbar
    const normalBenchSlot = getDaySlots(all, 1, 'gk').find(e => e.id === 'bench_press')
    expect(ids(getSwapCandidates(normalBenchSlot, all))).toContain('incline_db_press')
  })

  it('Nachtragen: Zeilen (Slots + planExerciseLogs) enthalten keine gesperrte ID', () => {
    for (const day of [1, 2]) {
      const rows = planExerciseLogs(getDaySlots(all, day, 'gk', r), 'gk', [], 1, r)
      for (const row of rows) expect(BLOCKED).not.toContain(row.exerciseId)
    }
  })

  it('Log-Erstellung: eine gesperrte Wunsch-Auswahl landet nicht im Log', async () => {
    await seedDb()
    await db.appState.put({ key: 'rehab', value: reha() })
    const log = await createActiveLogWithSelections(18, 2, { db_floor_press: 'incline_db_press', landmine_row: 'pulldowns' }, 'gk')
    const logIds = ids(log.exercises.map(e => ({ id: e.exerciseId })))
    for (const id of BLOCKED) expect(logIds).not.toContain(id)
    expect(logIds).toEqual(['deadlift', 'db_floor_press', 'landmine_row', 'bulgarian_split_squat', 'seitheben', 'wadenheben'])
    expect(log.rehab).toEqual({ protocol: 'biceps_lhb', phase: 1 })
  })

  it('Normalbetrieb: Log ohne rehab-Marker und mit Normalplan', async () => {
    await seedDb()
    const log = await createActiveLogWithSelections(18, 1, {}, 'gk')
    expect(log.rehab).toBeUndefined()
    expect(log.exercises.map(e => e.exerciseId)).toContain('bench_press')
    expect(log.exercises.every(e => e.replaces === undefined && e.tmFrozen === undefined)).toBe(true)
  })
})

describe('Protokolldaten konsistent mit dem Seed', () => {
  const seedIds = new Set(EXERCISES_SEED.map(e => e.id))
  it('alle IDs des Protokolls existieren im Seed', () => {
    const used = new Set([
      ...Object.values(PROTO.blocked).flat(),
      ...Object.values(PROTO.gkOverrides).flat().flatMap(o => [o.replaces, o.use].filter(Boolean)),
      ...Object.values(PROTO.loadRules).flatMap(r => Object.keys(r)),
      ...Object.keys(PROTO.setupNotes),
    ])
    for (const id of used) expect(seedIds.has(id), id).toBe(true)
  })
  it('jeder Override ersetzt einen echten GK-Slot des Tages', () => {
    for (const o of PROTO.gkOverrides[1]) {
      const slot = EXERCISES_SEED.find(e => e.id === o.replaces)
      expect(slot.gkDays, o.replaces).toContain(o.day)
      expect(slot.gkOrder, o.replaces).toBe(o.order)
    }
  })
  it('Ersatz-IDs sind nicht selbst gesperrt', () => {
    for (const o of PROTO.gkOverrides[1].filter(x => x.use)) {
      expect(PROTO.blocked[1]).not.toContain(o.use)
    }
  })
})

describe('TM-Freeze (§6.1/6.7, E2)', () => {
  const FROZEN_EXPECTED = ['face_pulls', 'seitheben', 'bench_press', 'incline_db_press', 'pull_ups', 'db_ohp',
    'bizep_curls', 'dips', 'barbell_rows', 'pulldowns', 'push_press', 'hammer_curls']
  const ALLOWED_PROGRESSING = ['squat', 'deadlift', 'rdl', 'bulgarian_split_squat', 'wadenheben', 'cable_crunch', 'trizeps_pushdowns']

  beforeEach(async () => { await seedDb() })

  it('enableRehab friert ersetzte/gesperrte/lastreduzierte TMs ein, erlaubte nicht', async () => {
    const state = await enableRehab({ side: 'right', now: 1000 })
    expect(state).toMatchObject({ active: true, protocol: 'biceps_lhb', phase: 1, side: 'right', startedAt: 1000 })
    for (const id of FROZEN_EXPECTED) expect(state.frozenTMs[id], id).toBe(fixture.trainingMax[id])
    for (const id of [...ALLOWED_PROGRESSING, ...NEW_IDS]) expect(state.frozenTMs[id], id).toBeUndefined()
  })

  it('enableRehab nur im Programm gk', async () => {
    await db.appState.put({ key: 'program', value: 'ppl' })
    await expect(enableRehab()).rejects.toThrow()
    expect(await db.appState.get('rehab')).toBeUndefined()
  })

  it('mehrere Reha-Einheiten mit hoher RIR: eingefrorene TMs bleiben exakt, erlaubte steigen', async () => {
    const state = await enableRehab()
    const before = Object.fromEntries(Object.keys(state.frozenTMs).map(id => [id, state.frozenTMs[id]]))
    const allowedBefore = Object.fromEntries(ALLOWED_PROGRESSING.map(id => [id, fixture.trainingMax[id]]))

    // 4 Einheiten (A, B, A, B), RIR 3 über Ziel — würde normalerweise +3 % bringen
    for (const [i, day] of [1, 2, 1, 2].entries()) {
      await db.appState.put({ key: 'currentDay', value: day })
      await doSession(18 + Math.floor(i / 2), day, 3)
    }

    for (const id of Object.keys(before)) expect(await tm(id), `${id} eingefroren`).toBe(before[id])
    // face_pulls/seitheben wurden trainiert (mit Faktor) und trotzdem nicht verändert
    expect(await tm('face_pulls')).toBe(22.5)
    expect(await tm('seitheben')).toBe(16)
    for (const id of ALLOWED_PROGRESSING) expect(await tm(id), `${id} steigt normal`).toBeGreaterThan(allowedBefore[id])
    // Das Gewicht der Log-Einträge war reduziert, der TM-Verlauf im Log zeigt ±0
    const logs = await db.workoutLogs.toArray()
    const fp = logs.flatMap(l => l.exercises).find(e => e.exerciseId === 'face_pulls')
    expect(fp.weight).toBe(15)
    expect(fp.newTrainingMax).toBe(fp.prevTrainingMax)
  })

  it('Ersatzübungen: TM-Anstieg höchstens +1 % je Einheit (auch bei RIR +3 / +2,5-kg-Accessory)', async () => {
    await enableRehab()
    let expectedFloor = fixture.trainingMax.db_floor_press ?? 32.5
    await db.appState.put({ key: 'currentDay', value: 1 })
    await doSession(18, 1, 3)
    // Tag A: floor press 1×
    expect(await tm('db_floor_press')).toBeCloseTo(expectedFloor * 1.01, 6)
    expect(await tm('straight_arm_pulldown')).toBeCloseTo(20 * 1.01, 6) // additiv wären +2,5 kg
    await db.appState.put({ key: 'currentDay', value: 2 })
    await doSession(18, 2, 3)
    expect(await tm('db_floor_press')).toBeCloseTo(expectedFloor * 1.01 * 1.01, 6)
    expect(await tm('landmine_row')).toBeCloseTo(34 * 1.01, 6)
  })

  it('Senkung ist nicht gedeckelt (zu schwer bleibt zu schwer)', () => {
    const ex = { type: 'variation', trainingMax: 100, setGoal: 3, lastSetRIRTarget: 3 }
    const capped = calculateNewTrainingMax(ex, { setsCompleted: 3, setGoal: 3, rirOnLastSet: 6, lastSetRIRTarget: 3, tmCapPct: 0.01 })
    expect(capped).toBeCloseTo(101, 6)
    const down = calculateNewTrainingMax(ex, { setsCompleted: 1, setGoal: 3, rirOnLastSet: 3, lastSetRIRTarget: 3, tmCapPct: 0.01 })
    expect(down).toBeCloseTo(95, 6)
    expect(calculateNewTrainingMax(ex, { setsCompleted: 3, setGoal: 3, rirOnLastSet: 6, lastSetRIRTarget: 3, tmFrozen: true })).toBe(100)
  })

  it('Deload-Vorschläge greifen nicht auf eingefrorene IDs', () => {
    // beide Übungen in denselben Logs
    const merged = [1, 2, 3].map((w, i) => ({
      completed: true, week: w, day: 1,
      exercises: [
        { exerciseId: 'bench_press', newTrainingMax: 100 - i },
        { exerciseId: 'squat', newTrainingMax: 100 - i },
      ],
    }))
    const main = [{ id: 'bench_press', name: 'Bench', trainingMax: 100, rounding: 2.5 }, { id: 'squat', name: 'Squat', trainingMax: 100, rounding: 2.5 }]
    expect(findDeloadSuggestions(merged, main, {}).map(s => s.exerciseId).sort()).toEqual(['bench_press', 'squat'])
    expect(findDeloadSuggestions(merged, main, {}, ['bench_press']).map(s => s.exerciseId)).toEqual(['squat'])
  })

  it('applyDeload (−10 %) berührt eingefrorene IDs im Reha-Modus nicht, erlaubte schon', async () => {
    await enableRehab()
    // fällige Abwärts-Fenster für bench_press (eingefroren) und squat (erlaubt)
    for (let i = 0; i < 3; i++) {
      await db.workoutLogs.add({
        week: 10 + i, day: 1, completed: true, program: 'gk',
        exercises: [
          { exerciseId: 'bench_press', newTrainingMax: 100 - i },
          { exerciseId: 'squat', newTrainingMax: 100 - i },
        ],
      })
    }
    const benchBefore = await tm('bench_press')
    const squatBefore = await tm('squat')
    await applyDeload(['bench_press', 'squat'])
    expect(await tm('bench_press')).toBe(benchBefore)
    expect(await tm('squat')).toBeLessThan(squatBefore)
  })

  it('Pausen-Deload: Faktor statt TM-Änderung — eingefrorene TMs bleiben', async () => {
    const state = await enableRehab()
    await startPauseDeload(2)
    await db.appState.put({ key: 'currentDay', value: 1 })
    await doSession(18, 1, 3)
    for (const [id, t] of Object.entries(state.frozenTMs)) expect(await tm(id), id).toBe(t)
  })

  it('Ausschalten schreibt veränderte eingefrorene TMs zurück, Phasenstand bleibt', async () => {
    await enableRehab({ now: 5 })
    await db.exercises.update('bench_press', { trainingMax: 80 }) // z. B. manuelle Eingabe
    const off = await disableRehab()
    expect(off).toMatchObject({ active: false, phase: 1, startedAt: 5 })
    expect(await tm('bench_press')).toBe(fixture.trainingMax.bench_press)
    expect(rehabInEffect('gk', off)).toBe(false)
    // Normalplan ist zurück
    const slots = getDaySlots(await db.exercises.toArray(), 1, 'gk', off)
    expect(ids(slots)).toContain('bench_press')
    // Wieder einschalten setzt den Phasenstand fort
    const on = await enableRehab({ now: 99 })
    expect(on).toMatchObject({ active: true, phase: 1, startedAt: 5 })
  })

  it('Backup-Import ohne Reha-Übungen: enableRehab zieht sie aus dem Seed nach', async () => {
    await seedDb({ withNew: false })
    await enableRehab()
    for (const id of NEW_IDS) expect(await db.exercises.get(id), id).toBeTruthy()
  })
})

describe('Migration neue Übungen (initDB)', () => {
  it('bestehende Installation: genau die 4 neuen Übungen fehlen und werden ergänzt (keine Duplikate)', async () => {
    await seedDb({ withNew: false })
    const existing = await db.exercises.toArray()
    const missing = missingSeedExercises(existing)
    expect(missing.map(e => e.id).sort()).toEqual([...NEW_IDS].sort())
    await db.exercises.bulkAdd(missing) // wie initDB — bulkAdd wirft bei doppelter ID
    const all = await db.exercises.toArray()
    expect(all.length).toBe(EXERCISES_SEED.length)
    expect(new Set(all.map(e => e.id)).size).toBe(all.length)
    // zweiter Lauf: nichts mehr zu tun; bestehende TMs unverändert
    expect(missingSeedExercises(all)).toEqual([])
    for (const [id, t] of Object.entries(fixture.trainingMax)) expect(await tm(id), id).toBe(t)
  })

  it('neue Übungen sind kein fester Slot und keine Tausch-Option (Falle isSwapOption)', () => {
    for (const id of NEW_IDS) {
      const e = EXERCISES_SEED.find(x => x.id === id)
      expect(e.gkDays, id).toBeUndefined()
      expect(e.dayAssignment, id).toBeUndefined()
      expect(e.pplDays, id).toBeUndefined()
      expect(Boolean(e.isSwapOption), id).toBe(false)
    }
    // Normaler GK bleibt unberührt
    expect(getDaySlots(EXERCISES_SEED, 1, 'gk').length).toBe(8)
    expect(getDaySlots(EXERCISES_SEED, 2, 'gk').length).toBe(8)
  })

  it('Startgewichte (E9 (1)): Arbeitsgewicht ≈ Vorgabe', () => {
    const w = id => planExerciseLogs([EXERCISES_SEED.find(e => e.id === id)], 'gk', [])[0].weight
    expect(w('db_floor_press')).toBe(25)      // Gesamtgewicht, 2 × 12,5 (≈ 2 × 12 kg; 2,5-kg-Raster der Hantel)
    expect(w('landmine_row')).toBe(25)
    expect(w('straight_arm_pulldown')).toBe(20)
    expect(w('landmine_press')).toBe(15)
  })
})

describe('Backup / Import / Reset mit rehab', () => {
  beforeEach(seedDb)

  it('Snapshot enthält rehab inkl. frozenTMs; Restore stellt ihn wieder her', async () => {
    const state = await enableRehab()
    const snap = await collectSnapshot()
    const entry = snap.state.find(s => s.key === 'rehabTherapies')
    expect(entry.value).toEqual({ biceps_lhb: state })
    expect(snap.state.find(s => s.key === 'rehab')).toBeUndefined()
    // JSON-Roundtrip wie bei Export/Import
    const roundtrip = JSON.parse(JSON.stringify(snap))
    await db.appState.delete('rehabTherapies')
    await restoreLocalBackup(roundtrip)
    expect((await getRehabView())).toEqual(state)
  })

  it('Restore eines Snapshots ohne rehab entfernt einen veralteten Reha-Zustand', async () => {
    const snapNoRehab = await collectSnapshot()
    await enableRehab()
    await restoreLocalBackup(snapNoRehab)
    expect(await db.appState.get('rehabTherapies')).toBeUndefined()
  })

  it('Reset löscht den Reha-Zustand', async () => {
    await enableRehab()
    await resetProgress()
    expect(await db.appState.get('rehabTherapies')).toBeUndefined()
  })
})

// ─── Fix-Runde E10 ──────────────────────────────────────────────────────────
describe('E10 M1/B1: ersetzte IDs sind gesperrt', () => {
  const all = withBackupTMs()
  const r = reha()
  const replaced = day => PROTO.gkOverrides[1].filter(o => o.use !== o.replaces).map(o => o.replaces)

  it('blockedIds enthält alle in Phase 1 ersetzten IDs (auch use:null)', () => {
    const set = blockedIds(r)
    for (const o of PROTO.gkOverrides[1]) expect(set.has(o.replaces), o.replaces).toBe(true)
    expect(set.has('barbell_rows')).toBe(true)
  })

  it('Tauschkandidaten ∩ (blocked ∪ ersetzt) = ∅ für jeden Slot Phase 1 A/B', () => {
    const forbidden = new Set([...blockedIds(r), ...replaced()])
    for (const day of [1, 2]) {
      for (const slot of getDaySlots(all, day, 'gk', r)) {
        const cand = ids(getSwapCandidates(slot, all, r))
        expect(cand.filter(id => id !== slot.id && forbidden.has(id)), `Slot ${slot.id} Tag ${day}`).toEqual([])
      }
    }
  })

  it('landmine_row-Slot bietet barbell_rows nicht an, cs_rows bleibt erlaubt', () => {
    const slot = getDaySlots(all, 2, 'gk', r).find(e => e.id === 'landmine_row')
    const cand = ids(getSwapCandidates(slot, all, r))
    expect(cand).not.toContain('barbell_rows')
    expect(cand).toContain('cs_rows')
  })

  it('barbell_rows landet auch bei Wunsch-Auswahl nicht im Log', async () => {
    await seedDb()
    await db.appState.put({ key: 'rehab', value: reha() })
    const log = await createActiveLogWithSelections(18, 2, { landmine_row: 'barbell_rows' }, 'gk')
    expect(log.exercises.map(e => e.exerciseId)).not.toContain('barbell_rows')
  })
})

describe('E10 M2: Lastregeln hängen am Slot', () => {
  beforeEach(async () => { await seedDb() })

  it('Tausch face_pulls → reverse_flys: Faktor 0,7, RIR ≥ 3, Freeze-Flag im Log', async () => {
    await db.appState.put({ key: 'rehab', value: reha() })
    await db.exercises.update('reverse_flys', { trainingMax: 40 }) // Fixture-TM 2 kg → sonst 0 im Hantelraster
    const log = await createActiveLogWithSelections(18, 1, { face_pulls: 'reverse_flys' }, 'gk')
    const e = log.exercises.find(x => x.exerciseId === 'reverse_flys')
    const fp = planExerciseLogs([EXERCISES_SEED.find(x => x.id === 'face_pulls')], 'gk', [], 1, reha())[0]
    expect(e).toBeTruthy()
    expect(e.rehabFactor).toBe(0.7)
    expect(e.lastSetRIRTarget).toBeGreaterThanOrEqual(3)
    expect(e.tmFrozen).toBe(true)
    const rf = await db.exercises.get('reverse_flys')
    const full = planExerciseLogs([rf], 'gk', [], 1, null)[0]
    expect(full.weight).toBe(40)
    expect(e.weight).toBe(30) // 0,7 × 40 = 28 → 5-kg-Hantelraster
    expect(fp.rehabFactor).toBe(0.7)
  })

  it('Tausch seitheben → cable_lateral_raise: Faktor 0,7, 2×15', async () => {
    await db.appState.put({ key: 'rehab', value: reha() })
    const log = await createActiveLogWithSelections(18, 2, { seitheben: 'cable_lateral_raise' }, 'gk')
    const e = log.exercises.find(x => x.exerciseId === 'cable_lateral_raise')
    expect(e).toBeTruthy()
    expect(e.rehabFactor).toBe(0.7)
    expect(e.setGoal).toBe(2)
    expect(e.repsPerSet).toBe(15)
    expect(e.tmFrozen).toBe(true)
  })

  it('TM des Kandidaten bleibt nach der Einheit unverändert (auch bei RIR +3)', async () => {
    await enableRehab()
    const before = { rf: await tm('reverse_flys'), cl: await tm('cable_lateral_raise') }
    for (const [day, sel] of [[1, { face_pulls: 'reverse_flys' }], [2, { seitheben: 'cable_lateral_raise' }]]) {
      await db.appState.put({ key: 'currentDay', value: day })
      const log = await createActiveLogWithSelections(18, day, sel, 'gk')
      const exercises = log.exercises.map(e => ({ ...e, setsCompleted: e.setGoal, rirOnLastSet: e.lastSetRIRTarget + 3 }))
      await db.workoutLogs.update(log.id, { exercises })
      await completeWorkout(log.id, 2)
    }
    expect(await tm('reverse_flys')).toBe(before.rf)
    expect(await tm('cable_lateral_raise')).toBe(before.cl)
  })

  it('ohne Reha: Tausch erbt nichts (Normalplan unverändert)', () => {
    const ex = EXERCISES_SEED.find(x => x.id === 'reverse_flys')
    const e = planExerciseLogs([{ ...ex, rehabSlot: 'face_pulls' }], 'gk', [], 1, null)[0]
    expect(e.rehabFactor).toBeUndefined()
    expect(e.tmFrozen).toBeUndefined()
  })
})

describe('E10 S2: Freeze/Deckel nur aus den Log-Feldern', () => {
  beforeEach(async () => { await seedDb() })
  const finish = async (log, bonus = 3) => {
    const exercises = log.exercises.map(e => ({ ...e, setsCompleted: e.setGoal, rirOnLastSet: e.lastSetRIRTarget + bonus }))
    await db.workoutLogs.update(log.id, { exercises })
    await completeWorkout(log.id, 2)
  }

  it('Log mit Reha-Feldern, Reha inzwischen aus → Freeze + Deckel gelten trotzdem', async () => {
    await enableRehab()
    const log = await createActiveLogWithSelections(18, 1, {}, 'gk')
    await disableRehab()
    const benchTM = await tm('bench_press'); const floorTM = await tm('db_floor_press')
    await finish(log)
    expect(await tm('bench_press')).toBe(benchTM) // nicht im Log, unverändert
    expect(await tm('db_floor_press')).toBeCloseTo(floorTM * 1.01, 6) // Deckel aus Log
    expect((await db.workoutLogs.get(log.id)).exercises.find(e => e.exerciseId === 'face_pulls').newTrainingMax)
      .toBe(22.5)
  })

  it('Log ohne Reha-Feld, Reha inzwischen an → kein Freeze', async () => {
    const log = await createActiveLogWithSelections(18, 1, {}, 'gk')
    expect(log.exercises.some(e => e.tmFrozen)).toBe(false)
    await db.appState.put({ key: 'rehab', value: reha({ frozenTMs: { squat: 124.9 } }) })
    const before = await tm('squat')
    await finish(log)
    expect(await tm('squat')).toBeGreaterThan(before)
  })
})

describe('E10 S3/S4/S5', () => {
  beforeEach(async () => { await seedDb() })

  it('S3: enableRehab bei aktiver Reha ist ein No-Op (frozenTMs unverändert)', async () => {
    const first = await enableRehab({ now: 1 })
    await db.exercises.update('bench_press', { trainingMax: 80 }) // z. B. manuelle Änderung
    const second = await enableRehab({ now: 2, side: 'left' })
    expect(second).toEqual(first)
    expect((await getRehabView()).frozenTMs.bench_press).toBe(fixture.trainingMax.bench_press)
  })

  it('S4: Ausschalten auch bei program ≠ gk möglich, Schalter zeigt „an“ ohne Programm-Sperre', async () => {
    await enableRehab()
    await db.appState.put({ key: 'program', value: 'sbs' })
    const rehab = (await getRehabView())
    expect(rehabSwitchState({ ready: true, program: 'sbs', rehab, hasActiveLog: false })).toEqual({ on: true, lock: null })
    // ohne Reha bleibt das Einschalten außerhalb von gk gesperrt
    expect(rehabSwitchState({ ready: true, program: 'sbs', rehab: null, hasActiveLog: false }).lock).toBe('program')
    expect(rehabSwitchState({ ready: true, program: 'gk', rehab, hasActiveLog: true }).lock).toBe('session')
    const off = await disableRehab()
    expect(off.active).toBe(false)
    expect(await tm('bench_press')).toBe(fixture.trainingMax.bench_press)
  })

  it('S5: initDB() zweimal hintereinander (zwei App-Starts) — keine Duplikate, neue Übungen genau einmal, TMs unverändert', async () => {
    await seedDb({ withNew: false })
    await db.appState.put({ key: 'rehab', value: reha({ frozenTMs: { bench_press: 106 } }) })
    // initDB arbeitet auf der echten Dexie-Instanz des Moduls (nicht auf dem Mock) — pro Start
    // ein frisches Modul (eigener _initPromise), dessen Tabellen auf die Fake-Tabellen zeigen.
    const runInitDB = async () => {
      vi.resetModules()
      const real = await vi.importActual('../../db/database')
      for (const t of ['exercises', 'workoutLogs', 'appState']) {
        Object.defineProperty(real.db, t, { value: db[t], configurable: true })
      }
      await real.initDB()
    }
    await runInitDB()
    const afterFirst = await db.exercises.toArray()
    for (const id of NEW_IDS) expect(afterFirst.filter(e => e.id === id), id).toHaveLength(1)
    await runInitDB()
    const afterSecond = await db.exercises.toArray()
    expect(afterSecond.length).toBe(afterFirst.length)
    expect(afterSecond.length).toBe(EXERCISES_SEED.length)
    expect(new Set(afterSecond.map(e => e.id)).size).toBe(afterSecond.length)
    for (const id of NEW_IDS) expect(afterSecond.filter(e => e.id === id), id).toHaveLength(1)
    for (const [id, t] of Object.entries(fixture.trainingMax)) expect(await tm(id), id).toBe(t)
    expect((await getRehabView()).frozenTMs).toEqual({ bench_press: 106 })
  })
})

describe('E10 K6/B2/K1: gewolltes Verhalten festgenagelt', () => {
  const all = withBackupTMs()

  it('K6: die 4 neuen Übungen sind im Normalplan nie Tauschoption (GK, SBS, PPL)', () => {
    for (const program of ['gk', 'sbs', 'ppl']) {
      for (const day of [1, 2, 3, 4, 5, 6]) {
        for (const slot of getDaySlots(all, day, program)) {
          const cand = ids(getSwapCandidates(slot, all, null, program))
          for (const id of NEW_IDS) expect(cand, `${id} in ${slot.id} (${program})`).not.toContain(id)
        }
      }
    }
    // Reha an, aber Programm ≠ gk → weiter Normalplan
    const benchSlot = getDaySlots(all, 1, 'gk').find(e => e.id === 'bench_press')
    expect(ids(getSwapCandidates(benchSlot, all, reha(), 'sbs'))).not.toContain('db_floor_press')
  })

  it('K6 Gegenprobe: im Reha-Plan bleibt der Ersatz-Slot (db_floor_press) wählbar', () => {
    const slot = getDaySlots(all, 1, 'gk', reha()).find(e => e.id === 'db_floor_press')
    expect(ids(getSwapCandidates(slot, all, reha(), 'gk'))).toContain('db_floor_press')
  })

  it('B2/K7: trizeps_pushdowns bleibt normal progressierend (kein Deckel, nicht eingefroren)', async () => {
    await seedDb()
    await enableRehab()
    expect(isTmFrozen((await getRehabView()), 'trizeps_pushdowns')).toBe(false)
    await db.appState.put({ key: 'currentDay', value: 1 })
    const log = await createActiveLogWithSelections(18, 1, {}, 'gk')
    const e = log.exercises.find(x => x.exerciseId === 'trizeps_pushdowns')
    expect(e.tmCapPct).toBeUndefined()
    expect(e.tmFrozen).toBeUndefined()
    const before = await tm('trizeps_pushdowns')
    const exercises = log.exercises.map(x => ({ ...x, setsCompleted: x.setGoal, rirOnLastSet: x.lastSetRIRTarget + 3 }))
    await db.workoutLogs.update(log.id, { exercises })
    await completeWorkout(log.id, 2)
    expect(await tm('trizeps_pushdowns')).toBeGreaterThan(before * 1.01)
  })

  it('K1: Pausen-Deload (0,9) überlagert den Reha-Faktor (0,7) → 0,63', () => {
    const fp = EXERCISES_SEED.find(x => x.id === 'face_pulls')
    const withBoth = planExerciseLogs([{ ...fp, trainingMax: 100, rounding: 0.5 }], 'gk', [], 0.9, reha())[0]
    const plain = planExerciseLogs([{ ...fp, trainingMax: 100, rounding: 0.5 }], 'gk', [], 1, null)[0]
    expect(withBoth.weight).toBeCloseTo(plain.weight * 0.63, 0)
    expect(withBoth.weight).toBeCloseTo(100 * plain.intensity * 0.63, 0)
  })
})
