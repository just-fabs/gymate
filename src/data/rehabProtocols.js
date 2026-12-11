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
 * Inkrement C (Phase 2/3):
 * - Prozent-Rückkehr: Lastregel mit `pctOfFrozenTM` (Start-Anteil), `weeklyStep` (+x je Woche ab
 *   Phasenstart), `maxPct` (Deckel, Standard 1). Arbeitsgewicht = frozenTM × pct × intensity.
 *   Erst bei pct ≥ 1 darf die Autoregulation den TM wieder ändern (6.7).
 *                        `pctOfFrozenTM: 0` = nur Körpergewicht (Faktor 0); `freeFromWeek` = ab dieser Phasenwoche frei
 * - returnRules          Phase-3-Regeln (= loadRules[3])
 * - blockedUntilWeek     Phase 3: ID erst ab dieser REHA-Woche (gezählt ab Reha-Start, §4.3)
 * - phaseSetupNotes      Hinweise nur in einer Phase (zusätzlich zu setupNotes)
 * - phaseCriteria        Wechselkriterien je Phase (Haken, 6.2)
 * - loadBlock / maintenanceBlock   Belastungsblock (5.2) / Erhaltungsblock (5.3)
 */
// Phase 3 (§4.3): Wiedereinstieg in Prozent, danach 100 % der eingefrorenen TMs (E5).
const RETURN_RULES = {
  // „in 1–2 Schritten“: Woche 1 90 %, Woche 2 100 %
  bench_press: { pctOfFrozenTM: 0.9, weeklyStep: 0.1, minRIR: 2 },
  incline_db_press: { pctOfFrozenTM: 0.9, weeklyStep: 0.1, minRIR: 2 },
  bizep_curls: { pctOfFrozenTM: 0.5, weeklyStep: 0.1, minRIR: 2 },
  // Spec nennt nur den Einstieg (60 %); Wochenschritt +10 % ist Annahme, damit „≥ 100 %“ erreichbar bleibt
  db_ohp: { pctOfFrozenTM: 0.6, weeklyStep: 0.1, minRIR: 2 },
  // §4.3 (C-M1): Klimmzüge/Dips nur mit Körpergewicht, TM eingefroren (Lastfaktor 0 → Zusatzgewicht 0).
  // Klimmzüge: Zusatzgewicht frühestens nach 2 schmerzfreien Wochen → ab Phasenwoche 3 frei (`freeFromWeek`).
  // Dips (zuletzt, frühestens Reha-Woche 8, `blockedUntilWeek`): bleiben Körpergewicht bis zur manuellen
  // Freigabe bzw. zum Ende der Reha (kein Wochenschritt, keine automatische Freigabe).
  pull_ups: { pctOfFrozenTM: 0, freeFromWeek: 3, minRIR: 2 },
  dips: { pctOfFrozenTM: 0, minRIR: 2 },
}

import { lowerBack, neck, infraspinatus, tennisElbow } from './rehabTherapies'

