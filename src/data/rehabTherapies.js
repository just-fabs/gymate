/**
 * Reha-Therapien als reine Daten: Unterer Rücken, Nackenversteifung, Infraspinatus, Ellenbogen (Tennisarm).
 * Fachliche Quelle (maßgeblich, nicht ändern): Vault „Gymate – Reha-Therapien (Vorlage Health-Coach)“,
 * Abschnitte 1, 2, 4, 5 und §0/§0.1. Die Bizepssehne bleibt in rehabProtocols.js.
 *
 * Form wie `biceps_lhb` (siehe Kopfkommentar in rehabProtocols.js), dazu neue Felder:
 *  - shortLabel (Kurzname), bodyPart (Körperstelle der Schmerzfrage), sideMode ('none' | 'lr' | 'lrb'),
 *    maxPhase (4), phase4Weeks, phaseLabels, painRule, painRuleExtra, warnings (wörtlich), ampelHints
 *  - Phase 4 gilt nach Wochen: Tabellen kennen Schlüssel '4.1', '4.2' … (die Woche kommt aus
 *    `rehabWeek`, über die letzte Woche hinaus gilt die letzte). Gibt es für die Woche keinen Eintrag,
 *    gilt '4', sonst nichts — nie die Vorwoche (sonst bleibt eine Sperre unbemerkt hängen).
 *  - Lastregel-Zusätze: `short` (Kurzregel für die Plan-Unterzeile), `note` (Regel im Wortlaut).
 *    Eine Regel nur mit `short`/`note` ändert keine Zahl (reiner Hinweis).
 *  - dailyBlock[phase] = { items, aside, rhythmDays?, timesPerDay? }
 *      item.cls   'core' (Kern) | 'mobil' | 'stretch'  — 1:1 die Spalte „Art“ der Vorlage (§0.1 (d), §0.2 Nr. 3);
 *                 keine eigene Einstufung, keine Regel „erste zwei Übungen“
 *      item.side  'each' (je Seite, beide nacheinander) | 'affected' (betroffene Seite) | null
 *      item.holdRange  nur dort, wo die Vorlage einen Bereich nennt (§0.2 Nr. 2); Zeitrechnung nimmt die Obergrenze
 *      aside      Wärme/Kühlen/Gehen: laufen nebenbei, zählen nie zur Zeit
 *  - Phase-4-Aufbau (§0.2 Nr. 1/15): Regel `{ pctOfFrozenTM, weeklyStep: 0.05, startWeek? }` = Faktor + 5 Prozentpunkte je
 *    Woche ab dem Faktor der Vorwoche bis 100 %; `freeFromWeek` = Woche, in der alle Faktoren der Therapie 100 % erreichen
 *  - finishNeedsFullFactors: „Therapie abschließen“ erst, wenn alle Faktoren 100 % haben (Nacken, Infraspinatus, Tennisarm)
 *  - releaseInPhase1: TM-Freeze nur für ersetzte, gesperrte und lastreduzierte IDs, auch in Phase 1
 *  - loadBlock { fromPhase, toPhase, intervalHours, itemsByPhase } (Infraspinatus, Tennisarm)
 *  - warmupBlock { fromPhase, sourcePhase } — „Phase-3-Block als Aufwärmer“ (Rücken, Nacken Phase 4)
 *
 * Auslegungen (strengere Lesart) sind an der Stelle mit „Lesart:“ markiert und stehen im Karten-Summary.
 */

const REST = 10
const hold = (id, cls, sets, holdS, o = {}) => ({ id, cls, mode: 'hold', sets, holdS, restS: REST, side: null, ...o })
const reps = (id, cls, sets, n, o = {}) => ({ id, cls, mode: 'reps', sets, reps: n, tempoS: 4, restS: REST, side: null, ...o })
const repHold = (id, cls, sets, n, repHoldS, o = {}) => ({ id, cls, mode: 'reps', sets, reps: n, repHoldS, releaseS: 2, restS: REST, side: null, ...o })
const aside = (id, kind, label, dose) => ({ id, kind, label, dose })

/** B6: Regeltexte stehen unter dem Übungsnamen — „Face Pulls: leicht, RIR mindestens 3.“ → „Leicht, RIR mindestens 3.“ */
const NAME_PREFIX = /^[A-ZÄÖÜ][^:.]{1,40}: /
export function withoutName(note) {
  if (typeof note !== 'string' || !NAME_PREFIX.test(note)) return note
  const rest = note.replace(NAME_PREFIX, '')
  return rest.charAt(0).toUpperCase() + rest.slice(1)
}
function bareNotes(protocol) {
  for (const rules of Object.values(protocol.loadRules ?? {})) for (const r of Object.values(rules)) if (r.note) r.note = withoutName(r.note)
  return protocol
}

/** Woche, in der eine Aufbau-Regel (Start `pct`, +`step` je Woche ab `startWeek`) 100 % erreicht. */
export const rampFullWeek = (pct, step = 0.05, startWeek = 1) => startWeek + Math.ceil(Math.round(((1 - pct) / step) * 1000) / 1000)

const IDS = {
  bench: ['bench_press', 'close_grip_bench', 'db_bench', 'db_floor_press'],
  squat: ['squat', 'front_squat', 'squat_variation'],
  rows: ['barbell_rows', 'cs_rows', 'landmine_row'],
  lateral: ['seitheben', 'cable_lateral_raise'],
}
const rule = (ids, r) => Object.fromEntries(ids.map(id => [id, r]))

