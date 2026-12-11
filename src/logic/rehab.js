import { db, getState, setState, EXERCISES_SEED } from '../db/database'
import { REHAB_PROTOCOLS, DEFAULT_REHAB_PROTOCOL } from '../data/rehabProtocols'
import { weekNumberBetween, rehabDay, addMonths } from './rehabDay'
import {
  REHAB_KEY, THERAPIES_KEY, MAX_ACTIVE_THERAPIES, migrateLegacyRehab,
  activeStates, statesOf, primaryOf, viewOf,
} from './rehabState'

export { REHAB_KEY, THERAPIES_KEY, MAX_ACTIVE_THERAPIES, statesOf, activeStates }

/**
 * Reha-Modus (Inkrement A) — reine Logik + Ein-/Ausschalten.
 * Zustand (seit „Reha-Therapien“): appState['rehabTherapies'] = { [protocolId]: Therapiezustand }, höchstens
 * zwei aktiv (Details und Migration vom alten Einzelzustand `rehab`: rehabState.js). Alle Funktionen, die
 * einen `rehab` bekommen, nehmen einen einzelnen Therapiezustand ODER die Ansicht/Liste mehrerer aktiver
 * (`statesOf`); mit einer Therapie ist das Verhalten unverändert. Therapiezustand = früherer Einzelzustand: {
 *   active, protocol, phase, side, startedAt, phaseStartedAt, frozenTMs: {id: tm},
 *   criteria: {kriteriumId: true}        (Haken der aktuellen Phase, Inkrement C)
 *   lastChange: {from, to, at, prev}     (letzter Phasenwechsel, für „Rückgängig“)
 *   loadReductions: {id: {factor, since}} (bestätigte Rückstufung „Last −10 %“)
 * }
 * appState['rehabMaintenance'] = null | { active, since, recommendedUntil }  („Reha-Erhalt“)
 * Nach dem Ausschalten bleibt der Zustand mit `active:false` stehen (Phasenstand).
 */

export const MAINTENANCE_KEY = 'rehabMaintenance'

export function getProtocol(rehab) {
  return REHAB_PROTOCOLS[rehab?.protocol ?? DEFAULT_REHAB_PROTOCOL] ?? null
}

/** Aktive Therapien (mit bekanntem Protokoll) einer Eingabe, in Aktivierungsreihenfolge. */
const actives = rehab => statesOf(rehab).filter(r => r?.active === true && getProtocol(r) != null)

/** Reha ist nur im Programm `gk` wirksam — bei jedem anderen Programm gilt der Normalplan. */
export function rehabInEffect(program, rehab) {
  return program === 'gk' && actives(rehab).length > 0
}

/**
 * Schlüssel der Tabellen einer Phase. Phase 4 („Zurück ins Training“) gilt nach Wochen: erst der
 * Wochen-Eintrag '4.n' (n = Woche ab Phasenstart, höchstens die letzte Woche), sonst '4', sonst nichts
 * — nie die Vorwoche (eine Sperre bliebe sonst unbemerkt hängen).
 */
export function phaseKeys(rehab, now = Date.now()) {
  const phase = rehab?.phase ?? 1
  if (phase !== 4) return [phase]
  const weeks = getProtocol(rehab)?.phase4Weeks ?? 1
  return [`4.${Math.min(weekNumberBetween(rehab?.phaseStartedAt ?? rehab?.startedAt, now), weeks)}`, 4]
}
export const atPhase = (table, keys) => {
  for (const k of keys) if (table?.[k] !== undefined) return table[k]
  return undefined
}

/** Gesperrte IDs der aktuellen Phase (Plan, Tausch, Nachtragen) — bei zwei Therapien die Vereinigung. */
export function blockedIds(rehab, now = Date.now()) {
  const out = new Set()
  for (const r of actives(rehab)) for (const id of blockedIdsOne(r, now)) out.add(id)
  return out
}

function blockedIdsOne(rehab, now) {
  const proto = getProtocol(rehab)
  if (!proto || rehab?.active !== true) return new Set()
  const phase = rehab.phase ?? 1
  const keys = phaseKeys(rehab, now)
  const ids = new Set(atPhase(proto.blocked, keys) ?? [])
  // Phase 3: z. B. Dips erst ab Reha-Woche 8 (Wochen ab Reha-Start)
  for (const [id, week] of Object.entries(proto.blockedUntilWeek?.[phase] ?? {})) {
    if (rehabTotalWeek(rehab, now) < week) ids.add(id)
  }
  for (const [id, from] of Object.entries(proto.notBefore ?? {})) if (phase < from) ids.add(id)
  // E10 (M1): auch die in dieser Phase ERSETZTEN Original-IDs sind gesperrt (z. B. barbell_rows
  // im landmine_row-Slot) — nie Tauschkandidat, nie im Plan. `use === replaces` ist kein Ersatz.
  for (const o of atPhase(proto.gkOverrides, keys) ?? []) if (o.use !== o.replaces) ids.add(o.replaces)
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
  // `startWeek`: Woche, in der `pctOfFrozenTM` gilt (Standard 1); danach +`weeklyStep` je Woche (§0.2 Nr. 15)
  return round3(Math.min(rule.maxPct ?? 1, rule.pctOfFrozenTM + step * Math.max(0, week - (rule.startWeek ?? 1))))
}

