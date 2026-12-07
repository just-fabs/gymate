import { db, getState, setState, EXERCISES_SEED } from '../db/database'
import { REHAB_PROTOCOLS, DEFAULT_REHAB_PROTOCOL } from '../data/rehabProtocols'
import { weekNumberBetween, rehabDay, addMonths } from './rehabDay'

/**
 * Reha-Modus (Inkrement A) — reine Logik + Ein-/Ausschalten.
 * Zustand: appState['rehab'] = null | {
 *   active, protocol, phase, side, startedAt, phaseStartedAt, frozenTMs: {id: tm},
 *   criteria: {kriteriumId: true}        (Haken der aktuellen Phase, Inkrement C)
 *   lastChange: {from, to, at, prev}     (letzter Phasenwechsel, für „Rückgängig“)
 *   loadReductions: {id: {factor, since}} (bestätigte Rückstufung „Last −10 %“)
 * }
 * appState['rehabMaintenance'] = null | { active, since, recommendedUntil }  („Reha-Erhalt“)
 * Nach dem Ausschalten bleibt der Zustand mit `active:false` stehen (Phasenstand).
 */

export const REHAB_KEY = 'rehab'
export const MAINTENANCE_KEY = 'rehabMaintenance'

export function getProtocol(rehab) {
  return REHAB_PROTOCOLS[rehab?.protocol ?? DEFAULT_REHAB_PROTOCOL] ?? null
}

/** Reha ist nur im Programm `gk` wirksam — bei jedem anderen Programm gilt der Normalplan. */
export function rehabInEffect(program, rehab) {
  return program === 'gk' && rehab?.active === true && getProtocol(rehab) != null
}