// ─── 1. Unterer Rücken ───────────────────────────────────────────────────────
// Lesart: „Kniebeuge (Langhantel)“ sperrt alle Kniebeugen-Varianten mit Last auf dem Rücken/vorn
// (squat, front_squat, squat_variation); „Dips mit Zusatzgewicht“ sperrt dips ganz (TM = Zusatzgewicht).
const LB_BLOCKED_12 = [...IDS.squat, 'deadlift', 'rdl', 'barbell_rows', 'landmine_row', 'bulgarian_split_squat', 'cable_crunch', 'dips']
const LB_P12_RULES = {
  // „Alles weitere nur nach Schmerz. Ersatz für Zug: Lat-Turm-Pulldown und Rudern am Gerät, nur wenn schmerzfrei“
  ...rule([...IDS.bench, 'incline_db_press', 'pulldowns', 'cs_rows', 'push_press', 'landmine_press'], { short: 'nur schmerzfrei', note: 'Alles weitere nur nach Schmerz.' }),
  // „Kurzhantel-Schulterdrücken nur sitzend mit Rückenlehne“ (unverändert, aber mit Bedingung)
  db_ohp: { short: 'sitzend mit Lehne', note: 'Kurzhantel-Schulterdrücken nur sitzend mit Rückenlehne.' },
}
const LB_P4_HALF = { factor: 0.5, short: '50 %', note: 'Gewichte 50 % des Standes vor der Reha.' }
// §0.2 Nr. 4: 50 % für ALLE nicht gesperrten Gewichtsübungen; ausgenommen Klimmzüge, Pushdowns, Curls (und Hammer-Curls)
// und Übungen ohne Zusatzgewicht. Gesperrt in Woche 1 sind die drei Kniebeugen, Kreuzheben, RDL und Landmine-Rudern.
// (Vollständigkeit gegen den Seed: rehabTherapies.test.js)
export const LB_P4W1_HALF_IDS = [
  'bench_press', 'push_press', 'close_grip_bench', 'db_bench', 'db_floor_press', 'incline_db_press', 'bulgarian_split_squat',
  'wadenheben', 'db_ohp', 'barbell_rows', 'cs_rows', 'pulldowns', 'landmine_press', 'straight_arm_pulldown', 'dips',
  'face_pulls', 'cable_crunch', 'seitheben', 'cable_lateral_raise', 'oh_triceps_extension', 'reverse_flys', 'hanging_leg_raise',
]
export const LB_P4W1_EXEMPT_IDS = ['pull_ups', 'trizeps_pushdowns', 'bizep_curls', 'hammer_curls']
const LB_P4W1_RULES = rule(LB_P4W1_HALF_IDS, LB_P4_HALF)
const LB_SQUAT_RULE = { factor: 0.7, minRIR: 3, short: '70 %, Technik vor Gewicht', note: 'Langhantel-Kniebeuge, Frontkniebeuge, Kniebeugen-Variante und RDL 70 %, RIR mindestens 3, Technik vor Gewicht.' }

