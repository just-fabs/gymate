/**
 * Ausführungspläne für alle Übungen.
 * - primary/secondary: Muskel-Regionen für die Anatomiefigur (AnatomyFigure.jsx)
 * - pattern (+ barFront): Bewegungsmuster für die Animation (MovementLoop.jsx)
 * - videoId: kuratiertes Kurz-Tutorial (<4 min) auf YouTube, per Klick geladen
 * - search: Suchbegriff für den "Auf YouTube ansehen"-Button
 * - link: optionale Anleitungsseite (öffnet in neuem Tab)
 */

export const MUSCLE_LABELS = {
  quads: 'Quadrizeps',
  glutes: 'Gesäß',
  hamstrings: 'Beinbeuger',
  calves: 'Waden',
  chest: 'Brust',
  triceps: 'Trizeps',
  biceps: 'Bizeps',
  forearms: 'Unterarme',
  shoulders_front: 'Vordere Schulter',
  shoulders_side: 'Seitliche Schulter',
  rear_delts: 'Hintere Schulter',
  traps: 'Trapez',
  lats: 'Latissimus',
  lower_back: 'Unterer Rücken',
  abs: 'Bauch',
  obliques: 'Schräger Bauch',
}

export const EXERCISE_GUIDES = {
  squat: {
    primary: ['quads', 'glutes'],
    secondary: ['lower_back', 'abs'],
    pattern: 'squat',
    steps: [
      'Stange auf dem oberen Rücken, Griff fest',
      'Schulterbreiter Stand, Zehen leicht auswärts',
      'Kontrolliert tief beugen, Hüfte unter Knie',
      'Über die Ferse kraftvoll aufstehen',
    ],
    tips: [
      'Knie folgen der Fußrichtung, kein Einknicken',
      'Rumpf fest: einatmen, Druck halten, oben ausatmen',
      'Blick neutral nach vorn, Brust raus',
    ],
    search: 'Barbell Back Squat Ausführung Technik',
    videoId: 'aOzrA4FgnM0',
  },
  front_squat: {
    primary: ['quads'],
    secondary: ['abs', 'glutes'],
    pattern: 'squat',
    barFront: true,
    steps: [
      'Stange auf vorderen Schultern, Ellbogen hoch',
      'Schulterbreiter Stand, Zehen leicht auswärts',
      'Aufrecht tief in die Hocke, Hüfte unter Knie',
      'Über die Ferse kraftvoll aufstehen',
    ],
    tips: [
      'Ellbogen fallen nicht — Brust bleibt stolz',
      'Knie folgen der Fußrichtung, kein Einknicken',
      'Rumpf fest: einatmen, Druck halten, oben ausatmen',
    ],
    search: 'Front Squat Ausführung Technik',
    videoId: 'nmUof3vszxM',
  },
  squat_variation: {
    primary: ['quads', 'glutes'],
    secondary: ['lower_back', 'abs'],
    pattern: 'squat',
    steps: [
      'Stange auf dem oberen Rücken, Griff fest',
      'Schulterbreiter Stand, Zehen leicht auswärts',
      'Kontrolliert tief beugen, Tempo konstant',
      'Über die Ferse aufstehen, direkt weiter',
    ],
    tips: [
      'Bei hohen Wiederholungen Atmung takten',
      'Technik bleibt bis zur letzten Wiederholung sauber',
      'Knie folgen der Fußrichtung',
    ],
    search: 'Squat Ausführung Technik hohe Wiederholungen',
    videoId: 'aOzrA4FgnM0',
  },
  bench_press: {
    primary: ['chest', 'triceps'],
    secondary: ['shoulders_front'],
    pattern: 'bench',
    steps: [
      'Schulterblätter zusammen, leichte Brücke',
      'Füße fest am Boden, Griff knapp über schulterbreit',
      'Stange kontrolliert zur unteren Brust',
      'Explosiv nach oben drücken',
    ],
    tips: [
      'Ellbogen ca. 45° zum Körper, nicht ausgestellt',
      'Po bleibt auf der Bank',
      'Handgelenke gerade, Stange über dem Ellbogen',
    ],
    search: 'Bankdrücken Ausführung Technik',
    videoId: 'lWFknlOTbyM',
  },
  close_grip_bench: {
    primary: ['triceps', 'chest'],
    secondary: ['shoulders_front'],
    pattern: 'bench',
    steps: [
      'Griff etwa schulterbreit, Handgelenke gerade',
      'Schulterblätter zusammen, Füße fest',
      'Stange eng am Körper zur unteren Brust',
      'Mit Trizeps-Power nach oben drücken',
    ],
    tips: [
      'Ellbogen dicht am Körper führen',
      'Nicht zu eng greifen — Handgelenke schonen',
      'Kontrolliert ablassen, kein Abprallen',
    ],
    search: 'Close Grip Bench Press Ausführung',
    videoId: 'UYJsFzqdgK4',
  },
  db_bench: {
    primary: ['chest'],
    secondary: ['triceps', 'shoulders_front'],
    pattern: 'bench',
    steps: [
      'Kurzhanteln über der Brust, Handflächen vor',
      'Schulterblätter zusammen, Füße fest',
      'Weit und kontrolliert ablassen',
      'Nach oben drücken, Hanteln leicht zusammen',
    ],
    tips: [
      'Gleichmäßige Bahn — Hanteln nicht wackeln lassen',
      'Volle Dehnung unten nutzen',
      'Handgelenke neutral halten',
    ],
    search: 'Kurzhantel Bankdrücken Ausführung',
    videoId: 'VmB1G1K7v94',
  },
  deadlift: {
    primary: ['glutes', 'hamstrings', 'lower_back'],
    secondary: ['traps', 'forearms', 'quads'],
    pattern: 'hinge',
    steps: [
      'Stange über Mittelfuß, Schienbein nah',
      'Rücken lang und fest, Spannung aufbauen',
      'Stange am Körper entlang hochziehen',
      'Hüfte strecken — oben nicht überstrecken',
    ],
    tips: [
      'Erst Spannung, dann ziehen — nie reißen',
      'Rücken neutral, niemals einrunden',
      'Stange bleibt in Körperkontakt',
    ],
    search: 'Kreuzheben Ausführung Technik',
    videoId: '-4qRntuXBSc',
  },
  rdl: {
    primary: ['hamstrings', 'glutes'],
    secondary: ['lower_back'],
    pattern: 'hinge',
    steps: [
      'Stange in der Hüfte starten, Knie leicht gebeugt',
      'Hüfte nach hinten schieben, Rücken lang',
      'Bis zur Dehnung im Beinbeuger ablassen',
      'Hüfte nach vorn — Gesäß anspannen',
    ],
    tips: [
      'Bewegung kommt aus der Hüfte, nicht aus dem Knie',
      'Stange dicht am Bein führen',
      'Dehnung spüren, nicht erzwingen',
    ],
    search: 'Romanian Deadlift Ausführung Technik',
    videoId: '3VXmecChYYM',
  },
  push_press: {
    primary: ['shoulders_front', 'shoulders_side', 'triceps'],
    secondary: ['quads', 'abs'],
    pattern: 'press',
    steps: [
      'Stange auf den vorderen Schultern',
      'Kurzer, flacher Dip aus den Beinen',
      'Explosiv über den Kopf drücken',
      'Ellbogen ganz strecken, dann kontrolliert ab',
    ],
    tips: [
      'Dip kurz halten — kein tiefes Beugen',
      'Kopf leicht zurück, Stange in gerader Bahn',
      'Rumpf fest — kein Hohlkreuz oben',
    ],
    search: 'Push Press Ausführung Technik',
    videoId: 'gFmV302JErc',
  },
  db_ohp: {
    primary: ['shoulders_front', 'shoulders_side'],
    secondary: ['triceps'],
    pattern: 'press',
    steps: [
      'Kurzhanteln auf Schulterhöhe, Ellbogen vor',
      'Rumpf fest, Blick geradeaus',
      'Kontrolliert über den Kopf drücken',
      'Langsam zurück auf Schulterhöhe',
    ],
    tips: [
      'Kein Schwung aus dem Rücken',
      'Hanteln oben leicht zusammenführen',
      'Unterarme senkrecht unter den Hanteln',
    ],
    search: 'Kurzhantel Schulterdrücken Ausführung',
    videoId: 'rO_iEImwHyo',
  },
  barbell_rows: {
    primary: ['lats', 'traps'],
    secondary: ['biceps', 'rear_delts', 'lower_back'],
    pattern: 'row',
    steps: [
      'Oberkörper ca. 45° vorgebeugt, Rücken lang',
      'Stange hängt unter den Schultern',
      'Zum Bauch ziehen, Ellbogen nah am Körper',
      'Kontrolliert ablassen, Spannung halten',
    ],
    tips: [
      'Kein Schwung aus dem Oberkörper',
      'Schulterblätter aktiv zusammenziehen',
      'Winkel bleibt konstant über den ganzen Satz',
    ],
    search: 'Barbell Row Langhantelrudern Ausführung',
    videoId: 'FWJR5Ve8bnQ',
  },
  cs_rows: {
    primary: ['lats', 'traps'],
    secondary: ['biceps', 'rear_delts'],
    pattern: 'row',
    steps: [
      'Brust fest auf dem Polster ablegen',
      'Arme lang, Schultern hängen lassen',
      'Ellbogen nach hinten-oben ziehen',
      'Langsam ablassen, volle Streckung',
    ],
    tips: [
      'Brust bleibt am Polster — kein Aufbäumen',
      'Zug aus dem Rücken, nicht aus dem Arm',
      'Am Ende kurz die Schulterblätter zusammendrücken',
    ],
    search: 'Chest Supported Row Ausführung',
    videoId: 'vmX58YYK3-8',
  },
  pulldowns: {
    primary: ['lats'],
    secondary: ['biceps', 'rear_delts'],
    pattern: 'pulldown',
    steps: [
      'Griff etwas breiter als schulterbreit',
      'Oberkörper minimal zurücklehnen',
      'Stange zur oberen Brust ziehen',
      'Langsam nach oben, volle Streckung',
    ],
    tips: [
      'Nicht hinter den Nacken ziehen',
      'Ellbogen nach unten führen, nicht nach hinten',
      'Schultern tief — nicht zu den Ohren',
    ],
    search: 'Lat Pulldown Latzug Ausführung',
    videoId: '43hWj8mfYGY',
  },
  trizeps_pushdowns: {
    primary: ['triceps'],
    secondary: [],
    pattern: 'pushdown',
    steps: [
      'Ellbogen fest am Körper fixieren',
      'Griff auf Brusthöhe starten',
      'Nach unten strecken bis die Arme lang sind',
      'Kontrolliert zurück, Ellbogen bleiben still',
    ],
    tips: [
      'Nur der Unterarm bewegt sich',
      'Oberkörper ruhig, kein Nachdrücken',
      'Am tiefsten Punkt kurz anspannen',
    ],
    search: 'Trizeps Pushdown Ausführung',
    videoId: '-zLyUAo1gMw',
  },
  oh_triceps_extension: {
    primary: ['triceps'],
    secondary: [],
    pattern: 'ohext',
    steps: [
      'Gewicht über dem Kopf, Ellbogen zeigen nach vorn',
      'Unterarme langsam hinter den Kopf ablassen',
      'Tiefe Dehnung im Trizeps zulassen',
      'Kraftvoll nach oben strecken',
    ],
    tips: [
      'Ellbogen bleiben eng und still',
      'Rumpf fest — kein Hohlkreuz',
      'Volle Dehnung nutzen, halbe Wiederholungen vermeiden',
    ],
    search: 'Overhead Triceps Extension Ausführung',
    videoId: '-Vyt2QdsR7E',
  },
  face_pulls: {
    primary: ['rear_delts', 'traps'],
    secondary: [],
    pattern: 'facepull',
    steps: [
      'Seil auf Gesichtshöhe einstellen',
      'Arme lang, Schultern tief starten',
      'Zum Gesicht ziehen, Ellbogen hoch und weit',
      'Hände am Ende neben die Ohren drehen',
    ],
    tips: [
      'Außenrotation am Ende — Daumen zeigen nach hinten',
      'Leichtes Gewicht, saubere Kontrolle',
      'Kein Zurücklehnen beim Zug',
    ],
    search: 'Face Pulls Ausführung Technik',
    videoId: 'V8dZ3pyiCBo',
  },
  bizep_curls: {
    primary: ['biceps'],
    secondary: ['forearms'],
    pattern: 'curl',
    steps: [
      'Aufrecht stehen, Ellbogen am Körper',
      'Handflächen zeigen nach vorn',
      'Ohne Schwung nach oben curlen',
      'Langsam ablassen, Arme fast strecken',
    ],
    tips: [
      'Ellbogen bleiben still — kein Pendeln',
      'Oben kurz bewusst anspannen',
      'Negativbewegung betonen',
    ],
    search: 'Bizeps Curls Ausführung Technik',
    videoId: 'XE_pHwbst04',
  },
  hammer_curls: {
    primary: ['biceps', 'forearms'],
    secondary: [],
    pattern: 'curl',
    steps: [
      'Neutraler Griff — Daumen zeigen nach oben',
      'Ellbogen am Körper fixieren',
      'Ohne Schwung nach oben curlen',
      'Langsam und kontrolliert ablassen',
    ],
    tips: [
      'Handgelenke gerade halten',
      'Kein Hüftschwung bei schweren Sätzen',
      'Beide Arme synchron führen',
    ],
    search: 'Hammer Curls Ausführung Technik',
    videoId: 'BRVDS6HVR9Q',
  },
  cable_crunch: {
    primary: ['abs'],
    secondary: ['obliques'],
    pattern: 'crunch',
    steps: [
      'Kniend, Seil neben dem Kopf halten',
      'Hüfte bleibt fix über den Knien',
      'Brustbein Richtung Becken einrollen',
      'Langsam aufrollen, Spannung halten',
    ],
    tips: [
      'Bewegung kommt aus dem Bauch, nicht aus der Hüfte',
      'Nicht mit den Armen ziehen',
      'Ausatmen beim Einrollen',
    ],
    search: 'Cable Crunch Ausführung Technik',
    videoId: '3qjoXDTuyOE',
  },
  seitheben: {
    primary: ['shoulders_side'],
    secondary: ['traps'],
    pattern: 'raise',
    steps: [
      'Aufrecht, Hanteln seitlich am Körper',
      'Arme leicht gebeugt halten',
      'Seitlich bis auf Schulterhöhe heben',
      'Langsam und kontrolliert ablassen',
    ],
    tips: [
      'Nicht über Schulterhöhe — Trapez übernimmt sonst',
      'Kein Schwung aus den Beinen',
      'Kleine Gewichte, saubere Form',
    ],
    search: 'Seitheben Ausführung Technik',
    videoId: 'PzsMitRdI_8',
  },
  cable_lateral_raise: {
    primary: ['shoulders_side'],
    secondary: ['traps'],
    pattern: 'raise',
    steps: [
      'Seitlich zum Kabelzug stehen',
      'Griff vor dem Körper starten',
      'Seitlich bis auf Schulterhöhe heben',
      'Langsam gegen den Zug ablassen',
    ],
    tips: [
      'Konstante Spannung über den ganzen Weg',
      'Arm leicht gebeugt, Handgelenk gerade',
      'Oberkörper bleibt ruhig',
    ],
    search: 'Cable Lateral Raise Ausführung',
    videoId: 'qitQHqNZbeM',
  },
  reverse_flys: {
    primary: ['rear_delts'],
    secondary: ['traps'],
    pattern: 'bentraise',
    steps: [
      'Oberkörper vorgebeugt, Rücken lang',
      'Hanteln hängen unter der Brust',
      'Arme weit zur Seite öffnen',
      'Langsam zurück, Spannung halten',
    ],
    tips: [
      'Schulterblätter am Ende zusammendrücken',
      'Ellbogen leicht gebeugt lassen',
      'Kein Aufrichten während des Satzes',
    ],
    search: 'Reverse Flys Ausführung Technik',
    videoId: 'd1QEddtoOq0',
  },
  dips: {
    primary: ['chest', 'triceps'],
    secondary: ['shoulders_front'],
    pattern: 'dip',
    steps: [
      'Auf die Holme stützen, Arme gestreckt, Schultern tief',
      'Oberkörper leicht nach vorn neigen, Beine ruhig',
      'Kontrolliert ablassen bis Oberarm etwa waagerecht',
      'Über Brust und Trizeps nach oben drücken',
    ],
    tips: [
      'Schultern nicht zu den Ohren hochziehen — aktiv tief halten',
      'Nicht tiefer als die Schulter es schmerzfrei zulässt',
      'Zu schwer? Mit Band oder Füßen am Boden abfedern statt schlampig fallen',
    ],
    search: 'Dips Brust Trizeps Ausführung',
  },
  pull_ups: {
    primary: ['lats', 'biceps'],
    secondary: ['traps', 'forearms'],
    pattern: 'pullup',
    steps: [
      'Stange etwas breiter als schulterbreit greifen, Daumen umschließt',
      'Aus dem Hang die Schultern aktiv nach unten ziehen',
      'Ellbogen nach unten führen bis das Kinn über die Stange kommt',
      'Langsam in den vollen Hang ablassen',
    ],
    tips: [
      'Kein Kippen aus der Hüfte — Beine leicht vorn, Rumpf fest',
      'Volle Streckung unten, keine halben Wiederholungen',
      'Zu schwer? Band oder negative Wiederholungen (3–5 s ablassen)',
    ],
    search: 'Klimmzug Ausführung Technik',
  },
  incline_db_press: {
    primary: ['chest', 'shoulders_front'],
    secondary: ['triceps'],
    pattern: 'incline_press',
    steps: [
      'Bank auf ca. 30° stellen, Hanteln auf den Knien ablegen',
      'Mit den Knien nach oben kicken, Schulterblätter zusammen',
      'Kontrolliert bis auf Brusthöhe ablassen, Dehnung spüren',
      'Nach oben drücken, Hanteln leicht zusammenführen',
    ],
    tips: [
      'Nicht steiler als 30–45° — sonst übernimmt die Schulter',
      'Kein Spotter: letzten Satz nicht bis zum Versagen fahren',
      'Zum Ablegen Hanteln kontrolliert auf die Knie kippen, nicht seitlich fallen lassen',
    ],
    search: 'Schrägbankdrücken Kurzhantel Ausführung',
  },
  bulgarian_split_squat: {
    primary: ['quads', 'glutes'],
    secondary: ['hamstrings', 'abs'],
    pattern: 'split_squat',
    steps: [
      'Hinteren Fußrist auf Bank ablegen, ca. 60–70 cm Abstand',
      'Kurzhanteln seitlich halten, Oberkörper leicht vorgeneigt',
      'Vorderes Bein beugen bis das hintere Knie fast den Boden berührt',
      'Über die vordere Ferse aufdrücken, Gesäß anspannen',
    ],
    tips: [
      'Zu kurzer Abstand belastet das Knie — lieber einen Schritt weiter vor',
      'Vorderes Knie folgt der Fußrichtung, kein Einknicken nach innen',
      'Erst Balance ohne Gewicht sichern, dann Kurzhanteln dazunehmen',
    ],
    search: 'Bulgarian Split Squat Ausführung',
  },
  wadenheben: {
    primary: ['calves'],
    secondary: [],
    pattern: 'calfraise',
    steps: [
      'Fußballen auf eine Erhöhung, Fersen frei in der Luft',
      'Gewicht halten (Kurzhanteln oder Stange auf dem Rücken)',
      'Fersen tief absenken bis zur vollen Dehnung',
      'Langsam bis auf die Zehenspitzen hochdrücken',
    ],
    tips: [
      'Oben 1 s halten — kein Hüpfen aus der Sehne',
      'Volle Bewegungsamplitude schlägt schweres Gewicht',
      'Knie bleiben gestreckt, Bewegung kommt nur aus dem Sprunggelenk',
    ],
    search: 'Wadenheben Ausführung Technik',
  },
  hanging_leg_raise: {
    primary: ['abs'],
    secondary: ['obliques', 'forearms'],
    pattern: 'legraise',
    steps: [
      'An der Stange hängen, Schultern aktiv',
      'Beine gestreckt oder leicht gebeugt',
      'Becken einrollen, Beine anheben',
      'Langsam ablassen — kein Schwingen',
    ],
    tips: [
      'Das Becken kippt — nicht nur Hüfte beugen',
      'Schwung vermeiden: kurz stoppen unten',
      'Zu schwer? Knie anziehen statt Beine strecken',
    ],
    search: 'Hanging Leg Raise Ausführung',
    videoId: 'hdng3Nm1x_E',
  },
  // ─── Reha-Übungen (Inkrement A) — `link` = Anleitung aus der Anforderung ───
  db_floor_press: {
    primary: ['chest', 'triceps'],
    secondary: ['shoulders_front'],
    pattern: 'bench',
    steps: [
      'Rücken am Boden, Knie gebeugt, Handflächen zueinander',
      'Kurzhanteln über der Brust, Schulterblätter flach am Boden',
      'Ablassen, bis der Oberarm den Boden berührt, kurz absetzen',
      'Kontrolliert wieder hochdrücken',
    ],
    tips: [
      'Neutraler Griff — nur wenn es schmerzfrei geht',
      'Kein starkes Hohlkreuz: damit holt man sich die tiefe Position zurück',
      'Reha-Start bei RPE 6: etwa 4 Wiederholungen bleiben übrig',
    ],
    search: 'Dumbbell Floor Press neutral grip Ausführung',
    link: 'https://www.exerciselibrary.com/exercise/dumbbell-floor-press-neutral-grip/',
  },
  straight_arm_pulldown: {
    primary: ['lats'],
    secondary: ['triceps', 'abs'],
    pattern: 'pulldown',
    steps: [
      'Vor dem Lat-Turm stehen, leicht vorgebeugt',
      'Arme fast gestreckt, Stange oder Seil oben greifen',
      'Im Bogen bis zu den Oberschenkeln ziehen',
      'Langsam und kontrolliert zurückführen',
    ],
    tips: [
      'Ellbogen nicht beugen — sonst wird es ein Trizeps- bzw. Ruderzug',
      'Schulterblätter aktiv nach hinten/unten',
      'Leichtes Gewicht, RIR ≥ 3',
    ],
    search: 'Straight Arm Pulldown Ausführung',
    link: 'https://www.puregym.com/exercises/back/lat-exercises/straight-arm-lat-pulldown/',
  },
  landmine_row: {
    primary: ['lats', 'rear_delts'],
    secondary: ['biceps', 'lower_back'],
    pattern: 'row',
    steps: [
      'Über der Stange stehen, Hüfte gebeugt, Rücken gerade',
      'Neutralen Griff am Stangenende oder Dreieckgriff nehmen',
      'Zur Hüfte / zum unteren Bauch ziehen, Schulterblätter zurück',
      'Kontrolliert strecken',
    ],
    tips: [
      'Ellbogen nicht weit hinter den Rumpf ziehen — Oberarm bleibt vorn',
      'Kein Schwung aus dem Rücken',
      'Reha-Start bei RPE 6',
    ],
    search: 'Landmine Row Ausführung',
    link: 'https://www.exerciselibrary.com/exercise/landmine-row/',
  },
  landmine_press: {
    primary: ['shoulders_front', 'chest'],
    secondary: ['triceps', 'abs'],
    pattern: 'press',
    steps: [
      'Halbkniend, Stangenende auf Schulterhöhe',
      'Einarmig schräg nach vorn oben drücken',
      'Arm oben fast strecken, Rumpf stabil',
      'Kontrolliert zur Schulter zurück',
    ],
    tips: [
      'Der Arm geht nicht senkrecht über den Kopf — schonender als OHP',
      'Kein Hohlkreuz, Gesäß angespannt',
      'Erst ab Reha-Phase 2 im Plan',
    ],
    search: 'Landmine Press half kneeling Ausführung',
    link: 'https://www.sthenofitness.com/exercises/landmine-press',
  },
}

/** Fallback für unbekannte Übungen (z. B. später hinzugefügte). */
export function getGuide(exerciseId) {
  return EXERCISE_GUIDES[exerciseId] ?? null
}

/** YouTube-Suche mit "unter 4 Minuten"-Filter (näher an 5 min gibt es nicht). */
export function youtubeSearchUrl(guide, exerciseName) {
  const q = guide?.search ?? `${exerciseName} Ausführung Technik`
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}&sp=EgIYAQ%3D%3D`
}
