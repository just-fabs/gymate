import Dexie from 'dexie'
import { DEFAULT_PLATE_COUNTS } from '../logic/plateCalculator'
import { REHAB_KEY, THERAPIES_KEY, migrateLegacyRehab } from '../logic/rehabState'

export const db = new Dexie('SBSLinearProgression')

// Drei verschiedene Werte — sonst zeigt die Preset-Zeile im Training doppelte Buttons
// (siehe pausePresets in logic/pause.js) und passt nicht zu den Empfehlungen in den Einstellungen.
export const DEFAULT_PAUSE_DURATIONS = { main: 180, variation: 120, accessory: 60 }

db.version(1).stores({
  exercises: 'id, type, mainLift',
  workoutLogs: '++id, week, day, date, completed',
  appState: 'key'
})

// v2: Compound-Index für findActiveLog (vorher lief jede Abfrage in den Fallback)
db.version(2).stores({
  exercises: 'id, type, mainLift',
  workoutLogs: '++id, week, day, date, completed, [week+day]',
  appState: 'key'
})

// v3 (Reha täglich, Schritt B): Tabelle `rehabLogs` (ein Eintrag je Block und Tag, `date` =
// Reha-Tag mit Wechsel um 04:00). Reha-Logs liegen bewusst NICHT in `workoutLogs`, damit sie nie in
// TM, e1RM, Tonnage oder Fortschritts-Charts einfließen. Fortsetzungs-Stand (`rehabSession`) und
// Präferenzen (`rehabPrefs`) liegen als appState-Keys (kein weiterer Bump nötig). Additiv: bestehende
// Tabellen und Daten bleiben unverändert, es ist keine Datenmigration nötig.
db.version(3).stores({
  exercises: 'id, type, mainLift',
  workoutLogs: '++id, week, day, date, completed, [week+day]',
  appState: 'key',
  rehabLogs: '++id, date, block'
})

// ─── Seed Data ────────────────────────────────────────────────────────────────
// Aktueller Stand: Woche 6, Februar 2026

