import { db, getState, setState, EXERCISES_SEED } from '../db/database'
import { REHAB_PROTOCOLS, DEFAULT_REHAB_PROTOCOL } from '../data/rehabProtocols'

/**
 * Reha-Modus (Inkrement A) — reine Logik + Ein-/Ausschalten.
 * Zustand: appState['rehab'] = null | {
 *   active, protocol, phase, side, startedAt, phaseStartedAt, frozenTMs: {id: tm}
 * }
 * Nach dem Ausschalten bleibt der Zustand mit `active:false` stehen (Phasenstand).
 */

export const REHAB_KEY = 'rehab'

export function getProtocol(rehab) {
  return REHAB_PROTOCOLS[rehab?.protocol ?? DEFAULT_REHAB_PROTOCOL] ?? null
}

/** Reha ist nur im Programm `gk` wirksam — bei jedem anderen Programm gilt der Normalplan. */
export function rehabInEffect(program, rehab) {
  return program === 'gk' && rehab?.active === true && getProtocol(rehab) != null
}

/** Gesperrte IDs der aktuellen Phase (Plan, Tausch, Nachtragen). */
export function blockedIds(rehab) {
  const proto = getProtocol(rehab)
  if (!proto || rehab?.active !== true) return new Set()
  const phase = rehab.phase ?? 1
  const ids = new Set(proto.blocked?.[phase] ?? [])
  for (const [id, from] of Object.entries(proto.notBefore ?? {})) if (phase < from) ids.add(id)
  // E10 (M1): auch die in dieser Phase ERSETZTEN Original-IDs sind gesperrt (z. B. barbell_rows
  // im landmine_row-Slot) — nie Tauschkandidat, nie im Plan. `use === replaces` ist kein Ersatz.
  for (const o of proto.gkOverrides?.[phase] ?? []) if (o.use !== o.replaces) ids.add(o.replaces)
  return ids
}

/**
 * Zustand des Reha-Schalters (E10/S4): `on` gilt unabhängig vom Programm, damit Ausschalten
 * nie in einer Sackgasse endet; nur das EINSCHALTEN ist an Programm gk gebunden.
 * lock: null | 'loading' | 'program' | 'session'
 */
export function rehabSwitchState({ ready, program, rehab, hasActiveLog }) {
  const on = ready && rehab?.active === true
  let lock = null
  if (!ready) lock = 'loading'
  else if (!on && program !== 'gk') lock = 'program'
  else if (hasActiveLog) lock = 'session'
  return { on, lock }
}

/** Übungen, die es nur im Reha-Plan gibt (im Normalplan nie als Tauschoption). */
export function isRehabOnly(exerciseId) {
  return Object.values(REHAB_PROTOCOLS).some(p => (p.rehabOnly ?? []).includes(exerciseId))
}

/** Lastregel einer Übung in der aktuellen Phase (null = keine). */
export function rehabRule(rehab, exerciseId) {
  const proto = getProtocol(rehab)
  if (!proto || rehab?.active !== true) return null
  return proto.loadRules?.[rehab.phase ?? 1]?.[exerciseId] ?? null
}

const INHERITED_RULE_FIELDS = ['factor', 'setGoal', 'repsPerSet', 'minRIR']

/**
 * Wirksame Lastregel einer Übung im Slot (E10, M2): Lastregeln hängen am Slot. Steht eine
 * Übung als Tausch in einem Slot mit Lastregel (`e.rehabSlot` ≠ `e.id`), erbt sie Faktor,
 * Satzschema und Ziel-RIR des Slots; eigene Felder (rpe, tmCapPct …) bleiben erhalten.
 */
export function effectiveRule(rehab, exercise) {
  const own = rehabRule(rehab, exercise.id)
  const slotId = exercise.rehabSlot
  const slotRule = slotId && slotId !== exercise.id ? rehabRule(rehab, slotId) : null
  if (!slotRule) return own
  const merged = { ...own }
  for (const f of INHERITED_RULE_FIELDS) if (slotRule[f] != null) merged[f] = slotRule[f]
  return merged
}

/** Übung als Tausch in einem Slot markieren (Reha: Lastregel des Slots gilt). */
export function inSlot(exercise, slot) {
  return exercise.id === slot.id ? slot : { ...exercise, rehabSlot: slot.id }
}