/** Gesperrte IDs der aktuellen Phase (Plan, Tausch, Nachtragen). */
export function blockedIds(rehab, now = Date.now()) {
  const proto = getProtocol(rehab)
  if (!proto || rehab?.active !== true) return new Set()
  const phase = rehab.phase ?? 1
  const ids = new Set(proto.blocked?.[phase] ?? [])
  // Phase 3: z. B. Dips erst ab Reha-Woche 8 (Wochen ab Reha-Start)
  for (const [id, week] of Object.entries(proto.blockedUntilWeek?.[phase] ?? {})) {
    if (rehabTotalWeek(rehab, now) < week) ids.add(id)
  }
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

const round3 = x => Math.round(x * 1000) / 1000

/** Anteil am eingefrorenen TM für Woche `week` ab Phasenstart (Start + Wochenschritt, gedeckelt). */
export function pctForWeek(rule, week) {
  // `freeFromWeek`: ab dieser Phasenwoche entfällt die Regel (100 %, Freigabe), z. B. Klimmzüge ab Woche 3
  if (rule.freeFromWeek != null && week >= rule.freeFromWeek) return 1
  const step = rule.weeklyStep ?? 0
  return round3(Math.min(rule.maxPct ?? 1, rule.pctOfFrozenTM + step * Math.max(0, week - 1)))
}

/**
 * Lastregel einer Übung in der aktuellen Phase (null = keine), mit aufgelösten Werten:
 *  - `pctOfFrozenTM`-Regel: `pct` (Woche ab Phasenstart). Bei pct < 1 setzt `factor` = pct und
 *    `frozenBaseTM` = eingefrorener TM (Arbeitsgewicht = frozenTM × pct × Intensität); bei pct ≥ 1
 *    entfällt der Faktor → die Autoregulation darf den TM wieder ändern (6.7).
 *  - bestätigte Rückstufung (`loadReductions`): `factor` wird mit dem Reduktionsfaktor multipliziert.
 */
export function rehabRule(rehab, exerciseId, now = Date.now()) {
  const proto = getProtocol(rehab)
  if (!proto || rehab?.active !== true) return null
  const base = proto.loadRules?.[rehab.phase ?? 1]?.[exerciseId] ?? null
  const red = rehab.loadReductions?.[exerciseId]?.factor
  // K9: `pctOfFrozenTM: 0` ist eine Regel (nur Körpergewicht), nicht „keine Regel“
  if (base?.pctOfFrozenTM == null && red == null) return base
  const rule = { ...(base ?? {}) }
  let factor = rule.factor ?? 1
  if (base?.pctOfFrozenTM != null) {
    rule.pct = pctForWeek(base, rehabWeek(rehab, now))
    if (rule.pct < 1) {
      factor = rule.pct
      const frozen = rehab.frozenTMs?.[exerciseId]
      if (frozen !== undefined) rule.frozenBaseTM = frozen
    }
  }
  if (red != null) { factor *= red; rule.reducedBy = red }
  if (factor < 1) rule.factor = round3(factor)
  return rule
}

const INHERITED_RULE_FIELDS = ['factor', 'setGoal', 'repsPerSet', 'minRIR']

/**
 * Wirksame Lastregel einer Übung im Slot (E10, M2): Lastregeln hängen am Slot. Steht eine
 * Übung als Tausch in einem Slot mit Lastregel (`e.rehabSlot` ≠ `e.id`), erbt sie Faktor,
 * Satzschema und Ziel-RIR des Slots; eigene Felder (rpe, tmCapPct …) bleiben erhalten.
 */
export function effectiveRule(rehab, exercise, now = Date.now()) {
  const own = rehabRule(rehab, exercise.id, now)
  const slotId = exercise.rehabSlot
  const slotRule = slotId && slotId !== exercise.id ? rehabRule(rehab, slotId, now) : null
  if (!slotRule) return own
  const merged = { ...own }
  // C4-S1: „nur Körpergewicht“ (Faktor 0, Klimmzüge/Dips) gilt für diese Übungen selbst — eine Ersatzübung
  // auf dem Platz erbt den Faktor nicht und behält ihr eigenes Plangewicht
  const bodyweightOnly = slotRule.factor === 0
  for (const f of INHERITED_RULE_FIELDS) if (slotRule[f] != null && !(f === 'factor' && bodyweightOnly)) merged[f] = slotRule[f]
  // K3: eine eigene Rückstufung („Last −10 %“) der getauschten Übung wirkt zusätzlich zum Slot-Faktor
  if (own?.reducedBy != null && slotRule.factor != null && !bodyweightOnly) merged.factor = round3(slotRule.factor * own.reducedBy)
  // C3-M2: der geerbte Slot-Faktor darf den eigenen Faktor der Übung nie anheben (Reduktion senkt nur)
  if (own?.factor != null && merged.factor != null && merged.factor > own.factor) merged.factor = own.factor
  return merged
}

/** Übung als Tausch in einem Slot markieren (Reha: Lastregel des Slots gilt). */
export function inSlot(exercise, slot) {
  return exercise.id === slot.id ? slot : { ...exercise, rehabSlot: slot.id }
}

/**
 * C4-M1: Platz je Log-Eintrag. Neue Logs tragen `slotId`; Alt-Logs ohne Feld werden über die
 * Plan-Zuordnung aufgelöst: Einträge, deren Übung selbst ein Platz ist, belegen ihn, die übrigen
 * (getauschte) Einträge belegen der Reihe nach die übrigen Plätze. Ergebnis: Array (Platz oder null).
 */
export function resolveEntrySlots(entries, slots) {
  const byId = Object.fromEntries(slots.map(s => [s.id, s]))
  const out = entries.map(en => (en.slotId && byId[en.slotId]) || null)
  const used = new Set(out.filter(Boolean).map(s => s.id))
  entries.forEach((en, i) => {
    if (!out[i] && !en.slotId && byId[en.exerciseId] && !used.has(en.exerciseId)) { out[i] = byId[en.exerciseId]; used.add(en.exerciseId) }
  })
  const free = slots.filter(s => !used.has(s.id))
  entries.forEach((en, i) => { if (!out[i] && !en.slotId && free.length) out[i] = free.shift() })
  return out
}

/**
 * C4-M1: Übungen einer laufenden Einheit mit ihrem Platz ({exLog, exercise}) — dieselbe Auflösung
 * wie der Plan vor dem Start (`inSlot`), damit Banner, Plan und „Last −10 %“ dieselbe Rechnung sehen.
 */
export function logEntriesInSlots(log, slots, exerciseById) {
  const entrySlots = resolveEntrySlots(log.exercises, slots)
  return log.exercises
    .map((exLog, i) => {
      const raw = exerciseById[exLog.exerciseId]
      if (!raw) return null
      return { exLog, exercise: entrySlots[i] ? inSlot(raw, entrySlots[i]) : raw }
    })
    .filter(Boolean)
}

/** Pflicht-Hinweis {title, detail} einer Übung oder null. */
export function rehabSetupNote(rehab, exerciseId) {
  const proto = getProtocol(rehab)
  return proto?.phaseSetupNotes?.[rehab?.phase ?? 1]?.[exerciseId] ?? proto?.setupNotes?.[exerciseId] ?? null
}

/**
 * Ist der TM dieser Übung im aktiven Reha-Modus eingefroren? Ab Phase 2 gilt er als freigegeben
 * (Autoregulation wieder erlaubt), sobald die Übung nicht gesperrt/ersetzt ist und keine Last-
 * reduktion mehr hat (Anteil 100 %, 6.7). Phase 1: wie bisher alles in `frozenTMs`.
 */
export function isTmFrozen(rehab, exerciseId, now = Date.now()) {
  if (rehab?.active !== true || rehab.frozenTMs?.[exerciseId] === undefined) return false
  return !isTmReleased(rehab, exerciseId, now)
}

export function isTmReleased(rehab, exerciseId, now = Date.now()) {
  if (rehab?.active !== true || (rehab.phase ?? 1) < 2) return false
  if (blockedIds(rehab, now).has(exerciseId)) return false
  const rule = rehabRule(rehab, exerciseId, now)
  return !(rule?.factor != null && rule.factor < 1)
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
    for (const [id, r] of Object.entries(rules)) if (r.factor != null || r.pctOfFrozenTM != null) ids.add(id)
  }
  return ids
}