// pplDays/pplOrder sind additiv zu dayAssignment/order: dieselbe Übungs-ID wird im
// PPL-Programm (1=Push, 2=Pull, 3=Legs) an anderer Stelle einsortiert, teilt sich aber
// TM und Rekorde mit dem SBS-Plan. Fehlt pplDays, ist die Übung kein fester PPL-Slot
// (bleibt über swapGroup/muscleGroup eintauschbar).
// gkDays/gkOrder folgen demselben Muster für das Ganzkörper-Programm (1=A, 2=B):
// jede Übung, die dort einen festen Slot hat, bleibt dieselbe ID — kein Duplikat,
// sonst bricht die TM-/Rekord-Übertragung zwischen den Programmen.
export const EXERCISES_SEED = [
  // === HAUPTHEBUNGEN ===
  {
    id: 'squat',
    name: 'Squat',
    type: 'main',
    muscleGroup: 'legs',
    mainLift: null,
    swapGroup: 'squat',
    trainingMax: 50,
    intensity: 0.875,
    repsPerSet: 3,
    setGoal: 3,
    lastSetRIRTarget: 0,
    dayAssignment: [1],
    order: 1,
    pplDays: [3],
    pplOrder: 1,
    rounding: 2.5,
    gkDays: [1],
    gkOrder: 1
  },
  {
    id: 'bench_press',
    name: 'Bench Press',
    type: 'main',
    muscleGroup: 'chest',
    mainLift: null,
    swapGroup: 'bench',
    trainingMax: 50,
    intensity: 0.875,
    repsPerSet: 3,
    setGoal: 3,
    lastSetRIRTarget: 0,
    dayAssignment: [2],
    order: 1,
    pplDays: [1],
    pplOrder: 1,
    rounding: 2.5,
    gkDays: [1],
    gkOrder: 2
  },
  {
    id: 'deadlift',
    name: 'Deadlift',
    type: 'main',
    muscleGroup: 'posterior_chain',
    mainLift: null,
    swapGroup: 'deadlift',
    trainingMax: 60,
    intensity: 0.875,
    repsPerSet: 3,
    setGoal: 3,
    lastSetRIRTarget: 0,
    dayAssignment: [3],
    order: 1,
    pplDays: [2],
    pplOrder: 1,
    barWeight: 5,
    rounding: 2.5,
    gkDays: [2],
    gkOrder: 1
  },
  {
    id: 'push_press',
    name: 'Push Press',
    type: 'main',
    muscleGroup: 'shoulders',
    mainLift: null,
    swapGroup: 'press',
    trainingMax: 25,
    intensity: 0.875,
    repsPerSet: 3,
    setGoal: 3,
    lastSetRIRTarget: 0,
    dayAssignment: [1],
    order: 2,
    pplDays: [1],
    pplOrder: 2,
    rounding: 2.5
  },

  // === VARIATIONEN ===
  {
    id: 'front_squat',
    name: 'Front Squat',
    type: 'variation',
    muscleGroup: 'legs',
    mainLift: 'squat',
    swapGroup: 'squat',
    trainingMax: 30,
    intensity: 0.825,
    repsPerSet: 5,
    setGoal: 3,
    lastSetRIRTarget: 0,
    dayAssignment: [2],
    order: 2,
    rounding: 2.5
  },
  {
    id: 'squat_variation',
    name: 'Squat (Variation)',
    type: 'variation',
    muscleGroup: 'legs',
    mainLift: 'squat',
    swapGroup: 'squat',
    trainingMax: 40,
    intensity: 0.75,
    repsPerSet: 8,
    setGoal: 3,
    lastSetRIRTarget: 0,
    dayAssignment: [3],
    order: 2,
    rounding: 2.5
  },
  {
    id: 'close_grip_bench',
    name: 'Close Grip Bench',
    type: 'variation',
    muscleGroup: 'chest',
    mainLift: 'bench_press',
    swapGroup: 'bench',
    trainingMax: 30,
    intensity: 0.825,
    repsPerSet: 5,
    setGoal: 3,
    lastSetRIRTarget: 0,
    dayAssignment: [3],
    order: 3,
    rounding: 2.5
  },
  {
    id: 'db_bench',
    name: 'DB Bench',
    type: 'variation',
    muscleGroup: 'chest',
    mainLift: 'bench_press',
    swapGroup: 'bench',
    equipment: 'dumbbell',
    trainingMax: 20,
    intensity: 0.75,
    repsPerSet: 8,
    setGoal: 3,
    lastSetRIRTarget: 0,
    dayAssignment: [1],
    order: 3,
    rounding: 5
  },
  {
    // Nur PPL-Slot, im SBS über swapGroup 'bench' eintauschbar (kein dayAssignment).
    // Variation = prozentuale Progression; TM bewusst unter Flachbank, Autoregulation zieht hoch.
    id: 'incline_db_press',
    name: 'Incline DB Press',
    type: 'variation',
    muscleGroup: 'chest',
    mainLift: 'bench_press',
    swapGroup: 'bench',
    equipment: 'dumbbell',
    trainingMax: 15,
    intensity: 0.75,
    repsPerSet: 8,
    setGoal: 3,
    lastSetRIRTarget: 0,
    pplDays: [1],
    pplOrder: 3,
    gkDays: [2],
    gkOrder: 2,
    rounding: 5
  },
  {
    id: 'rdl',
    name: 'Romanian Deadlift',
    type: 'variation',
    muscleGroup: 'posterior_chain',
    mainLift: 'deadlift',
    swapGroup: 'deadlift',
    trainingMax: 50,
    intensity: 0.75,
    repsPerSet: 8,
    setGoal: 3,
    lastSetRIRTarget: 0,
    dayAssignment: [1],
    order: 4,
    pplDays: [3],
    pplOrder: 2,
    barWeight: 5,
    rounding: 2.5,
    gkDays: [1],
    gkOrder: 4
  },
  {
    id: 'bulgarian_split_squat',
    name: 'Bulgarian Split Squat',
    type: 'variation',
    muscleGroup: 'legs',
    mainLift: 'squat',
    swapGroup: 'squat',
    equipment: 'dumbbell',
    trainingMax: 20,
    intensity: 0.75,
    repsPerSet: 8,
    setGoal: 3,
    lastSetRIRTarget: 1,
    pplDays: [3],
    pplOrder: 3,
    rounding: 5,
    gkDays: [2],
    gkOrder: 4
  },
  {
    id: 'wadenheben',
    name: 'Wadenheben',
    type: 'accessory',
    muscleGroup: 'calves',
    equipment: 'dumbbell',
    trainingMax: 20,
    intensity: 1.0,
    repsPerSet: 15,
    setGoal: 3,
    lastSetRIRTarget: 2,
    pplDays: [3],
    pplOrder: 4,
    gkDays: [2],
    gkOrder: 8,
    rounding: 5
  },
  {
    id: 'db_ohp',
    name: 'DB OHP',
    type: 'variation',
    muscleGroup: 'shoulders',
    mainLift: 'push_press',
    swapGroup: 'press',
    equipment: 'dumbbell',
    trainingMax: 10,
    intensity: 0.75,
    repsPerSet: 8,
    setGoal: 3,
    lastSetRIRTarget: 0,
    dayAssignment: [2],
    order: 3,
    rounding: 5,
    gkDays: [1],
    gkOrder: 5
  },
  {
    id: 'barbell_rows',
    name: 'Barbell Rows',
    type: 'variation',
    muscleGroup: 'back',
    mainLift: null,
    swapGroup: 'pull',
    trainingMax: 20,
    intensity: 0.75,
    repsPerSet: 8,
    setGoal: 3,
    lastSetRIRTarget: 0,
    dayAssignment: [2],
    order: 4,
    pplDays: [2],
    pplOrder: 3,
    rounding: 2.5,
    gkDays: [2],
    gkOrder: 3
  },
  {
    id: 'cs_rows',
    name: 'Chest Supported Rows',
    type: 'variation',
    muscleGroup: 'back',
    mainLift: null,
    swapGroup: 'pull',
    equipment: 'cable',
    trainingMax: 30,
    intensity: 0.75,
    repsPerSet: 8,
    setGoal: 3,
    lastSetRIRTarget: 0,
    dayAssignment: [3],
    order: 4,
    rounding: 2.5
  },
  {
    id: 'pulldowns',
    name: 'Pull-downs',
    type: 'variation',
    muscleGroup: 'back',
    mainLift: null,
    swapGroup: 'pull',
    equipment: 'cable',
    trainingMax: 40,
    intensity: 0.75,
    repsPerSet: 8,
    setGoal: 3,
    lastSetRIRTarget: 0,
    dayAssignment: [1],
    order: 5,
    pplDays: [2],
    pplOrder: 4,
    rounding: 2.5,
    gkDays: [2],
    gkOrder: 6
  },

  // === REHA-ÜBUNGEN (Bizepssehne, Inkrement A) ===
  // Eigene IDs mit eigenem TM, damit die Original-TMs (Bank, Rudern, Klimmzüge …)
  // nicht verfälscht werden. Kein gkDays/dayAssignment: sie stehen nur über den
  // Reha-Override (rehabProtocols.js) im Plan, nie im normalen Ganzkörperplan.
  // Start-TMs so gewählt, dass das Arbeitsgewicht ≈ E9 (1) passt (danach Autoregulation).
  {
    // Kurzhantel = Gesamtgewicht: TM 32,5 × 0,75 → 25 kg gesamt (2 × 12,5 — nächste Hantel-Raste zu 2 × 12)
    id: 'db_floor_press',
    name: 'DB Floor Press',
    type: 'variation',
    muscleGroup: 'chest',
    mainLift: 'bench_press',
    swapGroup: 'bench',
    equipment: 'dumbbell',
    trainingMax: 32.5,
    intensity: 0.75,
    repsPerSet: 8,
    setGoal: 3,
    lastSetRIRTarget: 0,
    rounding: 5
  },
  {
    id: 'landmine_row',
    name: 'Landmine Row',
    type: 'variation',
    muscleGroup: 'back',
    mainLift: null,
    swapGroup: 'pull',
    equipment: 'landmine',
    trainingMax: 34,
    intensity: 0.75,
    repsPerSet: 10,
    setGoal: 3,
    lastSetRIRTarget: 0,
    rounding: 2.5
  },
  {
    id: 'landmine_press',
    name: 'Landmine Press',
    type: 'variation',
    muscleGroup: 'shoulders',
    mainLift: 'push_press',
    swapGroup: 'press',
    equipment: 'landmine',
    trainingMax: 20,
    intensity: 0.75,
    repsPerSet: 8,
    setGoal: 3,
    lastSetRIRTarget: 0,
    rounding: 2.5
  },

  // === ACCESSORIES ===
  {
    // Accessory (additive Progression, wie Face Pulls); swapGroup nur der Vollständigkeit
    // halber (Anforderung 6.4) — für Accessories zählt muscleGroup.
    id: 'straight_arm_pulldown',
    name: 'Straight-Arm Pulldown',
    type: 'accessory',
    muscleGroup: 'lats',
    mainLift: null,
    swapGroup: 'pull',
    equipment: 'cable',
    trainingMax: 20,
    intensity: 1.0,
    repsPerSet: 12,
    setGoal: 3,
    lastSetRIRTarget: 2,
    rounding: 2.5
  },
  {
    // Körpergewicht: TM 0 = Zusatzgewicht am Gürtel. Als accessory läuft die
    // Progression additiv (+1,25/+2,5 kg) — prozentual wäre bei TM 0 ein No-Op.
    id: 'dips',
    name: 'Dips',
    type: 'accessory',
    muscleGroup: 'chest_triceps',
    mainLift: null,
    equipment: 'bodyweight',
    trainingMax: 0,
    intensity: 1.0,
    repsPerSet: 8,
    setGoal: 3,
    lastSetRIRTarget: 1,
    pplDays: [1],
    pplOrder: 4,
    gkDays: [2],
    gkOrder: 5,
    rounding: 1.25
  },
  {
    // Wie Dips: TM 0 = Zusatzgewicht, additive Progression.
    id: 'pull_ups',
    name: 'Klimmzüge',
    type: 'accessory',
    muscleGroup: 'lats',
    mainLift: null,
    equipment: 'bodyweight',
    trainingMax: 0,
    intensity: 1.0,
    repsPerSet: 8,
    setGoal: 3,
    lastSetRIRTarget: 1,
    pplDays: [2],
    pplOrder: 2,
    gkDays: [1],
    gkOrder: 3,
    rounding: 1.25
  },
  {
    id: 'trizeps_pushdowns',
    name: 'Trizeps Pushdowns',
    type: 'accessory',
    muscleGroup: 'triceps',
    mainLift: null,
    equipment: 'cable',
    trainingMax: 15,
    intensity: 1.0,
    repsPerSet: 15,
    setGoal: 3,
    lastSetRIRTarget: 2,
    dayAssignment: [1],
    order: 6,
    pplDays: [1],
    pplOrder: 6,
    rounding: 2.5
  },
  {
    id: 'face_pulls',
    name: 'Face Pulls',
    type: 'accessory',
    muscleGroup: 'rear_delts_upper_back',
    mainLift: null,
    equipment: 'cable',
    trainingMax: 15,
    intensity: 1.0,
    repsPerSet: 15,
    setGoal: 3,
    lastSetRIRTarget: 2,
    dayAssignment: [1, 3],
    order: 7,
    pplDays: [2],
    pplOrder: 5,
    rounding: 2.5,
    gkDays: [1],
    gkOrder: 6
  },
  {
    id: 'bizep_curls',
    name: 'Bizep Curls',
    type: 'accessory',
    muscleGroup: 'biceps',
    mainLift: null,
    equipment: 'ezbar',
    trainingMax: 10,
    intensity: 1.0,
    repsPerSet: 12,
    setGoal: 3,
    lastSetRIRTarget: 2,
    dayAssignment: [2],
    order: 6,
    pplDays: [2],
    pplOrder: 6,
    rounding: 2.5,
    gkDays: [1],
    gkOrder: 7
  },
  {
    id: 'cable_crunch',
    name: 'Cable Crunch',
    type: 'accessory',
    muscleGroup: 'core',
    mainLift: null,
    equipment: 'cable',
    trainingMax: 25,
    intensity: 1.0,
    repsPerSet: 20,
    setGoal: 3,
    lastSetRIRTarget: 2,
    dayAssignment: [2],
    order: 7,
    pplDays: [3],
    pplOrder: 5,
    rounding: 2.5,
    gkDays: [1],
    gkOrder: 8
  },
  {
    id: 'seitheben',
    name: 'Seitheben DB',
    type: 'accessory',
    muscleGroup: 'side_delts',
    mainLift: null,
    equipment: 'dumbbell',
    trainingMax: 5,
    intensity: 1.0,
    repsPerSet: 15,
    setGoal: 3,
    lastSetRIRTarget: 2,
    dayAssignment: [3],
    order: 5,
    pplDays: [1],
    pplOrder: 5,
    rounding: 5,
    gkDays: [2],
    gkOrder: 7
  },
  {
    id: 'oh_triceps_extension',
    name: 'Overhead Triceps Extension',
    type: 'accessory',
    muscleGroup: 'triceps',
    mainLift: null,
    equipment: 'ezbar',
    trainingMax: 12.5,
    intensity: 1.0,
    repsPerSet: 12,
    setGoal: 3,
    lastSetRIRTarget: 2,
    dayAssignment: [1, 2, 3],
    isSwapOption: true,
    order: 8,
    rounding: 2.5
  },
  {
    id: 'hammer_curls',
    name: 'Hammer Curls',
    type: 'accessory',
    muscleGroup: 'biceps',
    mainLift: null,
    equipment: 'dumbbell',
    trainingMax: 12.5,
    intensity: 1.0,
    repsPerSet: 12,
    setGoal: 3,
    lastSetRIRTarget: 2,
    dayAssignment: [1, 2, 3],
    isSwapOption: true,
    order: 8,
    rounding: 5
  },
  {
    id: 'reverse_flys',
    name: 'Reverse Flys',
    type: 'accessory',
    muscleGroup: 'rear_delts_upper_back',
    mainLift: null,
    equipment: 'dumbbell',
    trainingMax: 7.5,
    intensity: 1.0,
    repsPerSet: 15,
    setGoal: 3,
    lastSetRIRTarget: 2,
    dayAssignment: [1, 2, 3],
    isSwapOption: true,
    order: 8,
    rounding: 5
  },
  {
    id: 'hanging_leg_raise',
    name: 'Hanging Leg Raise',
    type: 'accessory',
    muscleGroup: 'core',
    mainLift: null,
    equipment: 'bodyweight',
    trainingMax: 10,
    intensity: 1.0,
    repsPerSet: 15,
    setGoal: 3,
    lastSetRIRTarget: 2,
    dayAssignment: [1, 2, 3],
    isSwapOption: true,
    order: 8,
    rounding: 2.5
  },
  {
    id: 'cable_lateral_raise',
    name: 'Cable Lateral Raise',
    type: 'accessory',
    muscleGroup: 'side_delts',
    mainLift: null,
    equipment: 'cable',
    trainingMax: 5,
    intensity: 1.0,
    repsPerSet: 15,
    setGoal: 3,
    lastSetRIRTarget: 2,
    dayAssignment: [1, 2, 3],
    isSwapOption: true,
    order: 8,
    rounding: 2.5
  }
]

