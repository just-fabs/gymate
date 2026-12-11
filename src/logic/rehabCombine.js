import { getProtocol, statesOf } from './rehab'
import { REHAB_PROTOCOLS } from '../data/rehabProtocols'
import { dailyBlockDef, buildPlan, blockDurationS, normalizePrefs } from './rehabBlock'
import { rehabDay, dayDiff } from './rehabDay'

/**
 * „Reha täglich“ mit zwei Therapien (Vorlage Health-Coach §0.1): beide Blöcke nacheinander, Doppeltes nur einmal,
 * gemeinsamer Deckel ca. 15 Minuten. Rein — kein DB-Zugriff.
 *
 * Kürzungsregel (Vorlage §0.1, Entscheidung 11.12.2026): Übungen werden NICHT gelöscht und NICHT verkürzt
 * (keine Sätze, Haltezeiten oder Wiederholungen weniger), sondern auf „optional dazu“ gesetzt, bis der Pflichtteil
 * höchstens 15 Min hat. Reihenfolge, in der sie optional werden (Therapie A = vorn im Block, B = hinten):
 *   1. Dehnungen von B, von der letzten Übung der Tabelle nach vorn
 *   2. Dehnungen von A, ebenfalls von hinten
 *   3. Mobilisation von B, von hinten
 *   4. Mobilisation von A, von hinten
 * Mehr wird nie optional: Kern-Übungen (Isometrie, Kräftigung, exzentrisch, Aktivierung) bleiben auch über 15 Min
 * (`overCap`). Einstufung (Kern, Mobilisation, Dehnung) gilt allein die Spalte „Art“ der Vorlage (§0.1 (d), §0.2 Nr. 3):
 * `cls` je Übung in den Protokolldaten, keine Regel „erste zwei Übungen“. Wärme/Kühlen/Gehen
 * (`aside`) laufen nebenbei und zählen nie zur Zeit. Belastungsblöcke zählen nicht in den Deckel (eigene Dauer).
 * Mit nur einer Therapie gibt es keinen Deckel.
 */

export const CAP_S = 15 * 60

/** Bei Doppelungen steht die Übung in dieser Therapie (§0.2 Nr. 10: Bizeps-Block) und gilt bei Gleichstand ihre Dosis. */
const DEDUPE_PREFERRED = { iso_er: 'biceps_lhb' }

/**
 * Reihenfolge der Gruppen (UX 08 / Vorlage §0.2 Nr. 13): höherer letzter Schmerzwert zuerst (ohne Eintrag gilt 0); bei
 * Gleichstand die niedrigere Phase zuerst, dann die zuerst aktivierte. `pain` = { [protocolId]: 0–10 }.
 */
export function orderTherapies(states, pain = {}) {
  return [...states].sort((a, b) =>
    (pain[b.protocol] ?? 0) - (pain[a.protocol] ?? 0)
    || (a.phase ?? 1) - (b.phase ?? 1)
    || (a.activatedAt ?? 0) - (b.activatedAt ?? 0))
}

/** Letzter Schmerzwert je Therapie aus den Reha-Logs (neueste zuerst). Neue Logs: `painBy[protocol]`; alte: `painDuring` = Bizepssehne. */
export function lastPainByTherapy(logs) {
  const out = {}
  const sorted = [...(logs ?? [])].filter(l => l && l.block !== 'maintenance').sort((a, b) => (b.finishedAt ?? 0) - (a.finishedAt ?? 0) || String(b.date).localeCompare(String(a.date)))
  for (const l of sorted) {
    if (l.painBy) { for (const [p, v] of Object.entries(l.painBy)) if (out[p] == null && Number.isFinite(v)) out[p] = v }
    else if (Number.isFinite(l.painDuring) && !l.therapies) { if (out[l.protocol ?? 'biceps_lhb'] == null) out[l.protocol ?? 'biceps_lhb'] = l.painDuring }
  }
  return out
}

/** Heute dran? Nacken Phase 3: „täglich 1x oder jeden 2. Tag“ (Standard: jeden 2.) → `rhythmDays`. Ohne Logs: ja. */
export function isDailyDue(rehab, logs, now = Date.now()) {
  const def = dailyBlockDef(rehab, now)
  if (!def) return false
  if (!def.rhythmDays || def.rhythmDays <= 1 || !logs) return true
  const today = rehabDay(now)
  const mine = (logs ?? []).filter(l => l && l.block === 'daily' && !l.extra && l.date
    && (l.therapies ? l.therapies.includes(rehab.protocol) : (l.protocol ?? 'biceps_lhb') === rehab.protocol))
  const last = mine.map(l => l.date).sort().pop()
  return !last || dayDiff(last, today) >= def.rhythmDays
}

const dedupeKeyOf = (item, proto) => item.dedupeKey ?? proto?.dedupeKeys?.[item.key] ?? null
const doseS = it => (it.perSide ?? it.sets ?? 1) * (it.sideMult ?? 1) * (it.calcHoldS ?? it.holdS ?? 0)
const DOSE_FIELDS = ['sets', 'perSide', 'sideMult', 'sideLabels', 'sideTag', 'holdS', 'calcHoldS', 'restS', 'holdRange', 'rangeLabel', 'holdKey', 'effort', 'dose']