/**
 * Plan-Override: wendet die Slot-Tabelle der Phase auf die Basis-Slots eines GK-Tages an.
 * Ersatz-Slots behalten die Position des Originals und tragen `rehabReplaces`.
 * Gesperrte Übungen, die kein Override trifft, fallen als Sicherheitsnetz heraus.
 */
export function applyRehabSlots(baseSlots, allExercises, day, rehab, now = Date.now()) {
  const proto = getProtocol(rehab)
  if (!proto) return baseSlots
  const phase = rehab.phase ?? 1
  const overrides = (proto.gkOverrides?.[phase] ?? []).filter(o => o.day === day)
  const blocked = blockedIds(rehab, now)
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
export function rehabLogFields(program, rehab, exercise, now = Date.now()) {
  if (!rehabInEffect(program, rehab)) return {}
  const rule = effectiveRule(rehab, exercise, now)
  const note = rehabSetupNote(rehab, exercise.id)
  const fields = {}
  if (exercise.rehabReplaces) fields.replaces = exercise.rehabReplaces
  if (note) fields.rehabNote = note
  if (rule?.reducedBy != null) fields.rehabReducedBy = rule.reducedBy
  if (rule?.rpe != null) fields.rpe = rule.rpe
  if (rule?.repsLabel) fields.repsLabel = rule.repsLabel
  if (rule?.tmCapPct != null) fields.tmCapPct = rule.tmCapPct
  if (rule?.factor != null) fields.rehabFactor = rule.factor
  // Eingefroren: TM in frozenTMs ODER Tausch in einem Slot mit Lastfaktor (sein TM darf durch
  // die reduzierte Last nicht sinken/steigen).
  if (isTmFrozen(rehab, exercise.id, now) || rule?.factor != null) fields.tmFrozen = true
  if (rule?.pct != null) fields.rehabPct = rule.pct
  return fields
}

/** Anzeigename der ersetzten Übung („Schrägbank“) — Fallback: Übungsname. */
export function replaceLabel(rehab, exerciseId, fallback = exerciseId) {
  return getProtocol(rehab)?.replaceLabels?.[exerciseId] ?? fallback
}

/** Wochenzähler seit Phasenstart (Woche 1 = erste 7 Reha-Tage; kalendarisch, DST-/Jahresgrenzen-fest). */
export function rehabWeek(rehab, now = Date.now()) {
  return weekNumberBetween(rehab?.phaseStartedAt ?? rehab?.startedAt, now)
}

/** Reha-Woche seit Reha-Start (für „Dips frühestens Woche 8“). */
export function rehabTotalWeek(rehab, now = Date.now()) {
  return weekNumberBetween(rehab?.startedAt ?? rehab?.phaseStartedAt, now)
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
    ...(prev?.protocol === protocol && prev.criteria ? { criteria: prev.criteria } : {}),
    ...(prev?.protocol === protocol && prev.loadReductions ? { loadReductions: prev.loadReductions } : {}),
  }
  await setState(REHAB_KEY, state)
  // Wieder aktive Reha ersetzt den „Reha-Erhalt“ (Phase 3 hängt den Erhaltungsblock ohnehin an)
  await db.appState.delete(MAINTENANCE_KEY)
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
    // Freigegebene Übungen (≥ 100 %, wieder per Autoregulation geführt) behalten ihren neuen TM
    if (isTmReleased(rehab, id)) continue
    const ex = await db.exercises.get(id)
    if (ex && ex.trainingMax !== tm) await db.exercises.update(id, { trainingMax: tm })
  }
  const next = { ...rehab, active: false, endedAt: Date.now() }
  await setState(REHAB_KEY, next)
  return next
}


