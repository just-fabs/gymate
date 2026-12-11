import { getProtocol, phaseKeys, atPhase } from './rehab'

/**
 * „Reha täglich“ (Schritt B) — reine Plan-Berechnung: aus Protokolldaten, Präferenzen und der
 * Tageswahl (optionale Übung) wird die Liste der Übungen im Player. Kein DB-Zugriff.
 *
 * Plan-Übung: { key, id, part, name, mode: 'hold'|'reps', sets, holdS, restS, reps?, repHoldS?,
 *   releaseS?, tempoS?, sideLabels?, optional, holdKey, holdRange, intro }
 *   - hold:  Satz = Haltezeit `holdS` (rückwärts zählend)
 *   - reps + repHoldS: Wiederholungen mit Halten (Schulterblätter): Satz = reps × hold + (reps−1) × lösen
 *   - reps + tempoS:   Wiederholungen im Takt (Thread the Needle); tempoS 0 = „Selbst zählen“
 */

export const DEFAULT_PREFS = { seenIntro: {}, holdSec: {}, tempoSec: null, tipsShown: 0, rotationRaisedOn: null, optionalToday: null, wakeHintShown: false }

/** Tageswechsel 04:00: vor 04:00 zählt noch der Vortag (UX-Spec B8). */
export { DAY_CHANGE_HOUR } from './rehabDay'

export function normalizePrefs(prefs) {
  return {
    ...DEFAULT_PREFS,
    ...(prefs ?? {}),
    seenIntro: { ...(prefs?.seenIntro ?? {}) },
    holdSec: { ...(prefs?.holdSec ?? {}) },
  }
}

/** Definition des täglichen Blocks: Phase 1 und 2 gleich (E12), Phase 3 keiner. */
export function dailyBlockDef(rehab, now = Date.now()) {
  const proto = getProtocol(rehab)
  const blocks = proto?.dailyBlock
  if (!blocks) return null
  // Therapien mit eigener Tabelle je Phase (Rücken, Nacken, Infraspinatus, Tennisarm): genau der Eintrag der Phase
  // (Phase 4: der Wochen-Eintrag '4.n', sonst '4'), keine Ersatzphase. Ohne Eintrag gibt es heute keinen Kurzblock.
  if (proto.dailyBlockStrict) return atPhase(blocks, phaseKeys(rehab, now)) ?? null
  // Phase 3: der tägliche Kurzblock entfällt (§5.3) — der Erhaltungsblock übernimmt
  if ((rehab?.phase ?? 1) >= 3) return null
  return blocks[rehab?.phase ?? 1] ?? blocks[1] ?? null
}

/**
 * „Mehrmals täglich“ (Rücken/Nacken Phase 1 „2–3×“): §0.2 Nr. 2 — bei Frequenzen gilt die Untergrenze („2–3×“ → 2).
 * → Zahl der Durchgänge pro Tag (mindestens 1) über alle aktiven Therapien.
 */
export function timesPerDay(rehab, now = Date.now()) {
  const list = Array.isArray(rehab) ? rehab : [rehab]
  return Math.max(1, ...list.filter(Boolean).map(r => Number(/^(\d+)/.exec(dailyBlockDef(r, now)?.timesPerDay ?? '')?.[1]) || 1))
}

export function exerciseInfo(rehab, key) {
  return getProtocol(rehab)?.exerciseInfo?.[key] ?? null
}

export function sideLabel(rehab) {
  return rehab?.side === 'left' ? 'linker Arm' : 'rechter Arm'
}

export const BOTH_SIDES = ['rechte Seite', 'linke Seite']

/**
 * Seite einer Übung im Plan (B1/B2). Die neuen Therapien (`dailyBlockStrict`) führen „je Seite“ und die Seite
 * „Beide“ beide nacheinander (rechts, dann links), „betroffene Seite“ nur die gewählte, Übungen ohne Seite zeigen
 * gar keine Seitenangabe. Die Bizepssehne behält ihre bisherige Anzeige (jede Übung „rechter/linker Arm“).
 * → { sides: 1|2, sideLabels?, sideTag: string|null }
 */
export function sideSpec(def, rehab, strict) {
  if (!strict) return { sides: 1, sideTag: sideLabel(rehab) }
  if (def.side === 'each' || (def.side === 'affected' && rehab?.side === 'both')) return { sides: 2, sideLabels: BOTH_SIDES, sideTag: null }
  return { sides: 1, sideTag: def.side === 'affected' ? sideLabel(rehab) : null }
}

