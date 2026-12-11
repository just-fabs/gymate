import { ECCENTRIC_ID, clampWeightKg, withSide } from './rehabLoad'
import { getProtocol } from './rehab'

/**
 * Belastungsblock (Screen 14) und Erhaltungsblock: reiner Zustand der Haken-Liste.
 * Kein DB-Zugriff; gespeichert wird über `saveRun` aus rehabStore (block 'load' bzw. 'maintenance').
 *
 * Eintrag je Übung: { id, sets, doneSets }. Gewicht (nur Exzentrische Curls) liegt getrennt als Zahl|null.
 */

export const EARLY_HINT = 'Die Sehne braucht 36–48 Stunden Pause. Heute lieber auslassen?'

export const initItems = plan => plan.map(it => ({ id: it.id, sets: it.sets, doneSets: 0 }))

const isDone = it => it.doneSets >= it.sets

/** Ganze Übung abhaken bzw. zurücknehmen (alle Sätze). */
export const toggleItem = (items, id) =>
  items.map(it => (it.id === id ? { ...it, doneSets: isDone(it) ? 0 : it.sets } : it))

/** Satz-Kreis n (1-basiert): ist er schon erledigt, geht es zurück auf n−1, sonst bis n. */
export const toggleSet = (items, id, n) =>
  items.map(it => (it.id === id ? { ...it, doneSets: it.doneSets >= n ? n - 1 : n } : it))

export const doneCount = items => items.filter(isDone).length
export const openCount = items => items.length - doneCount(items)
export const anyDone = items => items.some(it => it.doneSets > 0)

/** −/+ im Gewichtsfeld (1-kg-Schritte). Aus leerem Feld startet der erste Tipp beim Startwert. */
export function stepWeight(kg, dir, startKg = 5, stepKg = 1) {
  if (!Number.isFinite(kg)) return clampWeightKg(startKg)
  return clampWeightKg(kg + dir * stepKg)
}

/** „6 kg“ / „6,5 kg“ (deutsches Komma). */
export const kgLabel = kg => `${String(kg).replace('.', ',')} kg`

/** Hilfszeile unter dem Gewichtsfeld: „Letztes Mal 5 kg, Schmerz 2. Vorschlag: +1 kg.“ */
export function weightHint(sug) {
  if (!sug || sug.lastKg == null) return `Erstes Mal. Start mit etwa ${sug?.startKg ?? 5} kg, so dass 3–4 s ablassen sauber klappen.`
  const pain = Number.isFinite(sug.lastPain) ? `, Schmerz ${sug.lastPain}` : ''
  const tail = sug.increased
    ? ` Vorschlag: +${sug.suggestedKg - sug.lastKg} kg.`
    : ` Vorschlag: gleich bleiben.`
  return `Letztes Mal ${kgLabel(sug.lastKg)}${pain}.${tail}`
}

/**
 * Log-Eintrag aus dem Zustand. `null`, wenn kein einziger Satz erledigt ist (nichts speichern, die
 * Fälligkeit bleibt unverändert). Gewicht nur an den Exzentrischen Curls und nur mit erledigtem Satz.
 */
export function buildLoadRun({ items, weightKg, block = 'load', date, phase = 2, side = 'right', startedAt, now, protocol = null, weightIds = [] }) {
  if (!anyDone(items)) return null
  const rows = items.map(it => ({
    id: it.id,
    status: isDone(it) ? 'done' : it.doneSets > 0 ? 'partial' : 'skipped',
    plannedSets: it.sets,
    doneSets: it.doneSets,
    ...((it.id === ECCENTRIC_ID || weightIds.includes(it.id)) && it.doneSets > 0 && Number.isFinite(weightKg) ? { weightKg } : {}),
  }))
  return {
    block, date, phase, side,
    ...(protocol ? { protocol } : {}),
    status: items.every(isDone) ? 'done' : 'partial',
    startedAt: startedAt ?? now,
    finishedAt: now,
    durationSec: Math.max(0, Math.round((now - (startedAt ?? now)) / 1000)),
    items: rows,
    painDuring: null,
  }
}

/**
 * Doppeltipp-Schutz (E13 (1)): `fn` läuft je Durchgang genau einmal, jeder weitere Aufruf bekommt
 * dasselbe Versprechen. Schlägt es fehl, ist ein neuer Versuch erlaubt.
 */
export function once(fn) {
  let promise = null
  return (...args) => {
    if (!promise) promise = Promise.resolve().then(() => fn(...args)).catch(err => { promise = null; throw err })
    return promise
  }
}

/** Letztes verwendetes Gewicht der Exzentrischen Curls (Belastungs- oder Erhaltungsblock) oder null. */
export function lastEccentricKg(logs) {
  const rows = (logs ?? [])
    .filter(l => l && (l.block === 'load' || l.block === 'maintenance'))
    .map(l => ({ ts: l.finishedAt ?? 0, kg: l.items?.find(i => i.id === ECCENTRIC_ID && Number.isFinite(i.weightKg) && (i.doneSets ?? 0) > 0)?.weightKg }))
    .filter(r => r.kg != null)
    .sort((a, b) => a.ts - b.ts)
  return rows.length ? rows[rows.length - 1].kg : null
}

/** Übungsliste des Erhaltungsblocks (§5.3) mit Namen und Anleitungen; leer ohne Definition. */
export function maintenancePlan(rehab, def) {
  const proto = getProtocol(rehab)
  if (!proto || !def?.items) return []
  return def.items.map(it => ({ ...it, ...withSide(proto.loadExerciseInfo?.[it.id] ?? proto.exerciseInfo?.[it.id], rehab) }))
}

/** „3 × 12–15“ bzw. „3 × 12“ */
export const doseLabel = it => {
  const [a, b] = it.reps ?? []
  const reps = a == null ? '' : a === b ? `${a}` : `${a}–${b}`
  return `${it.sets} × ${reps}`.trim()
}