/** Seed-Übungen, die der Bestand noch nicht kennt (Migration für bestehende Installationen). */
export function missingSeedExercises(existing) {
  const have = new Set(existing.map(e => e.id))
  return EXERCISES_SEED.filter(e => !have.has(e.id))
}

// ─── Init / Seed ──────────────────────────────────────────────────────────────
// Single-Flight: parallele initDB()-Aufrufe (React-StrictMode-Effekt / zwei Tabs)
// sollen nicht doppelt seeden (sonst ConstraintError beim zweiten bulkAdd).
let _initPromise = null
export function initDB() {
  if (_initPromise) return _initPromise
  _initPromise = _initDBImpl().catch(err => {
    _initPromise = null // bei Fehler erneut versuchbar, ohne hängen zu bleiben
    throw err
  })
  return _initPromise
}

/**
 * Reha-Zustand: der alte Einzelzustand `rehab` wird verlustfrei zu `rehabTherapies` (siehe rehabState.js).
 * Läuft bei jedem Start und ist idempotent; eine schon vorhandene neue Karte gewinnt (der alte Schlüssel
 * ist dann ein Rest, z. B. aus einem Restore, und wird verworfen).
 */
export async function migrateRehabState() {
  const legacy = await db.appState.get(REHAB_KEY)
  if (!legacy) return false
  if (!(await db.appState.get(THERAPIES_KEY))) {
    await db.appState.put({ key: THERAPIES_KEY, value: migrateLegacyRehab(legacy.value) })
  }
  await db.appState.delete(REHAB_KEY)
  return true
}