export const lowerBack = {
  label: 'Unterer Rücken',
  shortLabel: 'Rücken',
  bodyPart: 'Rücken',
  sideMode: 'none',
  painLimit: 3,
  maxPhase: 4,
  phase4Weeks: 4,
  finishNeedsFullFactors: true, // RT2-S1: Aufbau (Kreuzheben 70 % ab Woche 4, +5 Pp/Woche) läuft bis 100 %, erst dann abschließen
  releaseInPhase1: true,
  phaseLabels: { 1: 'Akut', 2: 'Subakut', 3: 'Stabilisation', 4: 'Zurück ins Training' },
  dailyBlockStrict: true,

  phaseCriteria: {
    1: [{ id: 'lb1', text: 'Schmerz höchstens 5/10 im Alltag' }],
    2: [{ id: 'lb2', text: 'Schmerz höchstens 2/10 und Alltag fast schmerzfrei' }],
    3: [{ id: 'lb3', text: 'Alltag schmerzfrei und Phase-3-Block locker, 2 schmerzarme Tage in Folge' }],
    4: [{ id: 'lb4', text: 'Ohne Beschwerden und alle Faktoren 100 % → Therapie beenden' }],
  },

  // §1.4 Ampel. Phase 4 nach Wochen.
  blocked: {
    1: LB_BLOCKED_12,
    2: LB_BLOCKED_12,
    // Lesart (Klärung health-coach empfohlen, §0.2 regelt es nicht): „Rudern nur am Gerät oder Kabel“ sperrt auch Landmine-Rudern
    3: ['deadlift', 'rdl', ...IDS.squat, 'landmine_row'],
    '4.1': [...IDS.squat, 'deadlift', 'rdl', 'landmine_row'],
    // §0.2 Nr. 5/6: Frontkniebeuge ist erlaubt (70 %, Ersatz der Goblet-Kniebeuge); Kniebeuge und Variante bleiben gesperrt
    '4.2': ['squat', 'squat_variation', 'deadlift', 'rdl'],
    '4.3': ['deadlift'],
    '4.4': [],
  },
  gkOverrides: {
    // Zug: „Rudern am Gerät“ ersetzt Langhantel-Rudern (nur schmerzfrei)
    1: [{ day: 2, order: 3, replaces: 'barbell_rows', use: 'cs_rows' }],
    2: [{ day: 2, order: 3, replaces: 'barbell_rows', use: 'cs_rows' }],
    3: [{ day: 2, order: 3, replaces: 'barbell_rows', use: 'cs_rows' }], // „Rudern nur am Gerät oder Kabel, 50–60 %“
    '4.1': [{ day: 2, order: 3, replaces: 'barbell_rows', use: 'cs_rows' }], // „Rudern am Gerät oder Kabel“
    // §0.2 Nr. 5: der Kniebeuge-Platz (Tag A) bleibt nicht leer — Frontkniebeuge mit 70 %
    '4.2': [{ day: 1, order: 1, replaces: 'squat', use: 'front_squat' }],
  },
  loadRules: {
    1: LB_P12_RULES,
    2: LB_P12_RULES,
    3: {
      // Lesart: „Rudern 50–60 %“ → 50 %
      cs_rows: { factor: 0.5, short: '50 %, am Gerät', note: 'Rudern nur am Gerät oder Kabel, 50 %.' },
      bulgarian_split_squat: { factor: 0, short: 'nur Körpergewicht', note: 'Bulgarian Split Squat: nur mit Körpergewicht.' },
    },
    '4.1': LB_P4W1_RULES,
    '4.2': {
      // „70 %: Frontkniebeuge (Ersatz für die Goblet-Kniebeuge)“; Hip Thrust, Pallof-Press: nur Text
      front_squat: { factor: 0.7, short: '70 %', note: 'Frontkniebeuge 70 %.' },
    },
    '4.3': {
      // „70 %: Langhantel-Kniebeuge, Frontkniebeuge, Kniebeugen-Variante und RDL, RIR mindestens 3, Technik vor Gewicht“
      ...rule([...IDS.squat, 'rdl'], LB_SQUAT_RULE),
    },
    '4.4': {
      // „Kreuzheben (Start 70 %) … höchstens +5 Prozentpunkte pro Woche, Aufbau läuft weiter bis 100 %“ (§0.2 Nr. 15)
      deadlift: { pctOfFrozenTM: 0.7, weeklyStep: 0.05, startWeek: 4, short: 'Aufbau', note: 'Kreuzheben Start 70 %, danach +5 Prozentpunkte pro Woche bis 100 %.' },
      // „Bankdrücken normal aufbauen“ → TM-Deckel +5 % je Einheit
      bench_press: { tmCapPct: 0.05, short: 'normal aufbauen, höchstens +5 %/Woche' },
    },
  },
  ampelHints: ['Heben mit Hüftbeuge und geradem Rücken, Last nah am Körper.'],
  phaseSetupNotes: {},
  setupNotes: {},

  dailyBlock: {
    1: {
      timesPerDay: '2–3×',
      aside: [
        aside('lb_walk', 'walk', 'Gehen', '5–10 Min, mehrmals täglich · lockeres Tempo, kurze Schritte'),
        aside('lb_heat', 'warm', 'Wärme vor den Übungen', '15–20 Min'),
      ],
      items: [
        hold('lb_breathing', 'core', 1, 120, { dose: '2 Min, 3× täglich' }),
        reps('lb_pelvic_tilt', 'core', 1, 10, { dose: '10 Wdh' }),
        hold('lb_knee_chest', 'stretch', 2, 20, { side: 'each', holdRange: [20, 30], dose: '20–30 Sek., 2–3×' }),
      ],
    },
    2: {
      timesPerDay: '1–2×',
      aside: [],
      items: [
        reps('lb_cat_cow', 'mobil', 1, 8, { dose: '8–10 Wdh' }),
        hold('lb_childs_pose', 'stretch', 2, 30, { dose: '30 Sek., 2 Sätze' }),
        reps('lb_rotation_lying', 'mobil', 1, 8, { side: 'each', dose: '8 Wdh' }),
        repHold('lb_bridge_small', 'core', 2, 8, 2, { dose: '8–10 Wdh, 2 Sätze, 2 Sek. halten' }),
        repHold('lb_bird_dog_half', 'core', 1, 5, 5, { side: 'each', dose: '5 Wdh, 5 Sek. halten' }),
        hold('lb_hip_flexor', 'stretch', 1, 30, { side: 'each', dose: '30 Sek.' }),
        hold('lb_piriformis', 'stretch', 1, 30, { side: 'each', dose: '30 Sek.' }),
      ],
    },
    3: {
      timesPerDay: '1×',
      aside: [aside('lb_walk_fast', 'walk', 'Gehen zügig', '20–30 Min')],
      items: [
        // Pyramide 5-3-1 mit je 10 Sek. = 9 Halte
        repHold('lb_curl_up', 'core', 1, 9, 10, { releaseS: 0, dose: '10 Sek. halten, Pyramide 5-3-1' }),
        repHold('lb_side_plank_knee', 'core', 1, 3, 10, { side: 'each', dose: '10 Sek., 3 Wdh' }),
        repHold('lb_bird_dog_full', 'core', 1, 5, 8, { side: 'each', holdRange: [8, 10], dose: '8–10 Sek. halten, 5 Wdh' }),
        reps('lb_bridge_single', 'core', 1, 8, { side: 'each', dose: '8 Wdh' }),
        reps('lb_dead_bug', 'core', 1, 6, { side: 'each', dose: '6–8 Wdh' }),
      ],
    },
    // Phase 4: Phase-3-Block als Aufwärmer (warmupBlock) + 5 Min Mobilität täglich als Dauerroutine
    4: {
      timesPerDay: '1×',
      aside: [],
      items: [
        reps('lb_cat_cow', 'mobil', 1, 8, { dose: '8–10 Wdh' }),
        hold('lb_hip_flexor', 'stretch', 1, 30, { side: 'each', dose: '30 Sek.' }),
        reps('lb_rotation_lying', 'mobil', 1, 8, { side: 'each', dose: '8 Wdh' }),
      ],
    },
  },
  warmupBlock: { fromPhase: 4, sourcePhase: 3 },

  exerciseInfo: {
    lb_breathing: { name: 'Atmung in Stufenlagerung', hint: 'Rückenlage, Unterschenkel auf einem Stuhl, Knie 90°, tief in den Bauch atmen, lang ausatmen.' },
    lb_pelvic_tilt: { name: 'Beckenkippen', hint: 'Rückenlage, Knie angewinkelt, Becken langsam kippen.' },
    lb_knee_chest: { name: 'Knie zur Brust', hint: 'Rückenlage, ein Knie zur Brust ziehen.' },
    lb_cat_cow: { name: 'Katze-Kuh', hint: 'Vierfüßlerstand, langsam rund und leicht hohl, schmerzfreier Bereich.' },
    lb_childs_pose: { name: 'Kindshaltung', hint: 'Gesäß zu den Fersen, Arme lang.' },
    lb_rotation_lying: { name: 'Rotation liegend', hint: 'Knie angewinkelt zur Seite sinken lassen, Schultern am Boden.' },
    lb_bridge_small: { name: 'Gesäßbrücke (klein)', hint: 'Rückenlage, Becken bis zur Linie Schulter-Hüfte-Knie, 2 Sek. halten.' },
    lb_bird_dog_half: { name: 'Bird-Dog (nur Arm oder nur Bein)', hint: 'Vierfüßlerstand, Rücken neutral, 5 Sek. halten.' },
    lb_hip_flexor: { name: 'Hüftbeuger-Dehnung', hint: 'Halber Kniestand, Becken leicht nach vorn, kein Hohlkreuz.' },
    lb_piriformis: { name: 'Piriformis-Dehnung', hint: 'Rückenlage, Knöchel auf Gegenknie, Bein zur Brust.' },
    lb_curl_up: { name: 'Curl-up', hint: 'Rückenlage, ein Bein angewinkelt, Hände unter dem unteren Rücken, nur Kopf und Schultern leicht anheben.' },
    lb_side_plank_knee: { name: 'Seitstütz (Knie)', hint: 'Seitlage auf dem Unterarm, Knie am Boden, Hüfte anheben, gerade Linie.' },
    lb_bird_dog_full: { name: 'Bird-Dog (Arm und Gegenbein)', hint: 'Rücken neutral, 8–10 Sek. halten.' },
    lb_bridge_single: { name: 'Gesäßbrücke einbeinig', hint: 'Ein Bein gestreckt, Becken stabil.' },
    lb_dead_bug: { name: 'Dead Bug', hint: 'Rückenlage, Arme hoch, Knie 90°, Gegenarm und Gegenbein ablegen, unterer Rücken bleibt am Boden.' },
  },

  painRule: 'Grün 0–3, gelb 4–5 (Übung kleiner machen), rot über 5 oder Ziehen ins Bein (sofort abbrechen). Nach der Einheit darf es bis 2 Stunden leicht ziehen, am nächsten Morgen nicht schlimmer als vorher.',
  painRuleExtra: null,
  warnings: [
    'Taubheit im Schritt oder Bein, Kraftverlust in Bein oder Fuß, Probleme bei Blase oder Stuhlgang, Fieber, Schmerz in Ruhe nachts der nicht nachlässt, Schmerz unter dem Knie, keine Besserung nach 3–5 Tagen trotz Schonung → Arzt.',
  ],
  replaceLabels: { barbell_rows: 'Barbell Rows' },
}