/**
 * Lastregel einer Übung in der aktuellen Phase (null = keine), mit aufgelösten Werten:
 *  - `pctOfFrozenTM`-Regel: `pct` (Woche ab Phasenstart). Bei pct < 1 setzt `factor` = pct und
 *    `frozenBaseTM` = eingefrorener TM (Arbeitsgewicht = frozenTM × pct × Intensität); bei pct ≥ 1
 *    entfällt der Faktor → die Autoregulation darf den TM wieder ändern (6.7).
 *  - bestätigte Rückstufung (`loadReductions`): `factor` wird mit dem Reduktionsfaktor multipliziert.
 */
export function rehabRule(rehab, exerciseId, now = Date.now()) {
  const states = actives(rehab)
  const list = states.map(r => rehabRuleOne(r, exerciseId, now))
  // B3: bei zwei Therapien nennt die Anzeige die Regel, die GEWINNT. Hat eine Regel einen Faktor, aber keinen Text
  // (Bizepssehne), bekommt sie als Kurzregel ihren Prozentwert — sonst fiele der Grund der anderen Therapie auf (falsches %).
  // Eine einzelne Therapie bleibt unverändert (Bizepssehne allein: keine Unterzeile, wie auf main).
  if (states.length > 1) {
    list.forEach((r, i) => {
      if (r && !r.why && r.factor != null && r.factor < 1) list[i] = { ...r, why: [{ protocol: states[i].protocol ?? DEFAULT_REHAB_PROTOCOL, short: `${Math.round(r.factor * 100)} %`, note: null }] }
    })
  }
  return mergeRules(list)
}

/** Kurzregel/Regel im Wortlaut einer Regel (für „Heute angepasst“, Plan-Unterzeile) mit Therapie. */
const whyOf = (rehab, base) => (base?.short || base?.note ? [{ protocol: rehab.protocol ?? DEFAULT_REHAB_PROTOCOL, short: base.short ?? null, note: base.note ?? null }] : null)