// ─── Phasen, Kriterien, Seite (Inkrement C, 6.2) ─────────────────────────────

export const PHASES = [1, 2, 3]
export const REDUCTION_FACTOR = 0.9 // „Last −10 %“ (Rückstufung, 6.6)

/** Kriterien der aktuellen Phase mit Haken: [{ id, text, checked }]. */
export function phaseCriteria(rehab) {
  const list = getProtocol(rehab)?.phaseCriteria?.[rehab?.phase ?? 1] ?? []
  return list.map(c => ({ ...c, checked: rehab?.criteria?.[c.id] === true }))
}

/** „Weiter zur nächsten Phase“ nur mit allen Haken (Phase 3 hat kein Weiter, nur „Reha beenden“). */
export function canAdvancePhase(rehab) {
  if (rehab?.active !== true || (rehab.phase ?? 1) >= 3) return false
  const list = phaseCriteria(rehab)
  return list.length > 0 && list.every(c => c.checked)
}

export const openCriteriaCount = rehab => phaseCriteria(rehab).filter(c => !c.checked).length

/** Phasenzustand nach einem Wechsel (rein): Haken zurück, Phasenstart = jetzt, Reduktionen weg, Rückgängig-Stand. */
export function phaseChangeState(rehab, to, now = Date.now()) {
  const { lastChange: _drop, ...rest } = rehab
  return {
    ...rest,
    phase: to,
    phaseStartedAt: now,
    criteria: {},
    loadReductions: {},
    lastChange: {
      from: rehab.phase ?? 1, to, at: now,
      prev: {
        phaseStartedAt: rehab.phaseStartedAt ?? rehab.startedAt ?? now,
        criteria: rehab.criteria ?? {},
        loadReductions: rehab.loadReductions ?? {},
      },
    },
  }
}

/**
 * K6: alle Schreibpfade von `rehab`/`rehabCheck` laufen in einer Dexie-Transaktion über `appState`
 * (lesen → ändern → schreiben ohne Zwischenstand; zwei Tabs/Aufrufe verlieren sich nicht gegenseitig).
 * Innen nur Dexie-Aufrufe awaiten. Verschachtelt (z. B. applySuggestion → applyLoadReduction) ist erlaubt.
 */