// ─── 2. Nackenversteifung ────────────────────────────────────────────────────
// Lesart: „Kniebeuge mit Stange auf dem Nacken“ sperrt squat und squat_variation; front_squat bleibt
// (die Vorlage nennt Frontkniebeuge als Ersatz). „Rudern am Gerät“ ist die einzige unverändert genannte
// Rudervariante → barbell_rows wird durch cs_rows ersetzt (Gerät/Kabel).
// §0.2 Nr. 7: Phase 1–2 sind Langhantel- UND Landmine-Rudern gesperrt (vorgebeugt), Ersatz Rudern am Kabel/Gerät
const NECK_12_BLOCKED = ['squat', 'squat_variation', 'barbell_rows', 'landmine_row', 'db_ohp', 'push_press', 'dips']
const NECK_SQUATS = [...IDS.squat]
const NECK_ROWS = ['barbell_rows', 'landmine_row']
const NECK_BUILD = { pctOfFrozenTM: 0.75, weeklyStep: 0.05, startWeek: 3, short: 'Aufbau', note: 'Ab hier normaler Plan: +5 Prozentpunkte pro Woche bis 100 %.' }
const NECK_HEAD = { short: 'Kopf neutral', note: 'Kopf neutral, Blick nach unten vorn, kein Überstrecken im Nacken.' }
const NECK_PULL = { short: 'Stange vor dem Kopf', note: 'Nur ohne Zug im Nacken (Stange vor dem Kopf), sonst weglassen.' }