function rehabRuleOne(rehab, exerciseId, now) {
  const proto = getProtocol(rehab)
  if (!proto || rehab?.active !== true) return null
  const base = atPhase(proto.loadRules, phaseKeys(rehab, now))?.[exerciseId] ?? null
  const red = rehab.loadReductions?.[exerciseId]?.factor
  const why = whyOf(rehab, base)
  // K9: `pctOfFrozenTM: 0` ist eine Regel (nur Körpergewicht), nicht „keine Regel“
  if (base?.pctOfFrozenTM == null && red == null) return why ? { ...base, why } : base
  const rule = { ...(base ?? {}), ...(why ? { why } : {}) }
  let factor = rule.factor ?? 1
  if (base?.pctOfFrozenTM != null) {
    rule.pct = pctForWeek(base, rehabWeek(rehab, now))
    // B9: Ist der Aufbau bei 100 % (Freigabe), steht der Hinweis der Beschränkung („Körpergewicht“, „ohne Zusatzgewicht“) nicht mehr da
    if (rule.pct >= 1) { delete rule.short; delete rule.note; delete rule.why }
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

const defined = v => v != null
const minOf = vals => Math.min(...vals)
const maxOf = vals => Math.max(...vals)

/**
 * Zwei Therapien, eine Übung: je Wert die STRENGERE Regel (§0.1). Faktor/Sätze/Wiederholungen/RPE/TM-Deckel:
 * der kleinere (bei zwei Lastfaktoren der kleinere, nicht das Produkt); Ziel-RIR: der größere. Eine einzelne
 * Regel bleibt unverändert (gleiches Objekt). Gründe (`why`) stehen strengste zuerst.
 */
export function mergeRules(rules) {
  const list = rules.filter(Boolean)
  if (list.length <= 1) return list[0] ?? null
  const pick = (f, fn) => { const v = list.map(r => r[f]).filter(defined); return v.length ? fn(v) : undefined }
  const out = {}
  for (const f of ['factor', 'setGoal', 'repsPerSet', 'rpe', 'tmCapPct', 'pct', 'reducedBy']) {
    const v = pick(f, minOf)
    if (v !== undefined) out[f] = v
  }
  const rir = pick('minRIR', maxOf)
  if (rir !== undefined) out.minRIR = rir
  const label = list.find(r => r.repsLabel)?.repsLabel
  if (label) out.repsLabel = label
  // Basis-TM der Prozent-Rückkehr: von der Regel mit dem kleineren Faktor, sonst von irgendeiner
  const lead = [...list].sort((a, b) => (a.factor ?? 1) - (b.factor ?? 1)).find(r => r.frozenBaseTM != null)
  if (lead) out.frozenBaseTM = lead.frozenBaseTM
  const why = list
    .map((r, i) => ({ r, i }))
    .sort((a, b) => (a.r.factor ?? 1) - (b.r.factor ?? 1) || a.i - b.i)
    .flatMap(x => x.r.why ?? [])
  if (why.length) out.why = why
  return out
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
  for (const f of INHERITED_RULE_FIELDS) {
    if (slotRule[f] == null || (f === 'factor' && bodyweightOnly)) continue
    // Ziel-RIR: die strengere (höhere) von eigener Regel und Slot-Regel
    merged[f] = f === 'minRIR' && own?.minRIR != null ? Math.max(own.minRIR, slotRule.minRIR) : slotRule[f]
  }
  // Gründe beider Regeln (Slot und eigene) für „Heute angepasst“
  if (slotRule.why || own?.why) merged.why = [...(own?.why ?? []), ...(slotRule.why ?? []).filter(w => !(own?.why ?? []).some(o => o.protocol === w.protocol && o.short === w.short))]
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
  return rehabSetupNotes(rehab, exerciseId)[0] ?? null
}

/** Alle Pflicht-Hinweise zur Übung (je Therapie einer), `protocol` nennt den Grund („Reha-Regel · Rücken“). */
export function rehabSetupNotes(rehab, exerciseId) {
  const out = []
  for (const r of actives(rehab)) {
    const proto = getProtocol(r)
    const note = atPhase(proto?.phaseSetupNotes, phaseKeys(r))?.[exerciseId] ?? proto?.setupNotes?.[exerciseId] ?? null
    if (note) out.push(r.protocol ? { ...note, protocol: r.protocol } : note)
  }
  return out
}

/**
 * Ist der TM dieser Übung im aktiven Reha-Modus eingefroren? Ab Phase 2 gilt er als freigegeben
 * (Autoregulation wieder erlaubt), sobald die Übung nicht gesperrt/ersetzt ist und keine Last-
 * reduktion mehr hat (Anteil 100 %, 6.7). Phase 1: wie bisher alles in `frozenTMs`.
 */
export function isTmFrozen(rehab, exerciseId, now = Date.now()) {
  // Zwei Therapien: eingefroren, sobald EINE Therapie den TM festhält
  return statesOf(rehab).some(r => r?.active === true && r.frozenTMs?.[exerciseId] !== undefined && !isTmReleased(r, exerciseId, now))
}

/** Einzelner Therapiezustand: ist der TM dieser Übung für diese Therapie freigegeben? */
export function isTmReleased(rehab, exerciseId, now = Date.now()) {
  if (rehab?.active !== true) return false
  // Bizepssehne: Phase 1 hält wie bisher alles fest. Die neuen Therapien frieren nur ersetzte, gesperrte und
  // lastreduzierte IDs ein — unveränderte Übungen steigern normal, auch in Phase 1 (RT-S1, Entscheidung Fabian)
  if ((rehab.phase ?? 1) < 2 && !getProtocol(rehab)?.releaseInPhase1) return false
  if (blockedIdsOne(rehab, now).has(exerciseId)) return false
  const rule = rehabRuleOne(rehab, exerciseId, now)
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
  const states = actives(rehab)
  if (!states.length) return baseSlots
  // Nacheinander je Therapie (Aktivierungsreihenfolge); danach darf nichts übrig bleiben, was irgendeine
  // aktive Therapie sperrt (Ersatz muss in ALLEN Therapien erlaubt sein, §0.1)
  const out = states.reduce((slots, r) => applyOne(slots, allExercises, day, r, now), baseSlots)
  if (states.length === 1) return out
  const blocked = blockedIds(rehab, now)
  return out.filter(slot => !blocked.has(slot.id))
}

function applyOne(baseSlots, allExercises, day, rehab, now) {
  const proto = getProtocol(rehab)
  if (!proto) return baseSlots
  const keys = phaseKeys(rehab, now)
  const overrides = (atPhase(proto.gkOverrides, keys) ?? []).filter(o => o.day === day)
  const blocked = blockedIdsOne(rehab, now)
  const byId = Object.fromEntries(allExercises.map(e => [e.id, e]))
  const out = []
  for (const slot of baseSlots) {
    // Slot, den eine frühere Therapie schon ersetzt hat: die Regeln dieser Therapie gelten für das Original
    const origin = slot.rehabReplaces ?? slot.id
    const o = overrides.find(x => x.replaces === origin)
    if (o) {
      if (o.use == null) continue
      if (o.use === origin) { if (!(slot.rehabReplaces && blocked.has(slot.id))) out.push(slot); continue }
      if (slot.rehabReplaces) {
        // beide ersetzen dasselbe Original: der frühere Ersatz bleibt, wenn diese Therapie ihn erlaubt,
        // sonst der eigene — und der nur, wenn er die frühere Sperre nicht verletzt (das prüft applyRehabSlots)
        if (o.use === slot.id || !blocked.has(slot.id)) { out.push(slot); continue }
      }
      const replacement = byId[o.use]
      if (replacement) out.push({ ...replacement, rehabReplaces: origin })
      continue
    }
    if (blocked.has(slot.id)) continue
    out.push(slot)
  }
  return out
}

/** Namen der Übungen, die in diesem Tag ersatzlos pausieren (Fußzeile der Plan-Karte). */
export function pausedSlotIds(rehab, day, now = Date.now()) {
  const ids = []
  for (const r of actives(rehab)) {
    for (const o of atPhase(getProtocol(r)?.gkOverrides, phaseKeys(r, now)) ?? []) {
      if (o.day === day && o.use == null && !ids.includes(o.replaces)) ids.push(o.replaces)
    }
  }
  return ids
}

/** Marker für Logs (Statistik, 6.7). */
export function rehabLogMarker(program, rehab) {
  if (!rehabInEffect(program, rehab)) return null
  const list = actives(rehab)
  const first = { protocol: list[0].protocol, phase: list[0].phase ?? 1 }
  // Mit zwei Therapien nennt der Marker beide (Statistik, spätere Auswertung); mit einer wie bisher
  return list.length > 1 ? { ...first, therapies: list.map(r => ({ protocol: r.protocol, phase: r.phase ?? 1 })) } : first
}

/**
 * Zusatzfelder eines Übungs-Logs im Reha-Modus. Ohne Reha: {} (Alt-Logs bleiben unverändert).
 * `e.rehabReplaces` stammt aus applyRehabSlots.
 */
export function rehabLogFields(program, rehab, exercise, now = Date.now()) {
  if (!rehabInEffect(program, rehab)) return {}
  const rule = effectiveRule(rehab, exercise, now)
  const notes = rehabSetupNotes(rehab, exercise.id)
  const note = notes[0] ?? null
  const fields = {}
  if (exercise.rehabReplaces) fields.replaces = exercise.rehabReplaces
  if (note) fields.rehabNote = note
  if (notes.length > 1) fields.rehabNotes = notes
  if (rule?.why) fields.rehabWhy = rule.why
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
  for (const r of actives(rehab)) {
    const label = getProtocol(r)?.replaceLabels?.[exerciseId]
    if (label) return label
  }
  return getProtocol(statesOf(rehab)[0])?.replaceLabels?.[exerciseId] ?? fallback
}

/** Wochenzähler seit Phasenstart (Woche 1 = erste 7 Reha-Tage; kalendarisch, DST-/Jahresgrenzen-fest). */
export function rehabWeek(rehab, now = Date.now()) {
  return weekNumberBetween(rehab?.phaseStartedAt ?? rehab?.startedAt, now)
}

/** Reha-Woche seit Reha-Start (für „Dips frühestens Woche 8“). */
export function rehabTotalWeek(rehab, now = Date.now()) {
  return weekNumberBetween(rehab?.startedAt ?? rehab?.phaseStartedAt, now)
}

// ─── Zustand lesen/schreiben ─────────────────────────────────────────────────

/**
 * Karte aller Therapien. Fehlt `rehabTherapies` (Altbestand, Alt-Backup vor dem ersten initDB), wird der alte
 * Einzelzustand `rehab` im Speicher überführt; geschrieben wird immer die neue Form (und der alte Schlüssel entfernt).
 */
export async function readTherapies() {
  const map = await getState(THERAPIES_KEY)
  if (map) return map
  return migrateLegacyRehab(await getState(REHAB_KEY))
}

async function saveTherapies(map) {
  await setState(THERAPIES_KEY, map)
  if ((await getState(REHAB_KEY)) !== undefined) await db.appState.delete(REHAB_KEY)
}

/** Ansicht für Oberflächen/Logik, die einen einzelnen `rehab` erwarten (siehe `viewOf`). */
export async function getRehabView() {
  return viewOf(await readTherapies()) ?? null
}

/** Aktive Therapien in Aktivierungsreihenfolge. */
export async function getActiveTherapies() {
  return activeStates(await readTherapies())
}

/** Eine Therapie (aktiv ODER gestoppt, mit Phasenstand) oder null. */
export async function getTherapy(protocol) {
  return (await readTherapies())[protocol] ?? null
}

async function putTherapy(protocol, state) {
  const map = await readTherapies()
  const next = await refreshFreedTMs(map[protocol], state)
  await saveTherapies({ ...map, [protocol]: next })
  return next
}

/**
 * RT2-M1: Jede Zustandsänderung einer aktiven Therapie (Phase, Rückstufung, Rückgängig, Haken …) schreibt für alle
 * Übungen, die der ALTE Zustand gerade freigibt (Autoregulation lief, der TM darf gestiegen sein), den aktuellen TM
 * in `frozenTMs`. Hält der neue Zustand die Übung fest, ist das der TM von genau diesem Zeitpunkt; Beenden, „Reha aus“
 * und „Statt …“ stellen ihn dann nie unter den freien Fortschritt zurück. Zurückgestellt wird nur, was festgehalten war.
 */
async function refreshFreedTMs(old, state) {
  if (old?.active !== true || state?.active !== true || !state.frozenTMs) return state
  let frozenTMs = null
  for (const id of Object.keys(state.frozenTMs)) {
    if (!isTmReleased(old, id)) continue
    const ex = await db.exercises.get(id)
    if (ex && ex.trainingMax !== state.frozenTMs[id]) (frozenTMs ??= { ...state.frozenTMs })[id] = ex.trainingMax
  }
  return frozenTMs ? { ...state, frozenTMs } : state
}

/** Aktive Therapie wählen: `protocol` oder (ohne Angabe) die erste aktive. */
function pickActive(map, protocol = null) {
  const list = activeStates(map)
  const state = protocol ? list.find(r => r.protocol === protocol) : list[0]
  if (!state) throw new Error('Reha-Modus ist nicht aktiv')
  return state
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

const OPEN_SESSION_ERROR = 'Während der Einheit nicht änderbar. Erst abschließen oder verwerfen.'

/** Offene (nicht abgeschlossene) Trainingseinheit? — Plan-ändernde Aktionen sind dann gesperrt (RT-39). */
export async function hasOpenWorkout() {
  return (await db.workoutLogs.filter(l => l && l.completed !== true).toArray()).length > 0
}
async function assertNoOpenWorkout() {
  if (await hasOpenWorkout()) throw new Error(OPEN_SESSION_ERROR)
}

/** Seite prüfen/normalisieren je Therapie: none → null, lr → right|left (Vorbelegung rechts), lrb → Pflichtangabe. */
export function normalizeSide(protocolId, side) {
  const mode = REHAB_PROTOCOLS[protocolId]?.sideMode ?? 'lr'
  if (mode === 'none') return null
  if (mode === 'lr') {
    if (side == null) return REHAB_PROTOCOLS[protocolId]?.sideDefault ?? 'right'
    if (side !== 'right' && side !== 'left') throw new Error("Seite muss 'right' oder 'left' sein")
    return side
  }
  if (!['right', 'left', 'both'].includes(side)) throw new Error('Seite wählen: rechts, links oder beide')
  return side
}

/**
 * Therapie aktivieren (höchstens zwei gleichzeitig). Nur Programm gk; Phasenstand einer früheren Zeit
 * (pausiert/beendet) wird fortgesetzt, außer `phase` ist angegeben (Startphase wählbar, Vorbelegung 1).
 * `replace`: „Statt <Therapie>“ — nur wenn genau EINE aktiv ist; bei zwei aktiven gibt es keinen direkten
 * Tausch (erst eine beenden). Die TMs gesperrter/ersetzter/lastreduzierter Übungen werden eingefroren.
 */
async function startTherapyTx({ protocol = DEFAULT_REHAB_PROTOCOL, side, phase, replace = null, now = Date.now() } = {}) {
  if ((await getState('program')) !== 'gk') throw new Error('Reha-Modus gibt es nur im Ganzkörperplan')
  const proto = REHAB_PROTOCOLS[protocol]
  if (!proto) throw new Error(`Unbekannte Therapie: ${protocol}`)
  let map = await readTherapies()
  if (map[protocol]?.active === true) return map[protocol] // S3: bereits aktiv → No-Op (frozenTMs bleiben)
  const maxPhase = proto.maxPhase ?? 3
  if (phase != null && !(Number.isInteger(phase) && phase >= 1 && phase <= maxPhase)) throw new Error(`Phase muss 1 bis ${maxPhase} sein`)
  const normSide = normalizeSide(protocol, side)
  const count = activeStates(map).length
  if (replace) {
    if (count >= MAX_ACTIVE_THERAPIES) throw new Error('Erst eine Therapie beenden')
    if (!map[replace]?.active) throw new Error(`${replace} ist nicht aktiv`)
    map = await endTherapyTx(replace, { now })
  } else if (count >= MAX_ACTIVE_THERAPIES) throw new Error('Erst eine Therapie beenden')

  // Nach einem Backup-Import fehlen die Reha-Übungen, bis initDB neu läuft — hier nachziehen.
  let exercises = await db.exercises.toArray()
  const have = new Set(exercises.map(e => e.id))
  const needed = EXERCISES_SEED.filter(e => !have.has(e.id) && rehabUsesId(protocol, e.id))
  if (needed.length) {
    for (const e of needed) await db.exercises.put(e)
    exercises = await db.exercises.toArray()
  }
  const prev = map[protocol] ?? null
  const startPhase = phase ?? prev?.phase ?? 1
  const samePhase = prev != null && startPhase === (prev.phase ?? 1)
  const frozenTMs = snapshotFrozenTMs(exercises, protocol)
  // Hält die andere aktive Therapie dieselbe ID schon fest, gilt ihr gemerkter TM (der TM der Übung ist ja eingefroren)
  // — aber nur, wenn die andere sie WIRKLICH festhält; ist die Übung dort frei (TM evtl. gestiegen), gilt der aktuelle TM (RT2-M1)
  for (const other of activeStates(map)) {
    for (const [id, tm] of Object.entries(other.frozenTMs ?? {})) if (id in frozenTMs && !isTmReleased(other, id)) frozenTMs[id] = tm
  }
  const state = {
    active: true,
    protocol,
    phase: startPhase,
    ...(normSide != null ? { side: normSide } : {}),
    startedAt: prev?.startedAt ?? now,
    phaseStartedAt: samePhase ? prev.phaseStartedAt ?? now : now,
    activatedAt: now,
    frozenTMs,
    ...(samePhase && prev.criteria ? { criteria: prev.criteria } : {}),
    ...(samePhase && prev.loadReductions ? { loadReductions: prev.loadReductions } : {}),
  }
  await saveTherapies({ ...map, [protocol]: state })
  // Wieder aktive Bizepssehne ersetzt den „Reha-Erhalt“ (Phase 3 hängt den Erhaltungsblock ohnehin an)
  if (protocol === DEFAULT_REHAB_PROTOCOL) await db.appState.delete(MAINTENANCE_KEY)
  return state
}

/** TMs einer gestoppten Therapie zurückschreiben (außer freigegebene und von der anderen Therapie festgehaltene). */
async function restoreTMs(state, stillActive, now) {
  for (const [id, tm] of Object.entries(state.frozenTMs ?? {})) {
    // Freigegebene Übungen (≥ 100 %, wieder per Autoregulation geführt) behalten ihren neuen TM
    if (isTmReleased(state, id, now)) continue
    if (stillActive.some(o => o.frozenTMs?.[id] !== undefined && !isTmReleased(o, id, now))) continue
    const ex = await db.exercises.get(id)
    if (ex && ex.trainingMax !== tm) await db.exercises.update(id, { trainingMax: tm })
  }
}

/** Eine Therapie beenden (Phasenstand bleibt gespeichert, TMs kommen zurück). Gibt die neue Karte zurück. */
async function endTherapyTx(protocol, { now = Date.now() } = {}) {
  const map = await readTherapies()
  const state = pickActive(map, protocol)
  const others = activeStates(map).filter(r => r.protocol !== state.protocol)
  await restoreTMs(state, others, now)
  const next = { ...map, [state.protocol]: { ...state, active: false, endedAt: now, endedReason: 'ended' } }
  await saveTherapies(next)
  return next
}

/** Reha-Modus aus: alle aktiven Therapien pausieren (Phasenstand bleibt), TMs zurück. Gibt den Hauptzustand zurück. */
async function pauseAllTx({ now = Date.now() } = {}) {
  const map = await readTherapies()
  const list = activeStates(map)
  if (!list.length) return viewOf(map) ?? null
  const next = { ...map }
  for (const r of list) {
    await restoreTMs(r, [], now)
    next[r.protocol] = { ...r, active: false, endedAt: now }
  }
  await saveTherapies(next)
  return next[list[0].protocol]
}

const atomicEx = fn => db.transaction('rw', db.appState, db.exercises, db.workoutLogs, async () => await fn())

/** Therapie starten (guarded: nicht bei offener Einheit). Siehe startTherapyTx. */
export const startTherapy = opts => atomicEx(async () => { await assertNoOpenWorkout(); return startTherapyTx(opts) })

/** Therapie beenden (guarded). Die übrige aktive Therapie bleibt unverändert. */
export const endTherapy = (protocol, opts = {}) => atomicEx(async () => {
  await assertNoOpenWorkout()
  const next = await endTherapyTx(protocol, opts)
  return next[protocol]
})

/** Reha-Modus ausschalten (guarded): alle aktiven Therapien pausieren. */
export const pauseAllTherapies = (opts = {}) => atomicEx(async () => { await assertNoOpenWorkout(); return pauseAllTx(opts) })

/**
 * Einzel-Aufrufe wie bisher (Einstellungen/Reha-Schalter mit einer Therapie): `enableRehab` aktiviert, `disableRehab`
 * pausiert alle aktiven. Ungeprüft gegenüber offener Einheit (die Oberfläche sperrt den Schalter dann selbst).
 */
export async function enableRehab({ side, protocol = DEFAULT_REHAB_PROTOCOL, phase, now = Date.now() } = {}) {
  return atomicEx(() => startTherapyTx({ protocol, side, phase, now }))
}

export async function disableRehab() {
  const map = await readTherapies()
  if (!activeStates(map).length) return viewOf(map) ?? null
  return atomicEx(() => pauseAllTx())
}


// ─── Phasen, Kriterien, Seite (Inkrement C, 6.2) ─────────────────────────────

export const PHASES = [1, 2, 3]
/** Letzte Phase der Therapie: 3 (Bizepssehne) bzw. 4 („Zurück ins Training“ mit Wochen). */
export const maxPhaseOf = rehab => getProtocol(rehab)?.maxPhase ?? 3
/** Phasen einer Therapie als Liste. */
export const phasesOf = rehab => Array.from({ length: maxPhaseOf(rehab) }, (_, i) => i + 1)
export const REDUCTION_FACTOR = 0.9 // „Last −10 %“ (Rückstufung, 6.6)

/** Kriterien der aktuellen Phase mit Haken: [{ id, text, checked }]. */
export function phaseCriteria(rehab) {
  const list = getProtocol(rehab)?.phaseCriteria?.[rehab?.phase ?? 1] ?? []
  return list.map(c => ({ ...c, checked: rehab?.criteria?.[c.id] === true }))
}

/** „Weiter zur nächsten Phase“ nur mit allen Haken (Phase 3 hat kein Weiter, nur „Reha beenden“). */
export function canAdvancePhase(rehab) {
  if (rehab?.active !== true || (rehab.phase ?? 1) >= maxPhaseOf(rehab)) return false
  const list = phaseCriteria(rehab)
  return list.length > 0 && list.every(c => c.checked)
}

/**
 * „Therapie abschließen“ (UX 4.4 Punkt 5): letzte Phase („Zurück ins Training“), letzte Woche erreicht und das
 * Wechselkriterium („… ohne Beschwerden → Therapie beenden“) abgehakt. Die App beendet nie von selbst.
 */
/**
 * Frühestens in dieser Phase-4-Woche lässt sich die Therapie abschließen (§0.2 Nr. 15): mindestens `phase4Weeks`; bei
 * Nacken, Infraspinatus und Tennisarm (`finishNeedsFullFactors`) erst, wenn alle Aufbau-Faktoren 100 % erreicht haben.
 * Unterer Rücken: letzte Tabellenwoche (der Aufbau läuft danach weiter, Hinweis „Aufbau“).
 */
export function phase4MinWeeks(proto) {
  const base = proto?.phase4Weeks ?? 1
  if (!proto?.finishNeedsFullFactors) return base
  let full = base
  for (const [key, rules] of Object.entries(proto.loadRules ?? {})) {
    if (String(key).split('.')[0] !== '4') continue
    for (const r of Object.values(rules)) {
      if (r.pctOfFrozenTM == null || !(r.weeklyStep > 0)) continue
      const w = (r.startWeek ?? 1) + Math.ceil(Math.round(((1 - r.pctOfFrozenTM) / r.weeklyStep) * 1000) / 1000)
      full = Math.max(full, w)
    }
  }
  return full
}

export function canFinishTherapy(rehab, now = Date.now()) {
  if (rehab?.active !== true) return false
  const proto = getProtocol(rehab)
  if (!proto?.phase4Weeks || (rehab.phase ?? 1) !== maxPhaseOf(rehab)) return false
  if (weekNumberBetween(rehab.phaseStartedAt ?? rehab.startedAt, now) < phase4MinWeeks(proto)) return false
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
// workoutLogs gehört in den Scope: Phasenwechsel/Seite prüfen „offene Einheit“ in derselben Transaktion.
export const atomic = fn => db.transaction('rw', db.appState, db.workoutLogs, db.exercises, async () => await fn())

async function activeRehab(protocol = null) {
  return pickActive(await readTherapies(), protocol)
}

/** Aktive Therapie lesen, ändern, speichern — für Schreibpfade anderer Module (Rückstufung …). In `atomic` aufrufen. */
export async function updateTherapy(fn, protocol = null) {
  const rehab = await activeRehab(protocol)
  const next = await fn(rehab)
  await putTherapy(rehab.protocol, next)
  return next
}

/** Haken eines Kriteriums der aktuellen Phase setzen/entfernen (bleibt gespeichert). */
export const setCriterion = (id, checked, rehabIn = null, protocol = null) => atomic(() => setCriterionTx(id, checked, rehabIn, protocol))
async function setCriterionTx(id, checked, rehabIn, protocol) {
  const rehab = rehabIn ?? await activeRehab(protocol)
  if (!phaseCriteria(rehab).some(c => c.id === id)) throw new Error(`Unbekanntes Kriterium: ${id}`)
  const criteria = { ...(rehab.criteria ?? {}) }
  if (checked) criteria[id] = true
  else delete criteria[id]
  const next = { ...rehab, criteria }
  await putTherapy(rehab.protocol, next)
  return next
}

/** Phase wechseln. Vor: nur mit allen Haken; zurück: immer. Gleiche Phase = No-Op. */
export const changePhase = (to, opts = {}) => atomic(() => changePhaseTx(to, opts))
async function changePhaseTx(to, { now = Date.now(), protocol = null } = {}) {
  const rehab = await activeRehab(protocol)
  const from = rehab.phase ?? 1
  const max = maxPhaseOf(rehab)
  if (!Number.isInteger(to) || to < 1 || to > max) throw new Error(`Phase muss 1 bis ${max} sein`)
  if (to === from) return rehab
  // Phasenwechsel bei offener Einheit gesperrt (RT-39): der Plan der Einheit stammt aus den Regeln beim Start
  await assertNoOpenWorkout()
  if (to > from && !(to === from + 1 && canAdvancePhase(rehab))) {
    throw new Error('Weiter nur mit allen Haken, jeweils eine Phase')
  }
  const next = phaseChangeState(rehab, to, now)
  await putTherapy(rehab.protocol, next)
  return next
}

/** Letzten Phasenwechsel zurücknehmen (Phase, Phasenstart, Haken, Reduktionen wie vorher). */
export const undoPhaseChange = (protocol = null) => atomic(() => undoPhaseChangeTx(protocol))
async function undoPhaseChangeTx(protocol = null) {
  const rehab = await activeRehab(protocol)
  const lc = rehab.lastChange
  if (!lc) return rehab
  await assertNoOpenWorkout()
  const { lastChange: _drop, ...rest } = rehab
  const next = {
    ...rest, phase: lc.from, phaseStartedAt: lc.prev.phaseStartedAt,
    criteria: lc.prev.criteria ?? {}, loadReductions: lc.prev.loadReductions ?? {},
  }
  await putTherapy(rehab.protocol, next)
  return next
}

/** Betroffene Seite ändern (E3/E9 (5)); auch im ausgeschalteten Phasenstand nicht nötig. */
export const setRehabSide = (side, protocol = null) => atomic(async () => {
  const rehab = await activeRehab(protocol)
  const norm = normalizeSide(rehab.protocol, side ?? 'invalid')
  if (norm == null) throw new Error('Diese Therapie hat keine Seite')
  await assertNoOpenWorkout()
  const next = { ...rehab, side: norm }
  await putTherapy(rehab.protocol, next)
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

export const applyLoadReduction = (exerciseId, now = Date.now(), protocol = null) => atomic(async () => {
  const rehab = await activeRehab(protocol)
  // C-M2: jede Stufe wirkt (0,9 × 0,9 …), nie ein stilles No-Op; unter der Untergrenze Fehler statt falscher Zusage
  if (!canReduceLoad(rehab, exerciseId)) throw new Error('Last ist schon bis zur Untergrenze reduziert')
  const next = {
    ...rehab,
    loadReductions: {
      ...(rehab.loadReductions ?? {}),
      [exerciseId]: { factor: nextReductionFactor(rehab, exerciseId), since: now },
    },
  }
  await putTherapy(rehab.protocol, next)
  return next
})

export const clearLoadReduction = (exerciseId, protocol = null) => atomic(async () => {
  const rehab = await activeRehab(protocol)
  const { [exerciseId]: _gone, ...rest } = rehab.loadReductions ?? {}
  const next = { ...rehab, loadReductions: rest }
  await putTherapy(rehab.protocol, next)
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
  // Der Erhaltungsblock gehört zur Bizepssehne: nur sie wird beendet, eine zweite aktive Therapie läuft weiter
  const rehab = await activeRehab(DEFAULT_REHAB_PROTOCOL)
  if ((rehab.phase ?? 1) !== 3) throw new Error('„Reha beenden → Erhalt“ gibt es nur in Phase 3')
  const ended = (await endTherapy(DEFAULT_REHAB_PROTOCOL, { now }))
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

/** Aktive Therapie mit Erhaltungsblock in Phase ≥ 3 (heute nur die Bizepssehne) oder undefined. */
const maintenanceHolder = rehab => actives(rehab).find(r => getProtocol(r)?.maintenanceBlock && (r.phase ?? 1) >= 3)

/** Reha-Erhalt-Status für die UI: 'phase3' | 'erhalt' | null. */
export function maintenanceMode(program, rehab, maintenance) {
  if (program !== 'gk') return null
  if (maintenanceHolder(rehab)) return 'phase3'
  if (maintenance?.active === true) return 'erhalt'
  return null
}

/** Erhaltungsblock-Definition, wenn er heute vor diese GK-Einheit (Tag 1 = A, 2 = B) gehängt wird; sonst null. */
export function maintenanceBlockFor({ program, rehab, maintenance, day }) {
  const mode = maintenanceMode(program, rehab, maintenance)
  if (!mode) return null
  const holder = maintenanceHolder(rehab)
  const def = REHAB_PROTOCOLS[holder?.protocol ?? DEFAULT_REHAB_PROTOCOL]?.maintenanceBlock
  if (!def || !(def.attachDays ?? []).includes(day)) return null
  return { mode, ...def, recommendedUntil: maintenance?.recommendedUntil ?? maintenanceRecommendedUntil(holder ?? rehab) }
}