/** Pflicht-Hinweis {title, detail} einer Übung oder null. */
export function rehabSetupNote(rehab, exerciseId) {
  return getProtocol(rehab)?.setupNotes?.[exerciseId] ?? null
}

/** Ist der TM dieser Übung im aktiven Reha-Modus eingefroren? */
export function isTmFrozen(rehab, exerciseId) {
  return rehab?.active === true && rehab.frozenTMs?.[exerciseId] !== undefined
}

/**
 * Welche IDs werden beim Einschalten eingefroren: ersetzte, gesperrte (alle Phasen)
 * und lastreduzierte (factor) IDs. Unveränderte Übungen (squat, deadlift, rdl, …) und
 * Ersatzübungen mit eigenem TM (db_floor_press, …) gehören NICHT dazu (E2).
 */
export function frozenIdsFor(protocolId = DEFAULT_REHAB_PROTOCOL) {
  const proto = REHAB_PROTOCOLS[protocolId]
  const ids = new Set()
  if (!proto) return ids
  for (const list of Object.values(proto.blocked ?? {})) list.forEach(id => ids.add(id))
  for (const list of Object.values(proto.gkOverrides ?? {})) list.forEach(o => ids.add(o.replaces))
  for (const rules of Object.values(proto.loadRules ?? {})) {
    for (const [id, r] of Object.entries(rules)) if (r.factor != null) ids.add(id)
  }
  return ids
}

/**
 * Plan-Override: wendet die Slot-Tabelle der Phase auf die Basis-Slots eines GK-Tages an.
 * Ersatz-Slots behalten die Position des Originals und tragen `rehabReplaces`.
 * Gesperrte Übungen, die kein Override trifft, fallen als Sicherheitsnetz heraus.
 */
export function applyRehabSlots(baseSlots, allExercises, day, rehab) {
  const proto = getProtocol(rehab)
  if (!proto) return baseSlots
  const phase = rehab.phase ?? 1
  const overrides = (proto.gkOverrides?.[phase] ?? []).filter(o => o.day === day)
  const blocked = blockedIds(rehab)
  const byId = Object.fromEntries(allExercises.map(e => [e.id, e]))
  const out = []
  for (const slot of baseSlots) {
    const o = overrides.find(x => x.replaces === slot.id)
    if (o) {
      if (o.use == null) continue
      if (o.use === slot.id) { out.push(slot); continue }
      const replacement = byId[o.use]
      if (replacement) out.push({ ...replacement, rehabReplaces: slot.id })
      continue
    }
    if (blocked.has(slot.id)) continue
    out.push(slot)
  }
  return out
}

/** Namen der Übungen, die in diesem Tag ersatzlos pausieren (Fußzeile der Plan-Karte). */
export function pausedSlotIds(rehab, day) {
  const proto = getProtocol(rehab)
  if (!proto || rehab?.active !== true) return []
  return (proto.gkOverrides?.[rehab.phase ?? 1] ?? [])
    .filter(o => o.day === day && o.use == null)
    .map(o => o.replaces)
}

/** Marker für Logs (Statistik, 6.7). */
export function rehabLogMarker(program, rehab) {
  return rehabInEffect(program, rehab) ? { protocol: rehab.protocol, phase: rehab.phase ?? 1 } : null
}

/**
 * Zusatzfelder eines Übungs-Logs im Reha-Modus. Ohne Reha: {} (Alt-Logs bleiben unverändert).
 * `e.rehabReplaces` stammt aus applyRehabSlots.
 */
export function rehabLogFields(program, rehab, exercise) {
  if (!rehabInEffect(program, rehab)) return {}
  const rule = effectiveRule(rehab, exercise)
  const note = rehabSetupNote(rehab, exercise.id)
  const fields = {}
  if (exercise.rehabReplaces) fields.replaces = exercise.rehabReplaces
  if (note) fields.rehabNote = note
  if (rule?.rpe != null) fields.rpe = rule.rpe
  if (rule?.repsLabel) fields.repsLabel = rule.repsLabel
  if (rule?.tmCapPct != null) fields.tmCapPct = rule.tmCapPct
  if (rule?.factor != null) fields.rehabFactor = rule.factor
  // Eingefroren: TM in frozenTMs ODER Tausch in einem Slot mit Lastfaktor (sein TM darf durch
  // die reduzierte Last nicht sinken/steigen).
  if (isTmFrozen(rehab, exercise.id) || rule?.factor != null) fields.tmFrozen = true
  return fields
}