export const neck = {
  label: 'Nackenversteifung',
  shortLabel: 'Nacken',
  bodyPart: 'Nacken',
  sideMode: 'none',
  painLimit: 3,
  maxPhase: 4,
  phase4Weeks: 3,
  finishNeedsFullFactors: true,
  releaseInPhase1: true,
  phaseLabels: { 1: 'Akut', 2: 'Beweglichkeit', 3: 'Stabilisation', 4: 'Zurück ins Training' },
  dailyBlockStrict: true,

  phaseCriteria: {
    1: [{ id: 'nk1', text: 'Schmerz höchstens 3/10 und Kopfneigen nach vorn wieder möglich (auch eingeschränkt)' }],
    2: [{ id: 'nk2', text: 'Schmerz höchstens 2/10, Kopfneigen und Drehen frei' }],
    3: [{ id: 'nk3', text: 'Alltag schmerzfrei und Phase-3-Block locker, 2 schmerzarme Tage in Folge' }],
    4: [{ id: 'nk4', text: '3 Wochen ohne Beschwerden und alle Faktoren 100 % → Therapie beenden' }],
  },

  blocked: {
    1: NECK_12_BLOCKED,
    2: NECK_12_BLOCKED,
    3: ['push_press'],
    '4.1': ['push_press'], // Lesart: „Wie Phase 3“ — die Sperre aus Phase 3 bleibt
    '4.2': [],
    '4.3': [],
  },
  gkOverrides: {
    1: [
      { day: 1, order: 1, replaces: 'squat', use: 'front_squat' }, // Frontkniebeuge, 60 %
      { day: 2, order: 3, replaces: 'barbell_rows', use: 'cs_rows' },
    ],
    2: [
      { day: 1, order: 1, replaces: 'squat', use: 'front_squat' },
      { day: 2, order: 3, replaces: 'barbell_rows', use: 'cs_rows' },
    ],
  },
  loadRules: {
    1: {
      front_squat: { factor: 0.6, short: '60 %', note: 'Frontkniebeuge (Ersatz für die Kniebeuge), 60 %.' },
      deadlift: { factor: 0.6, ...NECK_HEAD, short: '60 %, Kopf neutral' },
      rdl: { factor: 0.6, ...NECK_HEAD, short: '60 %, Kopf neutral' },
      pull_ups: NECK_PULL,
      pulldowns: NECK_PULL,
      ...rule(IDS.lateral, { minRIR: 3, short: 'leicht, Schultern unten', note: 'Seitheben: leicht, Schultern unten.' }),
      face_pulls: { minRIR: 3, short: 'leicht', note: 'Face Pulls leicht.' },
      incline_db_press: { short: 'Kopf aufgelegt', note: 'Schrägbankdrücken mit Kopf aufgelegt.' },
    },
    2: {
      front_squat: { factor: 0.6, short: '60 %', note: 'Frontkniebeuge (Ersatz für die Kniebeuge), 60 %.' },
      deadlift: { factor: 0.6, ...NECK_HEAD, short: '60 %, Kopf neutral' },
      rdl: { factor: 0.6, ...NECK_HEAD, short: '60 %, Kopf neutral' },
      pull_ups: NECK_PULL,
      pulldowns: NECK_PULL,
      ...rule(IDS.lateral, { minRIR: 3, short: 'leicht, Schultern unten', note: 'Seitheben: leicht, Schultern unten.' }),
      face_pulls: { minRIR: 3, short: 'leicht', note: 'Face Pulls leicht.' },
      incline_db_press: { short: 'Kopf aufgelegt', note: 'Schrägbankdrücken mit Kopf aufgelegt.' },
    },
    3: {
      // §0.2 Nr. 6/7: Kniebeuge-Faktor für alle drei Kniebeugen; Langhantel- und Landmine-Rudern 70 %, Kopf neutral
      ...rule(NECK_SQUATS, { factor: 0.7, short: '70 %, Stange tief', note: 'Langhantel-Kniebeuge (niedrige Stange), Frontkniebeuge, Kniebeugen-Variante: 70 %.' }),
      ...rule(['deadlift', 'rdl'], { factor: 0.7, short: '70 %', note: 'Kreuzheben, RDL 70 %.' }),
      ...rule(NECK_ROWS, { factor: 0.7, short: '70 %, Kopf neutral', note: 'Langhantel- und Landmine-Rudern: 70 %, Kopf neutral.' }),
      db_ohp: { factor: 0.6, minRIR: 3, short: 'leicht, 60 %', note: 'KH-Schulterdrücken: leicht, 60 %.' },
    },
    '4.1': {
      // „Wie Phase 3, Faktor 60 % bei allen dort angepassten Gewichtsübungen“ (inkl. Rudern); Push Press bleibt gesperrt
      ...rule([...NECK_SQUATS, 'deadlift', 'rdl', ...NECK_ROWS], { factor: 0.6, short: '60 %', note: 'Wie Phase 3, Faktor 60 %.' }),
      db_ohp: { factor: 0.6, minRIR: 3, short: 'leicht, 60 %', note: 'KH-Schulterdrücken: leicht, 60 %.' }, // wie Phase 3 (RT2-K4)
    },
    '4.2': {
      ...rule([...NECK_SQUATS, 'deadlift', 'rdl'], { factor: 0.7, short: '70 %', note: 'Langhantel-Kniebeuge, Frontkniebeuge, Kniebeugen-Variante, Kreuzheben, RDL: 70 %.' }),
      db_ohp: { minRIR: 3, short: 'leicht', note: 'Schulterdrücken leicht.' },
    },
    '4.3': {
      // „Ab hier normaler Plan, höchstens +5 Prozentpunkte pro Woche“, Aufbau bis 100 % (§0.2 Nr. 15): ab Woche 3 75 %
      ...rule([...NECK_SQUATS, 'deadlift', 'rdl'], NECK_BUILD),
    },
  },
  ampelHints: ['Kein Überstrecken des Nackens bei Zug oder Druck, Kinn leicht eingezogen.'],
  phaseSetupNotes: {},
  setupNotes: {},

  dailyBlock: {
    1: {
      timesPerDay: '2–3×',
      aside: [
        aside('neck_heat', 'warm', 'Wärme', '15 Min · Wärmepflaster oder warme Dusche auf Nacken und Schultern'),
        aside('neck_walk', 'walk', 'Gehen', '10–20 Min · lockeres Tempo'),
      ],
      items: [
        repHold('neck_chin_tuck', 'core', 1, 10, 5, { dose: '10 Wdh, 5 Sek. halten' }),
        reps('neck_head_turn', 'mobil', 1, 8, { side: 'each', dose: '8 Wdh' }),
        reps('neck_shoulder_circles', 'mobil', 1, 10, { dose: '10 Wdh' }),
        repHold('neck_scap_back_down', 'core', 1, 10, 5, { dose: '10 Wdh, 5 Sek.' }),
      ],
    },
    2: {
      timesPerDay: '1–2×',
      aside: [],
      items: [
        hold('neck_side_bend', 'core', 2, 30, { side: 'each', dose: '30 Sek., 2 Sätze' }),
        hold('neck_levator', 'core', 2, 30, { side: 'each', dose: '30 Sek., 2 Sätze' }),
        hold('neck_head_forward', 'stretch', 2, 30, { dose: '30 Sek., 2 Sätze' }),
        hold('neck_chest_door', 'stretch', 2, 30, { side: 'each', dose: '30 Sek., 2 Sätze' }),
        // Lesart: „je Seite bei Thread the Needle“ — beide Seiten rechnen (längere Zeit)
        reps('neck_tspine_open', 'mobil', 1, 8, { side: 'each', dose: '8 Wdh' }),
        repHold('neck_chin_tuck_lying', 'core', 1, 10, 5, { dose: '10 Wdh, 5 Sek.' }),
      ],
    },
    3: {
      timesPerDay: '1×',
      rhythmDays: 2, // „täglich 1x oder jeden 2. Tag (Standard: jeden 2. Tag)“
      aside: [],
      items: [
        repHold('neck_head_lift', 'core', 2, 10, 10, { releaseS: 0, dose: '10 Sek. halten, 10 Wdh, 2 Sätze' }),
        // 4 Richtungen × 5 Wdh × 10 Sek.
        repHold('neck_isometric', 'core', 4, 5, 10, { releaseS: 0, effort: '3–4/10', dose: '10 Sek., 5 Wdh je Richtung (4 Richtungen)' }),
        reps('neck_wall_angels', 'core', 1, 10, { dose: '10 Wdh' }),
        reps('neck_band_row', 'core', 2, 15, { dose: '2 Sätze × 15' }),
        // 3 Positionen (Y, T, W) × 2 Sätze × 8
        reps('neck_ytw', 'core', 6, 8, { dose: '2 Sätze × 8 je Position' }),
      ],
    },
  },
  warmupBlock: { fromPhase: 4, sourcePhase: 3 },

  exerciseInfo: {
    neck_chin_tuck: { name: 'Kinn-Einzug (Chin Tuck)', hint: 'Aufrecht, Kinn waagerecht nach hinten schieben, Blick geradeaus.' },
    neck_head_turn: { name: 'Kopfdrehen', hint: 'Langsam nach rechts und links drehen, nur bis zum ersten Ziehen.' },
    neck_shoulder_circles: { name: 'Schulterkreisen', hint: 'Schultern langsam nach hinten kreisen.' },
    neck_scap_back_down: { name: 'Schulterblätter zurück-unten', hint: 'Schulterblätter sanft nach hinten und unten, nicht zusammenpressen.' },
    neck_side_bend: { name: 'Seitneigung (oberer Trapezius)', hint: 'Ohr Richtung Schulter, Gegenschulter aktiv nach unten, Hand leicht auflegen.' },
    neck_levator: { name: 'Levator-Dehnung', hint: 'Kopf 45° zur Seite drehen, Kinn Richtung Achsel neigen.' },
    neck_head_forward: { name: 'Kopfneigen nach vorn', hint: 'Kinn Richtung Brust sinken lassen, Hände im Nacken falten, nur Eigengewicht.' },
    neck_chest_door: { name: 'Brustdehnung Türrahmen', hint: 'Unterarm am Rahmen, Ellenbogen auf Schulterhöhe, Körper vorschieben.' },
    neck_tspine_open: { name: 'Brustwirbelsäule öffnen', hint: 'Handtuchrolle quer unter den oberen Rücken oder Thread the Needle.' },
    neck_chin_tuck_lying: { name: 'Chin Tuck liegend', hint: 'Rückenlage, Kinn einziehen, Hinterkopf drückt leicht in die Unterlage.' },
    neck_head_lift: { name: 'Kopfheben mit Kinn-Einzug', hint: 'Rückenlage, Kinn einziehen, Kopf 1–2 cm anheben.' },
    neck_isometric: { name: 'Isometrik Nacken', hint: 'Hand an Stirn, Schläfe links, Schläfe rechts, Hinterkopf, dagegen drücken, Kraft 3–4/10.' },
    neck_wall_angels: { name: 'Wall Angels', hint: 'Rücken an der Wand, Arme als „W“ nach oben schieben, Kontakt halten.' },
    neck_band_row: { name: 'Band-Rudern oder Face Pulls leicht', hint: 'Schulterblätter nach hinten-unten, Nacken lang.' },
    neck_ytw: { name: 'Y/T/W in Bauchlage (ohne Gewicht)', hint: 'Schrägbank, Daumen oben, Y schräg vorn oben, T seitlich, W Ellenbogen gebeugt.' },
  },

  painRule: null,
  painRuleExtra: 'Kein Schwindel, kein Kribbeln und keine Ausstrahlung in den Arm. Sonst abbrechen.',
  warnings: [
    'Nackensteifigkeit mit Fieber, starke Kopfschmerzen, Übelkeit oder Lichtempfindlichkeit, Taubheit, Kribbeln oder Kraftverlust in Arm oder Hand, Schwindel, Sehstörung, Sprech- oder Schluckprobleme, Schmerz nach Sturz oder Ruck, starker Nachtschmerz, keine Besserung nach 2–3 Wochen → Arzt.',
  ],
  replaceLabels: { squat: 'Squat', barbell_rows: 'Barbell Rows' },
}

// ─── 4. Infraspinatus ────────────────────────────────────────────────────────
const IFS_BENCH = { factor: 0.7, short: '70 %, mittlerer Griff', note: 'Mittlere Griffbreite, 70 %, nicht tief ablassen.' }
const IFS_P2_BENCH = { factor: 0.8, short: '80 %', note: 'Bankdrücken, Schrägbankdrücken: 80 %.' }
const IFS_GRIP = { factor: 0.7, short: 'neutraler Griff, 70 %', note: 'Neutraler Griff, 70 %.' }