/** Satz `setIdx` einer Übung: { label, n, of } (Seite, Nummer in der Seite, Sätze je Seite) oder null ohne Seitenwechsel. */
export function setSideInfo(ex, setIdx) {
  if (!ex?.perSide || !ex.sideLabels) return null
  return { label: ex.sideLabels[Math.min(ex.sideLabels.length - 1, Math.floor(setIdx / ex.perSide))], n: (setIdx % ex.perSide) + 1, of: ex.perSide }
}

/**
 * Zeile unter dem Übungsnamen im Player (B1/B2): je Seite „rechte Seite · Satz 1 von 2“; Übung ohne Seite: nur
 * „Satz 1 von 3“ bzw. nichts; betroffene Seite: „rechter Arm“; Bizepssehne wie bisher (jede Übung „rechter Arm“).
 */
export function setSubline(ex, setIdx, rehab = null) {
  const tag = ex.sideTag !== undefined ? ex.sideTag : sideLabel(rehab)
  const si = setSideInfo(ex, setIdx)
  if (si) return si.of > 1 ? `${si.label} · Satz ${si.n} von ${si.of}` : si.label
  if (ex.sideLabels) return `${ex.sideLabels[setIdx]} · Satz ${setIdx + 1} von ${ex.sets}`
  return [ex.sets > 1 ? `Satz ${Math.min(setIdx + 1, ex.sets)} von ${ex.sets}` : null, tag].filter(Boolean).join(' · ')
}

/** Gespeicherte (oder Standard-)Haltezeit einer Übung, in ihren Grenzen. `key` = Schlüssel der gemerkten Haltezeit. */
export function holdFor(def, prefs, key = def.id) {
  const base = typeof def.holdS === 'object' ? def.holdS.start : def.holdS
  const saved = prefs?.holdSec?.[key]
  const v = Number.isFinite(saved) ? saved : base
  const [lo, hi] = def.holdRange ?? [5, 60]
  return Math.min(hi, Math.max(lo, v))
}

export function tempoFor(def, prefs) {
  const saved = prefs?.tempoSec
  return Number.isFinite(saved) ? saved : def.tempoS
}

function fromDef(def, prefs, rehab, extra = {}) {
  const key = extra.part ? `${def.id}.${extra.part}` : def.id
  const info = exerciseInfo(rehab, key)
  const strict = !!getProtocol(rehab)?.dailyBlockStrict
  const { sides, sideLabels, sideTag } = sideSpec(def, rehab, strict)
  // RT-M2: die gemerkte Haltezeit gilt je Phase (dieselbe Übung hat in Phase 1 und 2 verschiedene Dosen)
  const holdKey = strict ? `${def.id}@${rehab?.phase ?? 1}` : def.id
  // K3: einen Haltebereich gibt es nur, wo die Vorlage einen nennt — sonst ist die Haltezeit fest
  const range = def.holdRange ?? (strict && def.mode === 'hold' && typeof def.holdS === 'number' ? [def.holdS, def.holdS] : null)
  const ex = {
    key,
    id: def.id,
    part: extra.part ?? null,
    ...(def.cls ? { cls: def.cls } : {}),
    ...(def.dose ? { dose: def.dose } : {}),
    ...(def.side ? { side: def.side } : {}),
    ...(def.dedupeKey ? { dedupeKey: def.dedupeKey } : {}),
    name: info?.name ?? key,
    mode: def.mode,
    sets: def.sets * sides,
    restS: def.restS,
    optional: !!def.optional,
    holdKey,
    holdRange: range,
    sideTag,
    ...(sides > 1 ? { perSide: def.sets, sideMult: sides, sideLabels } : {}),
    ...(strict && range && range[0] < range[1] ? { rangeLabel: `${range[0]}–${range[1]}` } : {}),
    intro: !prefs.seenIntro?.[key],
    effort: def.effort ?? null,
  }
  // §0.2 Nr. 2: Haltezeit/Dauer sind Bereiche; für die Zeitrechnung (15 Min) zählt die Obergrenze
  const hi = strict && range ? range[1] : null
  if (def.mode === 'hold') {
    ex.holdS = holdFor({ ...def, holdRange: range }, prefs, holdKey)
    if (hi != null) ex.calcHoldS = Math.max(hi, ex.holdS)
  }
  if (def.mode === 'reps') {
    ex.reps = def.reps
    if (def.repHoldS) { ex.repHoldS = def.repHoldS; ex.releaseS = def.releaseS ?? 0; if (hi != null) ex.calcRepHoldS = Math.max(hi, def.repHoldS) }
    if (def.tempoS != null) ex.tempoS = tempoFor(def, prefs)
    if (def.sides) ex.sideLabels = def.sides // Bizepssehne: ein Satz je Seite
  }
  return ex
}