// Dexie erkennt native async/await nur, wenn die Scope-Funktion selbst `async` ist (sonst PrematureCommitError).
export const atomic = fn => db.transaction('rw', db.appState, async () => await fn())

async function activeRehab() {
  const rehab = await getState(REHAB_KEY)
  if (rehab?.active !== true) throw new Error('Reha-Modus ist nicht aktiv')
  return rehab
}

/** Haken eines Kriteriums der aktuellen Phase setzen/entfernen (bleibt gespeichert). */
export const setCriterion = (id, checked, rehabIn = null) => atomic(() => setCriterionTx(id, checked, rehabIn))
async function setCriterionTx(id, checked, rehabIn) {
  const rehab = rehabIn ?? await activeRehab()
  if (!phaseCriteria(rehab).some(c => c.id === id)) throw new Error(`Unbekanntes Kriterium: ${id}`)
  const criteria = { ...(rehab.criteria ?? {}) }
  if (checked) criteria[id] = true
  else delete criteria[id]
  const next = { ...rehab, criteria }
  await setState(REHAB_KEY, next)
  return next
}

/** Phase wechseln. Vor: nur mit allen Haken; zurück: immer. Gleiche Phase = No-Op. */
export const changePhase = (to, opts = {}) => atomic(() => changePhaseTx(to, opts))
async function changePhaseTx(to, { now = Date.now() } = {}) {
  const rehab = await activeRehab()
  const from = rehab.phase ?? 1
  if (!PHASES.includes(to)) throw new Error('Phase muss 1, 2 oder 3 sein')
  if (to === from) return rehab
  if (to > from && !(to === from + 1 && canAdvancePhase(rehab))) {
    throw new Error('Weiter nur mit allen Haken, jeweils eine Phase')
  }
  const next = phaseChangeState(rehab, to, now)
  await setState(REHAB_KEY, next)
  return next
}

/** Letzten Phasenwechsel zurücknehmen (Phase, Phasenstart, Haken, Reduktionen wie vorher). */
export const undoPhaseChange = () => atomic(undoPhaseChangeTx)
async function undoPhaseChangeTx() {
  const rehab = await activeRehab()
  const lc = rehab.lastChange
  if (!lc) return rehab
  const { lastChange: _drop, ...rest } = rehab
  const next = {
    ...rest, phase: lc.from, phaseStartedAt: lc.prev.phaseStartedAt,
    criteria: lc.prev.criteria ?? {}, loadReductions: lc.prev.loadReductions ?? {},
  }
  await setState(REHAB_KEY, next)
  return next
}

/** Betroffene Seite ändern (E3/E9 (5)); auch im ausgeschalteten Phasenstand nicht nötig. */
export const setRehabSide = side => atomic(async () => {
  if (side !== 'right' && side !== 'left') throw new Error("Seite muss 'right' oder 'left' sein")
  const rehab = await activeRehab()
  const next = { ...rehab, side }
  await setState(REHAB_KEY, next)
  return next
})

// ─── Rückstufung „Last −10 %“ (nur nach Bestätigung, siehe rehabCheck.js) ───

/** Untergrenze des kumulierten Faktors: darunter gibt es kein weiteres „Last −10 %“ mehr (lead, C-M2). */
export const MIN_REDUCTION_FACTOR = 0.7

/** Kumulierter Faktor nach einer weiteren −10 %-Stufe (0,9 → 0,81 → 0,729), 3 Stellen. */
export const nextReductionFactor = (rehab, exerciseId) =>
  round3((rehab?.loadReductions?.[exerciseId]?.factor ?? 1) * REDUCTION_FACTOR)

/** Darf „Last −10 %“ für diese Übung noch angeboten/angewendet werden? */
export const canReduceLoad = (rehab, exerciseId) => nextReductionFactor(rehab, exerciseId) >= MIN_REDUCTION_FACTOR

