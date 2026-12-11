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
  // Bizepssehne: Phase 2 (Phase 3 = Erhaltungsblock); Infraspinatus/Tennisarm: Phase 2 und 3 (`toPhase`)
  return phase >= def.fromPhase && phase <= (def.toPhase ?? 2) ? def : null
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
  const items = def.itemsByPhase?.[rehab.phase ?? 1] ?? def.items ?? []
  // Nennt die Vorlage für eine spätere Phase kein Startgewicht (Infraspinatus Phase 3), gilt das der früheren Phase (L14)
  const startOf = it => it.startKg ?? Object.entries(def.itemsByPhase ?? {}).sort(([a], [b]) => a - b).flatMap(([, list]) => list).find(x => x.id === it.id && x.startKg != null)?.startKg
  return [...warm, ...items.map(it => ({ ...it, ...(it.weight && startOf(it) != null ? { startKg: startOf(it) } : {}), ...info(it.id) }))]
}

/**
 * Gewichtsfeld des Belastungsblocks: die Übung mit `weight: true` (Bizepssehne: Exzentrische Curls; Infraspinatus:
 * Seitlage-Außenrotation; Tennisarm: Exzentrische Handgelenkstreckung). Start und Schritt aus den Daten der Vorlage,
 * der Vorschlag aus der Historie genau dieser Übung. → { id, startKg, stepKg, suggestion } oder null ohne Gewichtsübung.
 */
export function loadWeightSetup(plan, logs, now = Date.now(), painLimit = 3) {
  const def = plan.find(p => p.weight)
  if (!def) return null
  const startKg = def.startKg ?? 5
  const stepKg = def.stepKg ?? 1
  const suggestion = eccentricSuggestion(logs, now, { painLimit, startKg, stepKg, id: def.id })
  return { id: def.id, startKg, stepKg, suggestion: { ...suggestion, startKg, stepKg } }
}

/** Logs einer Therapie: neue Logs tragen `protocol`; Alt-Logs ohne Feld gehören zur Bizepssehne. */
export const logsOf = (logs, protocol) =>
  (logs ?? []).filter(l => l && (l.protocol ?? (l.therapies ? null : 'biceps_lhb')) === protocol)

/**
 * Belastungsblöcke zweier Therapien liegen nie am selben Tag, um 24 h versetzt (§0.1), damit jeder 48 h Pause hat.
 * Je Therapie: Fälligkeit = letzte Durchführung + Intervall; dann nacheinander (früheste zuerst, bei Gleichstand die zuerst
 * aktivierte): jeder Block liegt mindestens 24 h nach dem vorigen Block UND nach der letzten Durchführung der anderen.
 * → [{ protocol, due, dueAt, lastAt, shifted }] in Reihenfolge der Fälligkeit; `dueAt` null = sofort fällig (nie gemacht,
 * nichts davor). `shifted` = wurde um den Versatz nach hinten geschoben. Rein, kein DB-Zugriff.
 */
export function loadBlockSchedule(states, logs, now = Date.now()) {
  const list = (states ?? []).filter(r => loadBlockDef(r)).map(r => {
    const def = loadBlockDef(r)
    const lastAt = lastLoadAt(logsOf(logs, r.protocol))
    const base = lastAt == null ? now : lastAt + (def.intervalHours ?? 48) * HOUR_MS
    return { protocol: r.protocol, activatedAt: r.activatedAt ?? 0, lastAt, base }
  }).sort((a, b) => a.base - b.base || a.activatedAt - b.activatedAt)
  const out = []
  for (const cur of list) {
    let at = cur.base
    for (const o of list) if (o !== cur && o.lastAt != null) at = Math.max(at, o.lastAt + 24 * HOUR_MS)
    for (const prev of out) at = Math.max(at, prev.at + 24 * HOUR_MS)
    out.push({ ...cur, at })
  }
  return out.map(({ protocol, lastAt, base, at }) => ({
    protocol, lastAt, shifted: at > base,
    // „nie gemacht, nichts verschoben“ bleibt sofort fällig (dueAt null wie loadBlockDue)
    dueAt: lastAt == null && at === base ? null : at,
    due: now >= at,
  }))
}

/** Die als Nächstes fällige Belastungsblock-Zeile (RT-36: höchstens eine) samt der danach: { next, after }. */
export function nextLoadBlock(schedule) {
  const [next = null, after = null] = schedule ?? []
  return { next, after }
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
export function eccentricSuggestion(logs, now = Date.now(), { painLimit = 3, startKg = 5, stepKg = 1, weekDays = 7, id = ECCENTRIC_ID } = {}) {
  const withWeight = loadLogs(logs)
    .map(l => ({ l, kg: l.items?.find(i => i.id === id && Number.isFinite(i.weightKg) && (i.doneSets ?? 0) > 0)?.weightKg }))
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