/** Plan-Einträge einer Therapie, mit Gruppe und Klasse (`cls` aus der Spalte „Art“; fehlt sie: Kern). */
function groupItems(state, prefs, now) {
  const def = dailyBlockDef(state, now)
  if (!def) return null
  const proto = getProtocol(state)
  const plan = buildPlan(state, prefs, null)
  return {
    def,
    items: plan.map(ex => ({ ...ex, protocol: state.protocol, cls: ex.cls ?? 'core', dedupeKey: dedupeKeyOf(ex, proto) })),
  }
}

/** Die optionalen Übungen einer Therapie (Bizepssehne: Pendeln, Thread the Needle) als Plan-Einträge (K1). */
function optionalItemsOf(state, prefs, now) {
  const def = dailyBlockDef(state, now)
  const proto = getProtocol(state)
  return (def?.optional ?? []).map(o => {
    const it = buildPlan(state, prefs, o.id).find(x => x.optional)
    return it ? { ...it, protocol: state.protocol, cls: 'mobil', chip: o.chip, when: o.when, dedupeKey: dedupeKeyOf(it, proto), userOptional: true } : null
  }).filter(Boolean)
}

/**
 * Doppelte Übungen (gleicher `dedupeKey`) nur einmal (§0.2 Nr. 10): im Block der bevorzugten Therapie (Bizeps), sonst an der
 * Stelle des ersten Vorkommens; es gilt die Dosis mit der höheren Gesamt-Haltezeit (Sätze × Haltezeit), bei Gleichstand die
 * der bevorzugten Therapie. Die Dosis wird als Ganzes übernommen, nie aus beiden gemischt.
 */
function dedupe(groups) {
  const seen = new Map() // key → { gi, ii }
  const removals = []
  for (let gi = 0; gi < groups.length; gi++) {
    groups[gi].items.forEach((it, ii) => {
      if (!it.dedupeKey) return
      const prev = seen.get(it.dedupeKey)
      if (!prev) { seen.set(it.dedupeKey, { gi, ii }); return }
      const first = groups[prev.gi].items[prev.ii]
      const pref = DEDUPE_PREFERRED[it.dedupeKey]
      const host = pref && it.protocol === pref ? it : first
      const other = host === it ? first : it
      const winner = doseS(other) > doseS(host) ? other : host
      const merged = { ...host, cls: 'core', forBoth: true, protocols: [first.protocol, it.protocol] }
      if (winner !== host) for (const f of DOSE_FIELDS) if (f in winner) merged[f] = winner[f]; else delete merged[f]
      const [hgi, hii] = host === it ? [gi, ii] : [prev.gi, prev.ii]
      const [ogi, oii] = host === it ? [prev.gi, prev.ii] : [gi, ii]
      groups[hgi].items[hii] = merged
      seen.set(it.dedupeKey, { gi: hgi, ii: hii })
      removals.push([ogi, oii])
    })
  }
  for (const [gi, ii] of removals.sort((a, b) => b[1] - a[1])) groups[gi].items.splice(ii, 1)
}

/** Optionale Einträge einer Therapie, die schon im Block stehen (z. B. Pendeln): nur einmal, mit der längeren Dauer (§0.2 Nr. 10). */
function foldOptionalDuplicates(groups, optionals) {
  return optionals.filter(o => {
    if (!o.dedupeKey) return true
    for (const g of groups) {
      const host = g.items.find(it => it.dedupeKey === o.dedupeKey)
      if (!host) continue
      if (doseS(o) > doseS(host)) {
        const idx = g.items.indexOf(host)
        const merged = { ...host, forBoth: true, protocols: [host.protocol, o.protocol] }
        for (const f of DOSE_FIELDS) if (f in o) merged[f] = o[f]; else delete merged[f]
        g.items[idx] = merged
      } else host.forBoth = true
      return false
    }
    return true
  })
}

/**
 * Kombinierter Tagesblock.
 * @param {object} p
 * @param {Array|object} p.rehab       aktive Therapien (Liste, Ansicht oder einzelner Zustand)
 * @param {object} [p.prefs]           Reha-Präferenzen (Haltezeiten …)
 * @param {object} [p.pain]            letzter Schmerzwert je Therapie (siehe lastPainByTherapy)
 * @param {Array}  [p.logs]            Reha-Logs (nur für Rhythmus „jeden 2. Tag“)
 * @param {string[]} [p.extraKeys]     gewählte „optional dazu“-Übungen (Plan-Key), hängen am Ende an
 * @param {number} [p.capS]            Deckel in Sekunden (Standard 15 Min)
 * @returns {{groups, optional, cut, chosen, plan, aside, totalS, totalWithExtrasS, capS, overCap, capped, order}}
 */