async function _initDBImpl() {
  try { await migrateRehabState() } catch (err) { console.warn('Reha-Migration fehlgeschlagen', err) }
  const count = await db.exercises.count()
  if (count === 0) {
    await db.exercises.bulkAdd(EXERCISES_SEED)
    console.log('DB seeded with initial data')
  }
  if (count > 0) {
    // Migrationen laufen defensiv: ein einzelner fehlerhafter Altbestands-Datensatz
    // darf den kompletten App-Start nicht blockieren (initDB() muss immer resolven).
    try {
      const existing = await db.exercises.toArray()
      const byId = Object.fromEntries(existing.map(e => [e.id, e]))
      const missing = missingSeedExercises(existing)
      if (missing.length > 0) await db.exercises.bulkAdd(missing)

      const ACCESSORY_GROUPS = {
        trizeps_pushdowns: 'triceps',
        oh_triceps_extension: 'triceps',
        face_pulls: 'rear_delts_upper_back',
        reverse_flys: 'rear_delts_upper_back',
        bizep_curls: 'biceps',
        hammer_curls: 'biceps',
        cable_crunch: 'core',
        hanging_leg_raise: 'core',
        seitheben: 'side_delts',
        cable_lateral_raise: 'side_delts',
      }
      const SWAP_OPTION_IDS = new Set([
        'oh_triceps_extension',
        'hammer_curls',
        'reverse_flys',
        'hanging_leg_raise',
        'cable_lateral_raise',
      ])
      for (const exercise of existing) {
        if (exercise.type !== 'accessory') continue
        const group = exercise.muscleGroup ?? ACCESSORY_GROUPS[exercise.id] ?? null
        if (!group) continue
        const shouldSwap = SWAP_OPTION_IDS.has(exercise.id)
        if (exercise.muscleGroup !== group || Boolean(exercise.isSwapOption) !== shouldSwap) {
          await db.exercises.update(exercise.id, { muscleGroup: group, isSwapOption: shouldSwap })
        }
      }

      // swapGroup für Haupt-/Variationsübungen nachziehen (Übungstausch-Feature)
      const seedById = Object.fromEntries(EXERCISES_SEED.map(e => [e.id, e]))
      for (const exercise of existing) {
        if (exercise.type === 'accessory') continue
        const group = seedById[exercise.id]?.swapGroup ?? exercise.swapGroup ?? null
        if (group && exercise.swapGroup !== group) {
          await db.exercises.update(exercise.id, { swapGroup: group })
        }
        // muscleGroup auch für Haupt-/Variationsübungen (Satzverteilung im Fortschritt-Tab).
        // Betrifft den Übungstausch nicht: der läuft für diese Typen über swapGroup.
        const muscle = seedById[exercise.id]?.muscleGroup ?? null
        if (muscle && exercise.muscleGroup !== muscle) {
          await db.exercises.update(exercise.id, { muscleGroup: muscle })
        }
      }

      // PPL-Belegung (pplDays/pplOrder) aus dem Seed nachziehen. Rein additiv —
      // dayAssignment/order der SBS-Belegung bleiben unangetastet. Nicht mehr im Seed
      // belegte Übungen (z.B. db_bench) verlieren ihre PPL-Felder wieder (undefined
      // löscht die Property in Dexie), sonst blieben Geister-Slots im PPL stehen.
      for (const exercise of existing) {
        const seed = seedById[exercise.id]
        if (!seed) continue
        const days = seed.pplDays ?? null
        const ord = seed.pplOrder ?? null
        const daysDiffer = JSON.stringify(exercise.pplDays ?? null) !== JSON.stringify(days)
        if (daysDiffer || (exercise.pplOrder ?? null) !== ord) {
          await db.exercises.update(exercise.id, {
            pplDays: days ?? undefined,
            pplOrder: ord ?? undefined
          })
        }
      }

      // Ganzkörper-Belegung (gkDays/gkOrder) aus dem Seed nachziehen — gleiches Muster
      // wie PPL: rein additiv, dayAssignment/order bleiben unangetastet.
      for (const exercise of existing) {
        const seed = seedById[exercise.id]
        if (!seed) continue
        const gkDays = seed.gkDays ?? null
        const gkOrd = seed.gkOrder ?? null
        const gkDiffer = JSON.stringify(exercise.gkDays ?? null) !== JSON.stringify(gkDays)
        if (gkDiffer || (exercise.gkOrder ?? null) !== gkOrd) {
          await db.exercises.update(exercise.id, {
            gkDays: gkDays ?? undefined,
            gkOrder: gkOrd ?? undefined
          })
        }
      }

      // Kurzhantel-Übungen: equipment (Zwei-Hantel-Darstellung) + 5er-Raster nachziehen.
      // Gewichte liegen als Gesamtgewicht beider Hanteln vor, die verstellbaren Hanteln
      // rasten in 2,5-kg-Schritten pro Hantel → alles unter 5er-Raster wäre nicht auflegbar
      // (2,5 gesamt = 1,25/Hantel gibt es nicht).
      for (const exercise of existing) {
        if (seedById[exercise.id]?.equipment !== 'dumbbell') continue
        const patch = {}
        if (exercise.equipment !== 'dumbbell') patch.equipment = 'dumbbell'
        if (exercise.rounding !== 5) patch.rounding = 5
        if (Object.keys(patch).length > 0) await db.exercises.update(exercise.id, patch)
      }

      // equipment für SZ-Stangen-Übungen nachziehen (eigenes, festes Stangengewicht)
      const EZBAR_IDS = new Set(['bizep_curls', 'oh_triceps_extension'])
      for (const exercise of existing) {
        if (EZBAR_IDS.has(exercise.id) && exercise.equipment !== 'ezbar') {
          await db.exercises.update(exercise.id, { equipment: 'ezbar' })
        }
      }

      // Stangen-Override (barWeight) einmalig aus dem Seed nachziehen — nur wenn die
      // Übung noch keinen hat, damit eine im Training gewählte Stange nie überschrieben wird.
      for (const exercise of existing) {
        const seedBar = seedById[exercise.id]?.barWeight
        if (seedBar != null && exercise.barWeight == null) {
          await db.exercises.update(exercise.id, { barWeight: seedBar })
        }
      }

      // equipment für Kabel-/Körpergewichtsübungen nachziehen — kein Scheibenrechner,
      // sonst würde vom leichten Gewicht fälschlich das Langhantelgewicht abgezogen
      // ("je Seite −X kg / X kg offen").
      const NON_PLATE_EQUIPMENT = {
        pulldowns: 'cable',
        cs_rows: 'cable',
        trizeps_pushdowns: 'cable',
        face_pulls: 'cable',
        cable_crunch: 'cable',
        cable_lateral_raise: 'cable',
        hanging_leg_raise: 'bodyweight',
      }
      for (const exercise of existing) {
        const eq = NON_PLATE_EQUIPMENT[exercise.id]
        if (eq && exercise.equipment !== eq) {
          await db.exercises.update(exercise.id, { equipment: eq })
        }
      }
    } catch (err) {
      console.error('Übungs-Migration fehlgeschlagen, App startet trotzdem mit vorhandenem Datenbestand weiter:', err)
    }
  }

  // Neue appState-Keys für neue Features (immer prüfen, damit bestehende DBs aktualisiert werden).
  // currentWeek/day/frequency + barbellWeight/plateCounts stehen HIER und nicht nur im Seed-Zweig,
  // damit sie auch bei einem Bestand (count>0) nachgezogen werden, falls der Erst-Seed zwischendrin
  // abbrach (sonst blieben sie forever undefined → Week/Day-Logik bricht still).
  const newKeys = [
    { key: 'currentWeek',    value: 6 },
    { key: 'currentDay',     value: 1 },
    { key: 'frequency',      value: 3 },
    { key: 'barbellWeight',  value: 20 },
    { key: 'plateCounts',    value: DEFAULT_PLATE_COUNTS },
    { key: 'deloadSuggestions',   value: [] },
    { key: 'pauseTimerEnabled',   value: true },
    { key: 'pauseSoundEnabled',   value: true },
    { key: 'pauseTimerDurations', value: DEFAULT_PAUSE_DURATIONS },
    { key: 'pauseDeload',         value: null },
    { key: 'pauseDeloadPromptedFor', value: null },
    { key: 'lastSelections',      value: {} },
    { key: 'bodyData',            value: { weightKg: null, age: null, heightCm: null, sex: 'male' } },
    { key: 'weightLog',           value: [] },
    { key: 'liftGoals',           value: {} },
    { key: 'autoBackupEnabled',   value: true },
    { key: 'lastBackupAt',        value: null },
    { key: 'program',             value: 'sbs' },
  ]
  for (const { key, value } of newKeys) {
    const existing = await db.appState.get(key)
    if (!existing) await db.appState.put({ key, value })
  }

  // Hantel-/Scheiben-Konfiguration absichern: bei sehr alten Datenbanken kann
  // barbellWeight oder plateCounts fehlen bzw. leer sein. Ohne Scheiben findet der
  // Rechner nichts und meldet alles als "offen" (z.B. "je Seite 13,75 kg · 13,75 kg offen").
  const bwEntry = await db.appState.get('barbellWeight')
  if (bwEntry == null || bwEntry.value == null) {
    await db.appState.put({ key: 'barbellWeight', value: 20 })
  }
  const pcEntry = await db.appState.get('plateCounts')
  if (pcEntry == null || !pcEntry.value || Object.keys(pcEntry.value).length === 0) {
    await db.appState.put({ key: 'plateCounts', value: DEFAULT_PLATE_COUNTS })
  }
}

// ─── Helper: Arbeitsgewicht berechnen ─────────────────────────────────────────
export function calcWeight(trainingMax, intensity, rounding) {
  const raw = trainingMax * intensity
  return Math.round(raw / rounding) * rounding
}

// ─── AppState helpers ─────────────────────────────────────────────────────────
export async function getState(key) {
  const entry = await db.appState.get(key)
  return entry?.value
}

export async function setState(key, value) {
  await db.appState.put({ key, value })
}
