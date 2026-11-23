/**
 * Reha-Protokolle als reine Daten (Anforderung Reha-Modus, 6.3). Die Werte sind fachlich
 * vorgegeben; weicht Arzt/Physio ab, werden sie hier geändert (E7) — kein UI-Editor.
 *
 * Aufbau:
 * - blocked[phase]     komplett gesperrte Übungs-IDs (Plan, Tausch, Nachtragen)
 * - notBefore          Übung erst ab dieser Phase im Plan (vorher gesperrt, aber NICHT eingefroren)
 * - gkOverrides[phase] Slot-Austausch im Ganzkörperplan: `replaces` (ID des Original-Slots)
 *                      → `use` (neue ID, null = entfällt ersatzlos)
 * - loadRules[phase]   Lastregeln je Übungs-ID (egal ob Original oder Ersatz):
 *     minRIR     Ziel-RIR des letzten Satzes mindestens (RPE 6 ≙ RIR 4 → hier ≥ 3, E9)
 *     rpe        nur Anzeige („Start bei RPE 6“)
 *     factor     Lastfaktor auf den TM (wie Pausen-Deload: TM bleibt unverändert)
 *     setGoal / repsPerSet / repsLabel   abweichendes Satzschema
 *     tmCapPct   TM-Steigerung pro Einheit höchstens +x (6.7)
 * - rehabOnly         IDs, die nur im Reha-Plan existieren — im Normalplan nie Tauschoption (E10/K6)
 * - setupNotes         Pflicht-Hinweis oben auf der Übungskarte (nicht einklappbar)
 *
 * Phase 2/3: Platzhalter. Prozent-Rückkehr, Belastungsblock, Erhaltungsblock und
 * `dailyBlock`/`loadBlock` kommen mit Inkrement B/C.
 */
export const REHAB_PROTOCOLS = {
  biceps_lhb: {
    label: 'Bizepssehne (lange Sehne)',
    shortLabel: 'Bizepssehne',
    painLimit: 3,
    phaseLabels: { 1: 'Beruhigen', 2: 'Aufbauen', 3: 'Zurück zum Originalplan' },

    blocked: {
      1: [
        'dips', 'pull_ups', 'bizep_curls', 'db_ohp', 'push_press', 'oh_triceps_extension',
        'hanging_leg_raise', 'bench_press', 'close_grip_bench', 'db_bench', 'incline_db_press',
        'pulldowns', 'hammer_curls',
      ],
      2: ['dips', 'pull_ups', 'bizep_curls', 'db_ohp', 'push_press', 'oh_triceps_extension', 'hanging_leg_raise'],
      3: [], // Phase 3 über returnRules statt Sperre (Inkrement C)
    },

    rehabOnly: ['db_floor_press', 'straight_arm_pulldown', 'landmine_row', 'landmine_press'],

    // landmine_press ist im Seed, kommt aber erst ab Phase 2 in den Plan.
    notBefore: { landmine_press: 2 },

    gkOverrides: {
      1: [
        { day: 1, order: 2, replaces: 'bench_press', use: 'db_floor_press' },
        { day: 1, order: 3, replaces: 'pull_ups', use: 'straight_arm_pulldown' },
        { day: 1, order: 5, replaces: 'db_ohp', use: null },
        { day: 1, order: 7, replaces: 'bizep_curls', use: 'trizeps_pushdowns' },
        { day: 2, order: 2, replaces: 'incline_db_press', use: 'db_floor_press' },
        { day: 2, order: 3, replaces: 'barbell_rows', use: 'landmine_row' },
        { day: 2, order: 5, replaces: 'dips', use: null },
        { day: 2, order: 6, replaces: 'pulldowns', use: null },
      ],
      2: [], // TODO Inkrement C: bench/incline −30 % vom eingefrorenen TM, landmine_press, barbell_rows −20 %
      3: [], // TODO Inkrement C: returnRules
    },

    loadRules: {
      1: {
        // Griffbelastung: Ziel-RIR ≥ 2 (E9 (2)); TM steigt normal (E2)
        deadlift: { minRIR: 2 },
        rdl: { minRIR: 2 },
        // Ersatzübungen: RPE 6 ≙ Ziel-RIR ≥ 3, TM-Anstieg max. +1 % je Einheit
        db_floor_press: { minRIR: 3, rpe: 6, repsLabel: '8–10', tmCapPct: 0.01 },
        straight_arm_pulldown: { minRIR: 3, rpe: 6, repsLabel: '12–15', tmCapPct: 0.01 },
        landmine_row: { minRIR: 3, rpe: 6, tmCapPct: 0.01 },
        trizeps_pushdowns: { setGoal: 3, repsPerSet: 12, minRIR: 2 },
        // Lastreduziert: TM eingefroren, trainiert wird mit Faktor
        face_pulls: { factor: 0.7, minRIR: 3 },
        seitheben: { factor: 0.7, setGoal: 2, repsPerSet: 15 },
      },
      2: {}, // TODO Inkrement C
      3: {}, // TODO Inkrement C
    },

    setupNotes: {
      deadlift: {
        title: 'Doppelobergriff + Zughilfen – kein Wechselgriff',
        detail: 'Reha-Regel: Im Untergriff ist die Bizepssehne beim Kreuzheben am stärksten belastet.',
      },
      rdl: {
        title: 'Doppelobergriff – kein Wechselgriff',
        detail: 'Reha-Regel: Im Untergriff ist die Bizepssehne beim Kreuzheben am stärksten belastet.',
      },
      squat: {
        title: 'Griff breiter, Daumen über der Stange, Ellenbogen unter die Stange',
        detail: 'Zieht es vorne an der Schulter, weich auf Front Squat aus.',
      },
      db_floor_press: {
        title: 'Neutraler Griff, nur wenn es schmerzfrei geht',
        detail: 'Rücken am Boden, Knie gebeugt. Ablassen, bis der Oberarm den Boden berührt, kurz absetzen, hochdrücken. RPE 6 heißt: etwa 4 Wiederholungen bleiben übrig.',
      },
    },

    // Anzeigename der ersetzten Übung („ersetzt Schrägbank“)
    replaceLabels: {
      bench_press: 'Bankdrücken',
      incline_db_press: 'Schrägbank',
      pull_ups: 'Klimmzüge',
      barbell_rows: 'Barbell Rows',
      bizep_curls: 'SZ-Curls',
    },
  },
}

export const DEFAULT_REHAB_PROTOCOL = 'biceps_lhb'