/**
 * Übungsliste des Blocks. `optionalId`: höchstens eine optionale Übung (Pendeln zuerst,
 * Thread the Needle zuletzt). Unbekannte ID → ignoriert.
 */
export function buildPlan(rehab, prefs, optionalId = null) {
  const def = dailyBlockDef(rehab)
  if (!def) return []
  const p = normalizePrefs(prefs)
  const core = []
  for (const d of def.core ?? def.items ?? []) {
    if (d.parts) for (const part of d.parts) core.push(fromDef(d, p, rehab, { part }))
    else core.push(fromDef(d, p, rehab))
  }
  const opt = def.optional?.find(o => o.id === optionalId)
  if (!opt) return core
  const o = fromDef({ ...opt, optional: true }, p, rehab)
  return opt.position === 'first' ? [o, ...core] : [...core, o]
}

export function optionalChoices(rehab) {
  return (dailyBlockDef(rehab)?.optional ?? []).map(o => ({ id: o.id, chip: o.chip, when: o.when }))
}

/** Dauer eines einzelnen Satzes in Sekunden (null = „Selbst zählen“, offen). */
export function setDurationS(ex, calc = false) {
  if (ex.mode === 'hold') return calc ? (ex.calcHoldS ?? ex.holdS) : ex.holdS
  if (ex.repHoldS) return ex.reps * (calc ? (ex.calcRepHoldS ?? ex.repHoldS) : ex.repHoldS) + (ex.reps - 1) * (ex.releaseS ?? 0)
  return ex.tempoS ? ex.reps * ex.tempoS : null
}

/**
 * Gesamtdauer in Sekunden nach der Zeitregel aus §0a/E12: Arbeit + Satzpausen (Sätze − 1)
 * + Wechsel zwischen den Übungen. Der 3-s-Vorlauf je Übung ist NICHT enthalten (E12-Zahlen:
 * Start 484 s ≈ 8:05, Ziel 644 s ≈ 10:45); `withLead` rechnet ihn für die Anzeige dazu.
 */
export function blockDurationS(plan, { switchS = 12, leadS = 3, withLead = false } = {}) {
  let total = 0
  plan.forEach((ex, i) => {
    const d = setDurationS(ex, true) ?? ex.reps * 4
    // `sideMult` = Übung je Seite beide nacheinander (2) — Wechsel zwischen den Seiten zählt wie ein Übungswechsel.
    // `perSide` = Sätze je Seite (`sets` zählt dann beide Seiten, so läuft der Player)
    const mult = ex.sideMult ?? 1
    const n = ex.perSide ?? ex.sets
    total += mult * (n * d + (n - 1) * ex.restS) + (mult - 1) * switchS
    if (i > 0) total += switchS
    if (withLead) total += leadS
  })
  return total
}

/** „ca. 8 Min“ für die Karte (inkl. Vorlauf, also die tatsächlich zu erwartende Zeit). */
export function durationLabel(plan, opts) {
  return `ca. ${approxMinutes(blockDurationS(plan, { ...opts, withLead: true }))} Min`
}

/** Hinweis „Bildschirm hält nicht von selbst an“: nur ohne Wake-Lock-API und nur ein einziges Mal (E13-11). */
export const shouldShowWakeHint = (supported, prefs) => !supported && !prefs?.wakeHintShown

/** Eine Rundungsregel für Karte UND Player („ca. 8 Min“ / „noch ca. 8 Min“; E13-12, A5). */
export const approxMinutes = s => Math.max(1, Math.round(s / 60))

/** Eine Zeile je Übung für die „Bereit“-Karte: „5 × 40 s“, „1 × 10 · je 5 s“ … */
export function doseLabel(ex) {
  const sets = ex.perSide ?? ex.sets
  const each = ex.perSide ? ' je Seite' : ''
  if (ex.mode === 'hold') return `${sets} × ${ex.rangeLabel ?? ex.holdS} s${each}`
  if (ex.repHoldS) return `${sets} × ${ex.reps} · je ${ex.rangeLabel ?? ex.repHoldS} s${each}`
  if (ex.sideLabels && !ex.perSide) return `${ex.reps} je Seite`
  return `${sets} × ${ex.reps}${each}`
}

/** Mindestens ein Kern-Eintrag vollständig? `items` wie im Log. */
export function coreComplete(items) {
  const core = items.filter(i => !i.optional)
  return core.length > 0 && core.every(i => i.status === 'done')
}

/** Gesamtzahl abgeschlossener Sätze (für „teilweise“-Vergleich). */
export function totalDoneSets(items) {
  return (items ?? []).reduce((n, i) => n + (i.doneSets ?? 0), 0)
}