// Reihenfolge = Reihenfolge in der Auswahl (Fabian): Rücken · Nacken · Bizepssehne · Infraspinatus · Tennisarm
export const REHAB_PROTOCOLS = {
  lower_back: lowerBack,
  neck,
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
      3: [], // Phase 3 über returnRules statt Sperre
    },

    // Phase 3: Dips frühestens in Reha-Woche 8 (Wochen ab Reha-Start, nicht ab Phasenstart)
    blockedUntilWeek: { 3: { dips: 8 } },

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
      // Phase 2 (§4.2): bench/incline bleiben im Slot (use = replaces), Last per loadRules
      2: [
        { day: 1, order: 3, replaces: 'pull_ups', use: 'pulldowns' },
        { day: 1, order: 5, replaces: 'db_ohp', use: 'landmine_press' },
        { day: 1, order: 7, replaces: 'bizep_curls', use: 'trizeps_pushdowns' },
        { day: 2, order: 3, replaces: 'barbell_rows', use: 'barbell_rows' },
        { day: 2, order: 5, replaces: 'dips', use: null },
      ],
      // Phase 3: kein Override — Originalplan, Last über returnRules
      3: [],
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
      2: {
        // −30 % vom eingefrorenen TM, +5 % je Woche ab Phasenstart (0,70 → 0,75 → 0,80 …)
        bench_press: { pctOfFrozenTM: 0.7, weeklyStep: 0.05, minRIR: 3, rpe: 6 },
        incline_db_press: { pctOfFrozenTM: 0.7, weeklyStep: 0.05, minRIR: 3, rpe: 6 },
        // −20 %, kein Wochenschritt (Phase 3: normal)
        barbell_rows: { pctOfFrozenTM: 0.8, minRIR: 3, rpe: 6 },
        pulldowns: { minRIR: 3, rpe: 6, tmCapPct: 0.01 },
        landmine_press: { minRIR: 3, rpe: 6, repsLabel: '8–10 je Seite', tmCapPct: 0.01 },
        deadlift: { minRIR: 2 },
        rdl: { minRIR: 2 },
        // face_pulls / seitheben: normal (keine Regel)
        trizeps_pushdowns: { setGoal: 3, repsPerSet: 12, minRIR: 2 },
      },
      3: RETURN_RULES,
    },
    returnRules: RETURN_RULES,

    // Wechselkriterien (Spec 15/16). Phase 3 hat keine „Weiter“-Stufe → „Reha beenden“.
    phaseCriteria: {
      1: [
        { id: 'p1_daily_pain', text: 'Alltag ist kaum noch schmerzhaft (höchstens 2 von 10)' },
        { id: 'p1_iso_pain_free', text: 'Isometrisches Bizeps-Halten geht schmerzfrei' },
      ],
      2: [
        { id: 'p2_ecc_curl', text: 'Exzentrische Curls mit etwa 8–10 kg gehen schmerzfrei' },
        { id: 'p2_no_reaction', text: 'Bankdrücken und Pull-down machen am nächsten Tag keine Nachreaktion' },
      ],
      3: [],
    },

    // Phase-abhängige Hinweise oben auf der Übungskarte
    phaseSetupNotes: {
      3: {
        pull_ups: {
          title: 'Erst mit Band, dann ohne',
          detail: 'Neutraler Griff oder Obergriff mit Band. Zusatzgewicht frühestens nach 2 schmerzfreien Wochen.',
        },
        dips: {
          title: 'Verkürzter Bewegungsweg',
          detail: 'Nur mit Körpergewicht, nur so tief, wie es schmerzfrei geht. Zusatzgewicht erst bei schmerzfreien 3 × 10.',
        },
      },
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

    // ─── Belastungsblock (Phase ≥ 2, §5.2): jeden 2. Tag, fällig ab letzte Durchführung + 48 h ───
    // E12: der tägliche Kurzblock bleibt an Belastungstagen unverändert (keine „nur Bizeps-Halten“-Regel).
    // Reihenfolge fest. `weight: true` = Gewichtsfeld (einzige Übung im Reha-Bereich).
    loadBlock: {
      fromPhase: 2,
      intervalHours: 48,
      warmup: { id: 'rehab_iso_biceps', label: 'Aufwärmen: Bizeps-Halten', sets: 2, holdS: 40, note: '2–3 Sätze' },
      items: [
        { id: 'rehab_band_er', sets: 3, reps: [12, 15], tempo: '2 s raus, 3 s zurück' },
        { id: 'rehab_band_ir', sets: 3, reps: [12, 15] },
        { id: 'rehab_prone_ytw', sets: 3, reps: [8, 10], note: 'je Position · anfangs ohne Gewicht' },
        { id: 'rehab_wall_pushup_plus', sets: 3, reps: [10, 12] },
        {
          id: 'rehab_eccentric_curl', sets: 3, reps: [10, 15], tempo: '3–4 s ablassen', weight: true,
          startKg: 5, stepKg: 1, painLimitStepDays: 7,
        },
        { id: 'hammer_curls', sets: 2, reps: [12, 12], note: 'leicht, Neutralgriff, ohne Schwung' },
      ],
    },

    // ─── Erhaltungsblock (Phase 3 und danach mind. 3 Monate, 2×/Woche im Aufwärmen, §5.3) ───
    // Hängt vor GK A und B (Tag 1 und 2), solange Phase 3 läuft oder „Reha-Erhalt“ nicht abgeschaltet ist.
    maintenanceBlock: {
      fromPhase: 3,
      recommendMonths: 3,
      attachDays: [1, 2],
      items: [
        { id: 'rehab_band_er', sets: 2, reps: [15, 15] },
        { id: 'rehab_eccentric_curl', sets: 2, reps: [12, 12], weight: true },
        { id: 'rehab_prone_ytw', sets: 2, reps: [10, 10] },
      ],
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

    // Anleitungen des Belastungsblocks (§5.2) — Belastungsblock-Übungen haben `name`, `hint`, `how`, `mistake`, `link`
    loadExerciseInfo: {
      rehab_band_er: {
        name: 'Theraband-Außenrotation',
        hint: 'Band auf Ellenbogenhöhe, seitlich stehen, Handtuch zwischen Ellenbogen und Rippen. Unterarm nach außen drehen.',
        how: 'Band auf Ellenbogenhöhe fixieren, seitlich stehen; die Hand weiter weg vom Anker hält das Band. Handtuch zwischen Ellenbogen und Rippen, Unterarm 2 s nach außen drehen, 3 s zurück.',
        mistake: 'Mit dem Oberkörper mitdrehen.',
        link: 'https://physioonclick.co.uk/exercises/shoulder-external-rotation-band',
        linkLabel: 'physioonclick.co.uk',
      },
      rehab_band_ir: {
        name: 'Theraband-Innenrotation',
        hint: 'Wie die Außenrotation, aber die Hand näher am Anker zieht zum Bauch.',
        how: 'Band auf Ellenbogenhöhe, Handtuch zwischen Ellenbogen und Rippen. Die Hand näher am Anker zieht das Band zum Bauch, langsam zurück.',
        mistake: 'Mit dem Oberkörper mitdrehen.',
        link: 'https://physioonclick.co.uk/exercises/shoulder-internal-rotation-band',
        linkLabel: 'physioonclick.co.uk',
      },
      rehab_prone_ytw: {
        name: 'Y/T/W-Heben in Bauchlage',
        hint: 'Bauchlage auf der Schrägbank, Daumen oben. Y schräg nach vorn oben, T seitlich, W mit gebeugten Ellenbogen.',
        how: 'Bauchlage auf der Schrägbank, Daumen oben. Y: schräg nach vorn oben. T: seitlich. W: Ellenbogen gebeugt, Schulterblätter nach hinten unten. Anfangs ohne Gewicht, später 1–2 kg.',
        mistake: 'Schwung und Hohlkreuz. Bei Stechen vorne den Bewegungsweg verkleinern.',
        link: 'https://myofascialpain.com/en/learn/exercises/prone-y-t-w-raises/',
        linkLabel: 'myofascialpain.com',
      },
      rehab_wall_pushup_plus: {
        name: 'Wand-Liegestütz Plus',
        hint: 'Wand-Liegestütz, oben die Hände zusätzlich wegdrücken, sodass die Schulterblätter auseinandergleiten.',
        how: 'Wand-Liegestütz; oben die Hände zusätzlich weiter wegdrücken, sodass die Schulterblätter auseinandergleiten. Steigerung: Hände auf dem Gymnastikball an der Wand, später am Boden.',
        mistake: 'Den Plus-Teil weglassen (nur normaler Liegestütz).',
        link: 'https://www.cuh.nhs.uk/patient-information/scapular-stabilisation-exercises/',
        linkLabel: 'cuh.nhs.uk (Übung 3)',
      },
      rehab_eccentric_curl: {
        name: 'Exzentrische Curls',
        hint: 'Kurzhantel mit beiden Händen hochcurlen, oben loslassen, nur der betroffene Arm senkt in 3–4 s ab.',
        how: 'Kurzhantel mit beiden Händen hochcurlen, oben loslassen, nur {seite} in 3–4 s absenken. Ellenbogen am Körper.',
        mistake: 'Zu schnell ablassen oder den Ellenbogen nach vorn schieben.',
        link: 'https://elite-performance-institute.com/exercise-library/shoulder-exercises/eccentric-bicep-curl/',
        linkLabel: 'elite-performance-institute.com',
      },
      hammer_curls: {
        name: 'Hammer-Curls leicht',
        hint: 'Neutraler Griff, langsam, ohne Schwung.',
        how: 'Neutraler Griff (Daumen oben), Ellenbogen am Körper, langsam hoch und runter. Leichtes Gewicht, kein Schwung.',
        mistake: 'Mit dem Oberkörper Schwung holen.',
        link: null,
        linkLabel: null,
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
    // Gemeinsame Übungen zweier Therapien (§0.1): nur einmal anzeigen. Schlüssel = Plan-Key der Übung.
    dedupeKeys: { 'rehab_iso_er_ir.er': 'iso_er', rehab_pendulum: 'pendulum' },
    // Anzeige/Zustand (wie die neuen Therapien): Körperstelle der Schmerzfrage, Seitenwahl, Phasen
    bodyPart: 'Schulter',
    sideMode: 'lr',
    sideDefault: 'right',
    maxPhase: 3,
  },
  infraspinatus,
  tennis_elbow: tennisElbow,
}

/** Reihenfolge der fünf Therapien in der Auswahl. */
export const THERAPY_ORDER = ['lower_back', 'neck', 'biceps_lhb', 'infraspinatus', 'tennis_elbow']

export const DEFAULT_REHAB_PROTOCOL = 'biceps_lhb'
