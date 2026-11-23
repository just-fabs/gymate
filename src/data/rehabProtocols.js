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

    // ─── Reha täglich (Schritt B, §0a + E12): jeden Tag gleich, unabhängig vom Training ───
    // Zeitregel: Arbeit + 10 s Satzpause (Sätze − 1) + 12 s Wechsel zwischen den Übungen.
    // `parts` = zwei Teile mit eigenem Wechsel (außen/innen), gemeinsame Haltezeit (Prefs-Key = `id`).
    // Phase 2/3: bis Schritt C gilt der Block von Phase 1 (dailyBlockDef fällt darauf zurück).
    // Reihenfolge fest: [Pendeln] → Bizeps → Außen → Innen → Schulterblätter → [Thread the Needle].
    dailyBlock: {
      1: {
        switchS: 12,
        leadS: 3,
        core: [
          { id: 'rehab_iso_biceps', mode: 'hold', sets: 5, holdS: 40, restS: 10, effort: '5–7/10',
            holdRange: [5, 60] },
          { id: 'rehab_iso_er_ir', parts: ['er', 'ir'], mode: 'hold', sets: 4, restS: 10,
            holdS: { start: 10, max: 30, step: 5 }, holdRange: [5, 30], progressAfterDays: 3 },
          // Schulterblätter: 1 Satz × 10 Wiederholungen à 5 s halten, 2 s lösen (E12)
          { id: 'rehab_scap_setting', mode: 'reps', sets: 1, restS: 10, reps: 10, repHoldS: 5, releaseS: 2 },
        ],
        // Max. eine pro Tag; Pendeln als Erstes, Thread the Needle als Letztes (§0a.2)
        optional: [
          { id: 'rehab_pendulum', position: 'first', mode: 'hold', sets: 1, holdS: 60, restS: 10,
            holdRange: [30, 120], chip: '+ Pendeln', when: 'Bei Ruheschmerz oder Steifigkeit' },
          { id: 'rehab_thread_needle', position: 'last', mode: 'reps', sets: 2, restS: 10, reps: 8,
            sides: ['rechte Seite', 'linke Seite'], tempoS: 4, chip: '+ Thread the Needle',
            when: 'Bei Steifigkeit im oberen Rücken' },
        ],
      },
    },

    // Texte je Übung: `hint` = ein Satz, immer sichtbar; `how`/`mistake` = erstes Mal + Anleitungs-Sheet
    exerciseInfo: {
      rehab_pendulum: {
        name: 'Pendeln',
        hint: 'Mit der gesunden Hand abstützen, Arm locker hängen lassen und durch Körperschwung bewegen.',
        how: 'Mit der gesunden Hand abstützen, vorbeugen, den betroffenen Arm locker hängen lassen. Durch Gewichtsverlagerung des Körpers schwingen: vor und zurück, seitlich, kleine Kreise. Der Arm bleibt passiv.',
        mistake: 'Den Arm aktiv bewegen.',
        link: 'https://www.nhsggc.org.uk/media/247487/shoulder-pendular-exercises.pdf',
        linkLabel: 'nhsggc.org.uk',
      },
      rehab_iso_biceps: {
        name: 'Isometrisches Bizeps-Halten',
        hint: 'Oberarm am Körper, Ellbogen 90°. Mit der anderen Hand von oben dagegen drücken, nichts bewegt sich. Schulterblatt hinten-unten.',
        how: 'Oberarm am Körper, Ellbogen 90°, Handfläche oben. Mit der anderen Hand von oben dagegen drücken oder unter die Tischplatte drücken. Nichts bewegt sich. Kraft 5–7 von 10. Schulterblatt hinten-unten, Schulter nicht hochziehen.',
        mistake: 'Die Schulter hochziehen.',
        link: 'https://www.rehabhero.ca/exercise/isometric-biceps-curl',
        linkLabel: 'rehabhero.ca',
      },
      'rehab_iso_er_ir.er': {
        name: 'Rotation außen, Türrahmen',
        hint: 'Seitlich im Türrahmen, Ellbogen am Körper 90°. Handrücken gegen den Rahmen drücken. Schulterblatt hinten-unten.',
        how: 'Seitlich im Türrahmen stehen, Ellbogen am Körper im 90°-Winkel. Den Handrücken gegen den Rahmen drücken, nichts bewegt sich. Schulterblatt hinten-unten, Schulter nicht hochziehen.',
        mistake: 'Mit dem Oberkörper mitdrehen oder die Schulter hochziehen.',
        link: 'https://www.nhsaaa.net/wp-content/uploads/section-1-weak-and-painful-shoulder.pdf',
        linkLabel: 'nhsaaa.net (Level 1)',
      },
      'rehab_iso_er_ir.ir': {
        name: 'Rotation innen, Türrahmen',
        hint: 'Seitlich im Türrahmen, Ellbogen am Körper 90°. Handfläche gegen den Rahmen drücken. Schulterblatt hinten-unten.',
        how: 'Seitlich im Türrahmen stehen, Ellbogen am Körper im 90°-Winkel. Die Handfläche gegen den Rahmen auf der anderen Seite drücken, nichts bewegt sich. Schulterblatt hinten-unten.',
        mistake: 'Mit dem Oberkörper mitdrehen oder die Schulter hochziehen.',
        link: 'https://www.nhsaaa.net/wp-content/uploads/section-1-weak-and-painful-shoulder.pdf',
        linkLabel: 'nhsaaa.net (Level 1)',
      },
      rehab_scap_setting: {
        name: 'Schulterblätter setzen',
        hint: 'Aufrecht sitzen, Schulterblätter sanft nach hinten und unten ziehen, nicht zusammenpressen.',
        how: 'Aufrecht sitzen. Die Schulterblätter sanft nach hinten und unten ziehen, 5 Sekunden halten, kurz lösen. Zehnmal.',
        mistake: 'Die Schulterblätter zusammenpressen oder die Schultern hochziehen.',
        link: 'https://www.cuh.nhs.uk/patient-information/scapular-stabilisation-exercises/',
        linkLabel: 'cuh.nhs.uk',
      },
      rehab_thread_needle: {
        name: 'Thread the Needle',
        hint: 'Vierfüßlerstand. Einen Arm zur Decke drehen und hinterherschauen, dann unter dem Körper durchschieben.',
        how: 'Vierfüßlerstand, beide Hände am Boden. Einen Arm zur Decke drehen und mit dem Blick folgen, dann den Arm unter dem Körper durchschieben. Je Ton eine Wiederholung. Erst rechte, dann linke Seite.',
        mistake: 'Das Becken mitdrehen statt die Brustwirbelsäule.',
        link: 'https://www.southtees.nhs.uk/resources/threading-the-needle/',
        linkLabel: 'southtees.nhs.uk',
      },
    },

    // Warnzeichen (§8) — Info-Karte im Reha-Bereich
    warnings: [
      'Schnalzen, danach eine Beule am Oberarm („Popeye-Zeichen“): Verdacht auf einen Riss, sofort ärztlich abklären.',
      'Deutliche Kraftlosigkeit oder starker Nachtschmerz.',
      'Nach 3–4 Wochen keine Besserung: Orthopädie oder Physiotherapie.',
    ],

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