export const applyLoadReduction = (exerciseId, now = Date.now()) => atomic(async () => {
  const rehab = await activeRehab()
  // C-M2: jede Stufe wirkt (0,9 × 0,9 …), nie ein stilles No-Op; unter der Untergrenze Fehler statt falscher Zusage
  if (!canReduceLoad(rehab, exerciseId)) throw new Error('Last ist schon bis zur Untergrenze reduziert')
  const next = {
    ...rehab,
    loadReductions: {
      ...(rehab.loadReductions ?? {}),
      [exerciseId]: { factor: nextReductionFactor(rehab, exerciseId), since: now },
    },
  }
  await setState(REHAB_KEY, next)
  return next
})

export const clearLoadReduction = exerciseId => atomic(async () => {
  const rehab = await activeRehab()
  const { [exerciseId]: _gone, ...rest } = rehab.loadReductions ?? {}
  const next = { ...rehab, loadReductions: rest }
  await setState(REHAB_KEY, next)
  return next
})

// ─── Reha-Erhalt (E9 (4), 6.7) ─────────────────────────────────────────────

/** Empfehlung „bis“: Reha-Start + 3 Monate (YYYY-MM-DD, Monatsende geklemmt). */
export function maintenanceRecommendedUntil(rehab, protocolId = rehab?.protocol ?? DEFAULT_REHAB_PROTOCOL) {
  const months = REHAB_PROTOCOLS[protocolId]?.maintenanceBlock?.recommendMonths ?? 3
  const start = rehab?.startedAt ?? rehab?.phaseStartedAt
  return start ? addMonths(rehabDay(start), months) : null
}

/** Reha beenden in Phase 3 → „Reha-Erhalt“: Reha-Modus aus (Normalplan), Erhaltungsblock läuft weiter. */
export async function endRehabToMaintenance({ now = Date.now() } = {}) {
  const rehab = await activeRehab()
  if ((rehab.phase ?? 1) !== 3) throw new Error('„Reha beenden → Erhalt“ gibt es nur in Phase 3')
  const ended = await disableRehab()
  const state = {
    active: true,
    since: now,
    recommendedUntil: maintenanceRecommendedUntil(rehab),
  }
  await setState(MAINTENANCE_KEY, state)
  return { rehab: ended, maintenance: state }
}

/** Erhaltungsblock ab-/anschalten (abschaltbar, 6.7). */
export async function setMaintenanceEnabled(enabled, { now = Date.now() } = {}) {
  const cur = await getState(MAINTENANCE_KEY)
  if (!cur) throw new Error('Kein Reha-Erhalt aktiv')
  const next = { ...cur, active: !!enabled, ...(enabled ? { offAt: null } : { offAt: now }) }
  await setState(MAINTENANCE_KEY, next)
  return next
}

/** Reha-Erhalt-Status für die UI: 'phase3' | 'erhalt' | null. */
export function maintenanceMode(program, rehab, maintenance) {
  if (program !== 'gk') return null
  if (rehab?.active === true && getProtocol(rehab) && (rehab.phase ?? 1) >= 3) return 'phase3'
  if (maintenance?.active === true) return 'erhalt'
  return null
}

/** Erhaltungsblock-Definition, wenn er heute vor diese GK-Einheit (Tag 1 = A, 2 = B) gehängt wird; sonst null. */
export function maintenanceBlockFor({ program, rehab, maintenance, day }) {
  const mode = maintenanceMode(program, rehab, maintenance)
  if (!mode) return null
  const def = REHAB_PROTOCOLS[rehab?.protocol ?? DEFAULT_REHAB_PROTOCOL]?.maintenanceBlock
  if (!def || !(def.attachDays ?? []).includes(day)) return null
  return { mode, ...def, recommendedUntil: maintenance?.recommendedUntil ?? maintenanceRecommendedUntil(rehab) }
}