/** Anzeigename der ersetzten Übung („Schrägbank“) — Fallback: Übungsname. */
export function replaceLabel(rehab, exerciseId, fallback = exerciseId) {
  return getProtocol(rehab)?.replaceLabels?.[exerciseId] ?? fallback
}

/** Wochenzähler seit Phasenstart (Woche 1 = erste 7 Tage). */
export function rehabWeek(rehab, now = Date.now()) {
  const start = rehab?.phaseStartedAt ?? rehab?.startedAt
  if (!start) return 1
  return Math.floor((now - start) / (7 * 86400000)) + 1
}

/** Taucht die ID im Protokoll als Ersatz/Regel auf (→ muss in der Übungstabelle existieren)? */
function rehabUsesId(protocolId, id) {
  const proto = REHAB_PROTOCOLS[protocolId]
  if (!proto) return false
  const uses = Object.values(proto.gkOverrides ?? {}).flat().map(o => o.use)
  return uses.includes(id) || id in (proto.notBefore ?? {})
}

// ─── Ein-/Ausschalten ────────────────────────────────────────────────────────

/** TMs aller einzufrierenden IDs, soweit die Übung existiert. */
export function snapshotFrozenTMs(exercises, protocolId = DEFAULT_REHAB_PROTOCOL) {
  const ids = frozenIdsFor(protocolId)
  const frozen = {}
  for (const e of exercises) if (ids.has(e.id)) frozen[e.id] = e.trainingMax
  return frozen
}

/**
 * Reha-Modus einschalten (nur Programm gk, keine offene Einheit — das prüft die UI).
 * Gemerkter Phasenstand eines früheren Laufs wird fortgesetzt; die TMs werden neu
 * eingefroren (sie können sich seit dem Ausschalten geändert haben).
 */
export async function enableRehab({ side = 'right', protocol = DEFAULT_REHAB_PROTOCOL, now = Date.now() } = {}) {
  if ((await getState('program')) !== 'gk') throw new Error('Reha-Modus gibt es nur im Ganzkörperplan')
  const prev = await getState(REHAB_KEY)
  if (prev?.active === true) return prev // S3: bereits aktiv → No-Op (frozenTMs bleiben)
  // Nach einem Backup-Import fehlen die Reha-Übungen, bis initDB neu läuft — hier nachziehen.
  let exercises = await db.exercises.toArray()
  const have = new Set(exercises.map(e => e.id))
  const needed = EXERCISES_SEED.filter(e => !have.has(e.id) && rehabUsesId(protocol, e.id))
  if (needed.length) {
    for (const e of needed) await db.exercises.put(e)
    exercises = await db.exercises.toArray()
  }
  const state = {
    active: true,
    protocol,
    phase: prev?.protocol === protocol ? prev.phase ?? 1 : 1,
    side,
    startedAt: prev?.protocol === protocol ? prev.startedAt ?? now : now,
    phaseStartedAt: prev?.protocol === protocol ? prev.phaseStartedAt ?? now : now,
    frozenTMs: snapshotFrozenTMs(exercises, protocol),
  }
  await setState(REHAB_KEY, state)
  return state
}

/**
 * Reha-Modus ausschalten: eingefrorene TMs werden zurückgeschrieben, falls sie sich
 * (z. B. durch manuelle Eingabe) verändert haben. Phasenstand bleibt gespeichert.
 */
export async function disableRehab() {
  const rehab = await getState(REHAB_KEY)
  if (!rehab?.active) return rehab ?? null
  for (const [id, tm] of Object.entries(rehab.frozenTMs ?? {})) {
    const ex = await db.exercises.get(id)
    if (ex && ex.trainingMax !== tm) await db.exercises.update(id, { trainingMax: tm })
  }
  const next = { ...rehab, active: false, endedAt: Date.now() }
  await setState(REHAB_KEY, next)
  return next
}