export const infraspinatus = {
  label: 'Infraspinatus',
  shortLabel: 'Infraspinatus',
  bodyPart: 'Schulter',
  sideMode: 'lrb',
  sideDefault: 'right', // Vorbelegung rechts (Entscheidung Fabian 11.12.2026), Pflichtauswahl bleibt
  painLimit: 3,
  maxPhase: 4,
  phase4Weeks: 3,
  finishNeedsFullFactors: true,
  releaseInPhase1: true,
  phaseLabels: { 1: 'Beruhigen', 2: 'Aufbauen', 3: 'Belastbarkeit', 4: 'Zurück ins Training' },
  dailyBlockStrict: true,

  phaseCriteria: {
    1: [{ id: 'if1', text: 'Isometrische Außenrotation schmerzfrei (höchstens 2/10) und kein Ruheschmerz' }],
    2: [{ id: 'if2', text: 'Band-Außenrotation und Seitlage-Außenrotation schmerzfrei, Alltag schmerzfrei' }],
    3: [{ id: 'if3', text: 'Phase-3-Block 2 Wochen ohne Nachreaktion am nächsten Morgen' }],
    4: [{ id: 'if4', text: '3 Wochen ohne Beschwerden und alle Faktoren 100 % → Therapie beenden' }],
  },

  blocked: {
    1: ['db_ohp', 'push_press', 'dips', 'oh_triceps_extension'],
    2: ['push_press', 'dips'],
    3: [],
    4: [],
  },
  gkOverrides: {
    // Phase 2: „Schulterdrücken: durch Landmine-Press ersetzen, leicht“
    2: [{ day: 1, order: 5, replaces: 'db_ohp', use: 'landmine_press' }],
  },
  loadRules: {
    1: {
      ...rule([...IDS.bench, 'incline_db_press'], IFS_BENCH),
      pull_ups: IFS_GRIP,
      pulldowns: IFS_GRIP,
      // Lesart: „Rudern“ gilt für alle Ruder-Varianten
      ...rule(IDS.rows, { minRIR: 3, short: 'leicht, Ellenbogen vor Rumpf', note: 'Rudern: Ellenbogen nicht hinter den Rumpf, leicht.' }),
      ...rule(IDS.lateral, { setGoal: 2, repsPerSet: 15, short: 'unter Schulterhöhe', note: 'Seitheben: unter Schulterhöhe, 2 Sätze × 15.' }),
      face_pulls: { minRIR: 3, short: 'leicht, RIR ≥ 3', note: 'Face Pulls: leicht, RIR mindestens 3.' },
      deadlift: { short: 'Doppelobergriff', note: 'Kreuzheben und RDL: Doppelobergriff.' },
      rdl: { short: 'Doppelobergriff', note: 'Kreuzheben und RDL: Doppelobergriff.' },
      squat: { short: 'Griff breiter', note: 'Kniebeuge (Langhantel, Griff breiter).' },
    },
    2: {
      ...rule([...IDS.bench, 'incline_db_press'], IFS_P2_BENCH),
      landmine_press: { minRIR: 3, short: 'Landmine-Press, leicht', note: 'Schulterdrücken: durch Landmine-Press ersetzen, leicht.' },
    },
    3: {
      dips: { factor: 0, short: 'Körpergewicht, kurzer Weg', note: 'Dips: Körpergewicht, verkürzter Weg.' },
      db_ohp: { factor: 0.7, short: '70 %', note: 'Schulterdrücken (Kurzhantel): 70 %.' },
    },
    4: {
      // §0.2 Nr. 15: +5 Prozentpunkte je Woche ab dem Faktor aus Phase 3 (70 % → 75 %), bis alle Faktoren 100 % sind.
      // §0.2 Nr. 9: Dips ohne Zusatzgewicht bis zur Woche, in der alle Faktoren der Therapie 100 % erreichen; kein „verkürzter Weg“ mehr
      db_ohp: { pctOfFrozenTM: 0.75, weeklyStep: 0.05, short: 'Aufbau' },
      dips: { pctOfFrozenTM: 0, freeFromWeek: rampFullWeek(0.75, 0.05), short: 'Körpergewicht' },
    },
  },
  ampelHints: [],
  phaseSetupNotes: {},
  setupNotes: {},

  dailyBlock: {
    1: {
      timesPerDay: '1×',
      aside: [aside('ifs_heat', 'warm', 'Wärme', '10–15 Min vor den Übungen')],
      items: [
        hold('ifs_iso_er', 'core', 4, 20, { side: 'affected', effort: '3–5/10', dedupeKey: 'iso_er', dose: '4 Sätze × 20 Sek.' }),
        hold('ifs_pendulum', 'mobil', 1, 60, { side: 'affected', holdRange: [60, 120], dedupeKey: 'pendulum', dose: '1–2 Min' }),
        hold('ifs_cross_body', 'stretch', 2, 30, { side: 'affected', dose: '30 Sek., 2 Sätze' }),
        hold('ifs_trigger_ball', 'mobil', 1, 60, { side: 'affected', holdRange: [60, 120], dose: '1–2 Min' }),
      ],
    },
    2: {
      timesPerDay: '1×',
      aside: [],
      items: [
        hold('ifs_iso_er', 'core', 4, 30, { side: 'affected', effort: '3–5/10', dedupeKey: 'iso_er', dose: '4 Sätze × 30 Sek.' }),
        repHold('ifs_scap_setting', 'core', 1, 10, 5, { dose: '10 Wdh, 5 Sek.' }),
        hold('ifs_sleeper', 'stretch', 2, 30, { side: 'affected', dose: '30 Sek., 2 Sätze · optional, nur bei Beweglichkeitsdefizit' }),
      ],
    },
  },
  // Phase 2 und 3: jeden 2. Tag, 48 h Intervall. Phase 3 „statt Tagesblock; Aufwärmen vor dem Training“.
  loadBlock: {
    fromPhase: 2,
    toPhase: 3,
    intervalHours: 48,
    itemsByPhase: {
      2: [
        { id: 'ifs_band_er', sets: 3, reps: [12, 15], tempo: '2 Sek. raus, 3 Sek. zurück', side: 'affected' },
        { id: 'ifs_sidelying_er', sets: 3, reps: [12, 12], tempo: '3 Sek. ablassen', side: 'affected', weight: true, startKg: 1, stepKg: 0.5, painLimitStepDays: 7 },
      ],
      3: [
        { id: 'ifs_band_er_strong', sets: 3, reps: [12, 12], side: 'affected' },
        { id: 'ifs_sidelying_er', sets: 3, reps: [12, 12], side: 'affected', weight: true, stepKg: 0.5, painLimitStepDays: 7 }, // Vorlage nennt für Phase 3 kein Startgewicht: das Gewicht läuft aus Phase 2 weiter
        { id: 'ifs_ytw', sets: 2, reps: [8, 10], note: 'je Position · anfangs ohne Gewicht' }, // Vorlage 4.3: „2 Sätze x 8–10 je Position“
        { id: 'ifs_face_pulls', sets: 3, reps: [15, 15], note: 'Lat-Turm, RIR mindestens 3' },
      ],
    },
  },

  exerciseInfo: {
    ifs_iso_er: { name: 'Isometrische Außenrotation', hint: 'Seitlich im Türrahmen, Ellenbogen 90° am Körper, Handrücken gegen den Rahmen drücken, nichts bewegt sich, Kraft 3–5/10.' },
    ifs_pendulum: { name: 'Pendeln', hint: 'Vorbeugen, Arm hängt locker, Körper schwingt ihn in kleinen Kreisen.' },
    ifs_cross_body: { name: 'Quer-Dehnung (Cross-Body)', hint: 'Arm quer vor die Brust, mit der anderen Hand sanft heranziehen, Schulter unten.' },
    ifs_trigger_ball: { name: 'Triggerpunkt-Ball', hint: 'Ball zwischen Wand und Schulterblatt, langsam rollen, bei Druckpunkt 20–30 Sek. halten.' },
    ifs_scap_setting: { name: 'Schulterblätter setzen', hint: 'Aufrecht, Schulterblätter sanft nach hinten und unten.' },
    ifs_sleeper: { name: 'Schlafdehnung (Sleeper Stretch)', hint: 'Seitlage, Arm 90°, mit der Gegenhand Unterarm sanft Richtung Boden, nur bei Beweglichkeitsdefizit (optional).' },
  },
  loadExerciseInfo: {
    ifs_band_er: { name: 'Band-Außenrotation', hint: 'Band auf Ellenbogenhöhe, Handtuch zwischen Ellenbogen und Rippen, 2 Sek. raus, 3 Sek. zurück.' },
    ifs_sidelying_er: { name: 'Seitlage-Außenrotation (Kurzhantel)', hint: 'Seitlage, Ellenbogen auf der Hüfte, Unterarm hebt zur Decke, 1–2 kg, 3 Sek. ablassen.' },
    ifs_band_er_strong: { name: 'Band-Außenrotation (stärker)', hint: 'Stärkeres Band oder weiter weg vom Anker.' },
    ifs_ytw: { name: 'Y/T/W in Bauchlage', hint: 'Schrägbank, anfangs ohne Gewicht.' },
    ifs_face_pulls: { name: 'Face Pulls leicht', hint: 'Lat-Turm, RIR mindestens 3.' },
  },

  painRule: null,
  painRuleExtra: 'Isometrie: Schmerz darf von Satz zu Satz nicht zunehmen, sonst Kraft senken.',
  warnings: [
    'Plötzliche Kraftlosigkeit, der Arm lässt sich nicht mehr anheben oder nach außen drehen, Nachtschmerz oder Ruheschmerz der nicht nachlässt, Taubheit oder Kribbeln im Arm, Schulterschmerz mit Brustdruck oder Atemnot (sofort abklären), keine Besserung nach 3–4 Wochen → Arzt.',
  ],
  replaceLabels: { db_ohp: 'DB OHP' },
}