export function buildCombinedPlan({ rehab, prefs = null, pain = {}, logs = null, extraKeys = [], capS = CAP_S, now = Date.now() }) {
  const p = normalizePrefs(prefs)
  const states = statesOf(rehab).filter(r => r?.active === true && getProtocol(r) && isDailyDue(r, logs, now))
  const ordered = orderTherapies(states, pain)
  const groups = []
  for (const state of ordered) {
    const g = groupItems(state, p, now)
    if (g) groups.push({ protocol: state.protocol, state, items: g.items, def: g.def })
  }
  // Wärme, Kühlen, Gehen: nebenbei, nie in der Zeit; `walk` ist nur ein Alltagshinweis
  const aside = ordered.flatMap(state => (dailyBlockDef(state, now)?.aside ?? []).map(a => ({ ...a, protocol: state.protocol })))
  dedupe(groups)
  // K1: die optionalen Übungen der Bizepssehne (Pendeln, Thread the Needle) bleiben auch mit zwei Therapien erreichbar
  const userOptional = foldOptionalDuplicates(groups, ordered.flatMap(state => optionalItemsOf(state, p, now)))

  const timing = { switchS: 12 }
  const required = groups.map(g => ({ ...g, items: [...g.items] }))
  const optional = []
  const flatOf = gs => gs.flatMap(g => g.items)
  const capped = required.length >= 2
  let cut = 0 // wegen des Deckels aus dem Pflichtteil genommen (B7: nur dann „Passt heute nicht in 15 Min“)
  let total = blockDurationS(flatOf(required), timing)
  if (capped) {
    // A = vorn (höhere Schmerzstufe), B = hinten
    const order = []
    const B = required.length - 1
    const takeBackwards = (gi, cls) => {
      for (let i = required[gi].items.length - 1; i >= 0; i--) if (required[gi].items[i].cls === cls) order.push([gi, required[gi].items[i].key])
    }
    for (const cls of ['stretch', 'mobil']) for (let gi = B; gi >= 0; gi--) takeBackwards(gi, cls)
    for (const [gi, key] of order) {
      if (total <= capS) break
      const idx = required[gi].items.findIndex(it => it.key === key)
      if (idx < 0) continue
      const [item] = required[gi].items.splice(idx, 1)
      optional.push(item)
      cut += 1
      total = blockDurationS(flatOf(required), timing)
    }
  }
  if (capped) optional.push(...userOptional)
  const chosen = optional.filter(o => extraKeys.includes(o.key))
  const plan = [...flatOf(required), ...chosen]
  return {
    order: required.map(g => g.protocol),
    groups: required.map(g => ({
      protocol: g.protocol, phase: g.state.phase ?? 1, side: g.state.side ?? null, items: g.items,
      totalS: blockDurationS(g.items, timing),
    })),
    optional,
    cut,
    chosen,
    plan,
    aside,
    totalS: total,
    totalWithExtrasS: blockDurationS(plan, timing),
    capS,
    capped,
    // Kern allein über dem Deckel: nichts mehr kürzbar → Hinweis „Heute länger, Kern vor Zeitlimit“
    overCap: capped && total > capS,
  }
}

/**
 * „Phase-3-Block als Aufwärmer vor dem Training“ (Rücken, Nacken ab Phase 4; kein eigener Tagesblock).
 * → [{ protocol, items }] mit den Übungen des Quell-Blocks.
 */
export function warmupBlocks(rehab, prefs = null, now = Date.now()) {
  const out = []
  for (const state of statesOf(rehab).filter(r => r?.active === true)) {
    const proto = REHAB_PROTOCOLS[state.protocol]
    const w = proto?.warmupBlock
    if (!w || (state.phase ?? 1) < w.fromPhase) continue
    const src = proto.dailyBlock?.[w.sourcePhase]
    if (!src) continue
    out.push({ protocol: state.protocol, items: buildPlan({ ...state, phase: w.sourcePhase }, prefs, null).map(ex => ({ ...ex, protocol: state.protocol })) })
  }
  return out
}

// ─── Player: eine oder zwei Therapien ────────────────────────────────────────

const activeOf = rehab => statesOf(rehab).filter(r => r?.active === true && getProtocol(r))
export const isMultiRehab = rehab => activeOf(rehab).length > 1
/** Zustand der Therapie zu einer Übung (Fallback: erste aktive). */
export const stateForProtocol = (rehab, protocol) => activeOf(rehab).find(r => r.protocol === protocol) ?? activeOf(rehab)[0] ?? null

/**
 * Plan des Players/der Karte: eine Therapie → bisheriger Plan (`buildPlan`, mit der einen optionalen Übung),
 * zwei → kombinierter Block (Gruppen, Doppeltes einmal, Deckel; gewählte „optional dazu“ hängen an).
 */
export function planForRehab(rehab, prefs, optionalId = null, { pain = {}, logs = null, extraKeys = [], now = Date.now() } = {}) {
  if (isMultiRehab(rehab)) return buildCombinedPlan({ rehab: activeOf(rehab), prefs, pain, logs, extraKeys, now }).plan
  return buildPlan(activeOf(rehab)[0] ?? rehab, prefs, optionalId)
}
