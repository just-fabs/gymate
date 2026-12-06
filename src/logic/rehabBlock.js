import { getProtocol } from './rehab'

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
export function dailyBlockDef(rehab) {
  // Phase 3: der tägliche Kurzblock entfällt (§5.3) — der Erhaltungsblock übernimmt
  if ((rehab?.phase ?? 1) >= 3) return null
  const proto = getProtocol(rehab)
  const blocks = proto?.dailyBlock
  if (!blocks) return null
  return blocks[rehab?.phase ?? 1] ?? blocks[1] ?? null
}

export function exerciseInfo(rehab, key) {
  return getProtocol(rehab)?.exerciseInfo?.[key] ?? null
}

export function sideLabel(rehab) {
  return rehab?.side === 'left' ? 'linker Arm' : 'rechter Arm'
}

/** Gespeicherte (oder Standard-)Haltezeit einer Übung, in ihren Grenzen. */
export function holdFor(def, prefs) {
  const base = typeof def.holdS === 'object' ? def.holdS.start : def.holdS
  const saved = prefs?.holdSec?.[def.id]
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
  const ex = {
    key,
    id: def.id,
    part: extra.part ?? null,
    name: info?.name ?? key,
    mode: def.mode,
    sets: def.sets,
    restS: def.restS,
    optional: !!def.optional,
    holdKey: def.id,
    holdRange: def.holdRange ?? null,
    intro: !prefs.seenIntro?.[key],
    effort: def.effort ?? null,
  }
  if (def.mode === 'hold') ex.holdS = holdFor(def, prefs)
  if (def.mode === 'reps') {
    ex.reps = def.reps
    if (def.repHoldS) { ex.repHoldS = def.repHoldS; ex.releaseS = def.releaseS ?? 0 }
    if (def.tempoS != null) ex.tempoS = tempoFor(def, prefs)
    if (def.sides) ex.sideLabels = def.sides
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
  for (const d of def.core) {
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
export function setDurationS(ex) {
  if (ex.mode === 'hold') return ex.holdS
  if (ex.repHoldS) return ex.reps * ex.repHoldS + (ex.reps - 1) * (ex.releaseS ?? 0)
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
    const d = setDurationS(ex) ?? ex.reps * 4
    total += ex.sets * d + (ex.sets - 1) * ex.restS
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
  if (ex.mode === 'hold') return `${ex.sets} × ${ex.holdS} s`
  if (ex.repHoldS) return `${ex.sets} × ${ex.reps} · je ${ex.repHoldS} s`
  if (ex.sideLabels) return `${ex.reps} je Seite`
  return `${ex.sets} × ${ex.reps}`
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