// ─── 5. Ellenbogen (Tennisarm) ───────────────────────────────────────────────
// Lesart: „Klimmzüge im Obergriff“ sperrt pull_ups in Phase 1 ganz; „SZ-Curls im Obergriff“ sperrt bizep_curls
// (Ersatz: Hammer-Curls). „Reverse-Curl“ hat keine Seed-ID.
const TE_STRAPS_70 = { factor: 0.7, short: 'Straps, 70 %', note: 'Nur mit Zughilfen (Straps), 70 %, Doppelobergriff oder Wechselgriff mit Straps.' }
const TE_STRAPS_80 = { factor: 0.8, short: 'Straps, 80 %', note: 'Zughilfen, 80 %.' }

export const tennisElbow = {
  label: 'Ellenbogen (Tennisarm)',
  shortLabel: 'Tennisarm',
  bodyPart: 'Ellenbogen',
  sideMode: 'lrb',
  sideDefault: 'right',
  painLimit: 3,
  maxPhase: 4,
  phase4Weeks: 3,
  finishNeedsFullFactors: true,
  releaseInPhase1: true,
  phaseLabels: { 1: 'Beruhigen', 2: 'Aufbauen', 3: 'Belastbarkeit', 4: 'Zurück ins Training' },
  dailyBlockStrict: true,

  phaseCriteria: {
    1: [{ id: 'te1', text: 'Isometrische Streckung schmerzfrei (höchstens 2/10), Alltagsgriff höchstens 3/10' }],
    2: [{ id: 'te2', text: 'Exzentrische Handgelenkstreckung 3 x 15 schmerzfrei, Alltag schmerzfrei' }],
    3: [{ id: 'te3', text: 'Phase-3-Block 2 Wochen ohne Nachreaktion am nächsten Morgen' }],
    4: [{ id: 'te4', text: '3 Wochen ohne Beschwerden und alle Faktoren 100 % → Therapie beenden' }],
  },

  blocked: {
    1: ['pull_ups', 'bizep_curls', 'hanging_leg_raise'],
    2: [],
    3: [],
    4: [],
  },
  gkOverrides: {
    1: [
      { day: 2, order: 3, replaces: 'barbell_rows', use: 'landmine_row' }, // „neutral (Landmine) oder am Gerät“
      { day: 1, order: 7, replaces: 'bizep_curls', use: 'hammer_curls' }, // „nur Hammer-Curls (neutral), leicht“
    ],
    2: [{ day: 1, order: 7, replaces: 'bizep_curls', use: 'hammer_curls' }], // „Hammer-Curls 2 Sätze x 12“
  },
  loadRules: {
    1: {
      deadlift: TE_STRAPS_70,
      rdl: TE_STRAPS_70,
      landmine_row: { factor: 0.7, short: 'neutral, 70 %', note: 'Rudern: neutral (Landmine) oder am Gerät, 70 %.' },
      cs_rows: { factor: 0.7, short: 'am Gerät, 70 %', note: 'Rudern: neutral (Landmine) oder am Gerät, 70 %.' },
      pulldowns: { short: 'neutraler Griff', note: 'Pulldown: neutraler Griff.' },
      bulgarian_split_squat: { short: 'Zughilfen', note: 'Bulgarian Split Squat: Zughilfen.' },
      face_pulls: { short: 'Seil, locker greifen', note: 'Face Pulls: Seil, locker greifen.' },
      hammer_curls: { minRIR: 3, short: 'Hammer-Curls, leicht', note: 'Curls: nur Hammer-Curls (neutral), leicht.' },
      cable_crunch: { short: 'Griff locker', note: 'Kabel-Crunch (Seilgriff locker).' },
    },
    2: {
      deadlift: TE_STRAPS_80,
      rdl: TE_STRAPS_80,
      pull_ups: { factor: 0, short: 'neutraler Griff, Körpergewicht', note: 'Klimmzüge: neutraler Griff, Körpergewicht.' },
      ...rule(IDS.rows, { factor: 0.8, short: '80 %', note: 'Rudern: 80 %.' }),
      hammer_curls: { setGoal: 2, repsPerSet: 12, short: 'Hammer-Curls 2 × 12', note: 'Hammer-Curls 2 Sätze × 12.' },
    },
    3: {
      // §0.2 Nr. 15: „schwere Sätze“ = alle Arbeitssätze, Aufwärmsätze ohne
      deadlift: { short: 'Straps bei allen Arbeitssätzen', note: 'Zughilfen bei allen Arbeitssätzen, Aufwärmsätze ohne.' },
      rdl: { short: 'Straps bei allen Arbeitssätzen', note: 'Zughilfen bei allen Arbeitssätzen, Aufwärmsätze ohne.' },
      pull_ups: { factor: 0, short: 'Obergriff, ohne Zusatzgewicht', note: 'Klimmzüge Obergriff ohne Zusatzgewicht.' },
      bizep_curls: { factor: 0.5, short: '50 %', note: 'Curls: Gewicht 50 %.' },
    },
    4: {
      // §0.2 Nr. 15: +5 Prozentpunkte je Woche ab dem Faktor aus Phase 3 (Curls 50 % → 55 %), Zughilfen schrittweise weglassen
      // (nur Hinweis, keine Zahl); §0.2 Nr. 9: Klimmzüge ohne Zusatzgewicht bis zur Woche, in der alle Faktoren 100 % erreichen
      deadlift: { short: 'Straps schrittweise weglassen', note: 'Zughilfen schrittweise weglassen (Aufwärmsätze zuerst).' },
      rdl: { short: 'Straps schrittweise weglassen', note: 'Zughilfen schrittweise weglassen (Aufwärmsätze zuerst).' },
      pull_ups: { pctOfFrozenTM: 0, freeFromWeek: rampFullWeek(0.55, 0.05), short: 'Obergriff, ohne Zusatzgewicht' },
      bizep_curls: { pctOfFrozenTM: 0.55, weeklyStep: 0.05, short: 'Aufbau' },
    },
  },
  ampelHints: ['Griff locker halten, nicht verkrampft zudrücken. Bei Schmerz außen am Ellenbogen sofort Zughilfen nehmen.'],
  phaseSetupNotes: {},
  setupNotes: {},

  dailyBlock: {
    1: {
      timesPerDay: '1×',
      aside: [aside('te_cool_heat', 'cool', 'Kühlen oder Wärme', '10–15 Min · nach Belieben')],
      items: [
        hold('te_iso_wrist', 'core', 5, 30, { side: 'affected', holdRange: [30, 45], effort: '4–6/10', dose: '5 Sätze × 30–45 Sek.' }),
        hold('te_stretch_ext', 'stretch', 3, 30, { side: 'affected', dose: '30 Sek., 3 Sätze' }),
      ],
    },
    2: {
      timesPerDay: '1×',
      aside: [],
      items: [
        hold('te_stretch_ext', 'stretch', 3, 30, { side: 'affected', dose: '30 Sek., 3 Sätze' }),
        repHold('te_towel_press', 'core', 3, 10, 5, { side: 'affected', dose: '3 Sätze × 10, 5 Sek.' }),
      ],
    },
  },
  loadBlock: {
    fromPhase: 2,
    toPhase: 3,
    intervalHours: 48,
    itemsByPhase: {
      2: [
        { id: 'te_ecc_wrist', sets: 3, reps: [15, 15], tempo: '3–4 Sek. absenken', side: 'affected', weight: true, startKg: 1, stepKg: 0.5, painLimitStepDays: 7 },
        { id: 'te_hammer_rotation', sets: 2, reps: [15, 15], side: 'affected' },
      ],
      3: [
        { id: 'te_ecc_wrist', sets: 3, reps: [12, 12], tempo: '4 Sek. ablassen', side: 'affected', weight: true, startKg: 2, stepKg: 0.5, painLimitStepDays: 7 },
        { id: 'te_sup_pron', sets: 2, reps: [12, 12], side: 'affected' },
        { id: 'te_hammer_hold', sets: 3, holdS: 30, side: 'affected' },
        { id: 'te_reverse_curl', sets: 2, reps: [12, 12], side: 'both', note: 'nur mit schmerzfreiem Griff' },
      ],
    },
  },

  exerciseInfo: {
    te_iso_wrist: { name: 'Isometrische Handgelenkstreckung', hint: 'Unterarm auf Tisch, Handfläche nach unten, Handgelenk leicht gestreckt, mit der anderen Hand von oben dagegen drücken, Kraft 4–6/10.' },
    te_stretch_ext: { name: 'Dehnung Handgelenkstrecker', hint: 'Arm gestreckt, Handrücken nach unten beugen (Faust), mit der anderen Hand sanft ziehen.' },
    te_towel_press: { name: 'Handtuch drücken', hint: 'Handtuchrolle, Kraft langsam aufbauen.' },
  },
  loadExerciseInfo: {
    te_ecc_wrist: { name: 'Exzentrische Handgelenkstreckung (Kurzhantel)', hint: 'Unterarm auf Tisch, Handfläche nach unten, mit der anderen Hand hochhelfen, nur der betroffene Arm senkt in 3–4 Sek. ab, Start 1–2 kg.' },
    te_hammer_rotation: { name: 'Handgelenk-Rotation mit Hammer', hint: 'Hammer am Stielende, Unterarm drehen.' },
    te_sup_pron: { name: 'Supination/Pronation mit Hantel', hint: 'Kurzhantel am Ende halten, langsam drehen.' },
    te_hammer_hold: { name: 'Halten im Hammergriff', hint: 'Kurzhantel neutral halten.' },
    te_reverse_curl: { name: 'Reverse-Curl leicht', hint: 'SZ-Stange, nur mit schmerzfreiem Griff.' },
  },

  painRule: null,
  painRuleExtra: 'Morgensteifigkeit am Ellenbogen darf nicht zunehmen.',
  warnings: [
    'Schwellung, Rötung oder Überwärmung am Ellenbogen, Taubheit oder Kribbeln in Klein- oder Ringfinger, Kraftverlust im Handgelenk, Nachtschmerz der nicht nachlässt, keine Besserung nach 6 Wochen → Arzt.',
  ],
  replaceLabels: { barbell_rows: 'Barbell Rows', bizep_curls: 'SZ-Curls' },
}

for (const proto of [lowerBack, neck, infraspinatus, tennisElbow]) bareNotes(proto)
