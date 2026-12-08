import { getProtocol } from './rehab'
import { rehabDay, dayDiff } from './rehabDay'

/**
 * Belastungsblock (Phase ≥ 2, §5.2/§6.5) — reine Berechnung über `rehabLogs` (block: 'load').
 * Fälligkeit und Gewichtsvorschlag werden berechnet, nie gespeichert. Kein DB-Zugriff.
 *
 * Log-Eintrag (block 'load'): { block:'load', date, phase, side, status:'done'|'partial', finishedAt,
 *   items:[{ id, status, doneSets, weightKg? }], painDuring }   — Gewicht nur an `rehab_eccentric_curl`.
 */

export const HOUR_MS = 3_600_000
export const ECCENTRIC_ID = 'rehab_eccentric_curl'

/** Belastungsblock-Definition der aktuellen Phase; null in Phase 1, Phase 3 (→ Erhaltungsblock) und ohne Reha. */
export function loadBlockDef(rehab) {
  if (rehab?.active !== true) return null
  const def = getProtocol(rehab)?.loadBlock
  if (!def) return null
  const phase = rehab.phase ?? 1
  return phase >= def.fromPhase && phase < 3 ? def : null
}

/** Anleitungstexte kennen die Seite aus dem Reha-Zustand: „{seite}“ → „rechts“/„links“ (UX Soll 6). */
export function withSide(info, rehab) {
  const word = rehab?.side === 'left' ? 'links' : 'rechts'
  return Object.fromEntries(Object.entries(info ?? {}).map(([k, v]) => [k, typeof v === 'string' ? v.replaceAll('{seite}', word) : v]))
}

/** Übungsliste des Belastungsblocks mit Anleitungstexten: [{ ...itemDef, name, hint, how, mistake, link, linkLabel }]. */
export function loadBlockPlan(rehab) {
  const def = loadBlockDef(rehab)
  if (!def) return []
  const proto = getProtocol(rehab)
  const info = id => withSide(proto.loadExerciseInfo?.[id] ?? proto.exerciseInfo?.[id], rehab)
  const warm = def.warmup ? [{ ...def.warmup, warmup: true, ...info(def.warmup.id), name: def.warmup.label }] : []
  return [...warm, ...def.items.map(it => ({ ...it, ...info(it.id) }))]
}

const finishedTs = l => l.finishedAt ?? (l.date ? new Date(`${l.date}T12:00:00`).getTime() : null)
const loadLogs = logs => (logs ?? []).filter(l => l && l.block === 'load' && finishedTs(l) != null)

/** Zeitpunkt der letzten Durchführung (erledigt ODER teilweise — die Sehne war belastet) oder null. */
export function lastLoadAt(logs) {
  const ts = loadLogs(logs).map(finishedTs)
  return ts.length ? Math.max(...ts) : null
}

/**
 * Fälligkeit: letzte Durchführung + intervalHours (48 h). Genau 48 h → fällig.
 * → { due, dueAt, lastAt }; ohne bisherige Durchführung sofort fällig (dueAt null).
 */
export function loadBlockDue(logs, now = Date.now(), intervalHours = 48) {
  const lastAt = lastLoadAt(logs)
  if (lastAt == null) return { due: true, dueAt: null, lastAt: null }
  const dueAt = lastAt + intervalHours * HOUR_MS
  return { due: now >= dueAt, dueAt, lastAt }
}

/** Höchster Schmerzwert eines Logs über seine Felder, -Infinity ohne Wert. */
const painOf = l => (Number.isFinite(l.painDuring) ? l.painDuring : -Infinity)

/**
 * Gewichtsvorschlag Exzentrische Curls (§6.5): letztes Gewicht, +1 kg nach einer Woche ohne
 * Schmerz > Grenze. „Eine Woche“ = das aktuelle Gewicht wird seit ≥ 7 Reha-Tagen verwendet
 * (Tage ab dem ersten Block mit diesem Gewicht, in Folge), jeder Belastungs-Block seitdem hatte einen
 * Schmerzwert ≤ Grenze (bekannt!) und kein Kurzblock-Tag seitdem darüber.
 * → { suggestedKg, lastKg, lastPain, increased, reason: 'start'|'same'|'plus', sinceDay }
 * `suggestedKg` ist null beim ersten Mal (Feld leer, Platzhalter „ca. 5 kg“).
 */
export function eccentricSuggestion(logs, now = Date.now(), { painLimit = 3, startKg = 5, stepKg = 1, weekDays = 7 } = {}) {
  const withWeight = loadLogs(logs)
    .map(l => ({ l, kg: l.items?.find(i => i.id === ECCENTRIC_ID && Number.isFinite(i.weightKg) && (i.doneSets ?? 0) > 0)?.weightKg }))
    .filter(x => x.kg != null)
    .sort((a, b) => finishedTs(a.l) - finishedTs(b.l))
  if (!withWeight.length) return { suggestedKg: null, lastKg: null, lastPain: null, increased: false, reason: 'start', startKg }
  const last = withWeight[withWeight.length - 1]
  // Läufe in Folge mit demselben Gewicht (rückwärts)
  let i = withWeight.length - 1
  while (i > 0 && withWeight[i - 1].kg === last.kg) i--
  const streak = withWeight.slice(i)
  const sinceDay = streak[0].l.date ?? rehabDay(finishedTs(streak[0].l))
  const weekOk = dayDiff(sinceDay, rehabDay(now)) >= weekDays
  const painOk = streak.every(x => painOf(x.l) <= painLimit && Number.isFinite(x.l.painDuring))
  const dailyOk = !(logs ?? []).some(l => l && l.block === 'daily' && l.date >= sinceDay && painOf(l) > painLimit)
  const plus = weekOk && painOk && dailyOk
  return {
    suggestedKg: plus ? last.kg + stepKg : last.kg,
    lastKg: last.kg,
    lastPain: Number.isFinite(last.l.painDuring) ? last.l.painDuring : null,
    increased: plus,
    reason: plus ? 'plus' : 'same',
    sinceDay,
  }
}

/** Gewicht innerhalb sinnvoller Grenzen auf 0,5 kg gerastert (− / + im UI: 1-kg-Schritte). */
export const clampWeightKg = kg => Math.min(40, Math.max(0, Math.round(kg * 2) / 2))
