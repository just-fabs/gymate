import { REHAB_PROTOCOLS, THERAPY_ORDER } from '../data/rehabProtocols'
import { blockedIds, effectiveRule, activeStates, statesOf, MAX_ACTIVE_THERAPIES, phaseKeys, atPhase, rehabWeek, maxPhaseOf, canFinishTherapy, phase4MinWeeks } from './rehab'

/**
 * Anzeige-Logik der Therapie-Auswahl (UX-Spec „Reha-Therapien“): Feld, Liste, Aktivieren, Beenden,
 * „Heute angepasst“. Rein — kein DB-Zugriff. Texte im Wortlaut der Spec.
 */

export const OPEN_SESSION_LINE = 'Während der Einheit nicht änderbar. Erst abschließen oder verwerfen.'
export const LOCKED_LINE = 'Erst eine Therapie beenden'
export const SAVE_ERROR = 'Das hat nicht geklappt. Bitte noch einmal versuchen.'

const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa']
/** „Mo 7.12.“ */
export const dayLabel = ts => { const d = new Date(ts); return `${WD[d.getDay()]} ${d.getDate()}.${d.getMonth() + 1}.` }
const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString()

export const protoOf = id => REHAB_PROTOCOLS[id] ?? null
// Listenname laut Spec (RT-3); das Protokoll führt für die Bizepssehne noch den Zusatz „(lange Sehne)“
const LIST_NAMES = { biceps_lhb: 'Bizepssehne' }
export const labelOf = id => LIST_NAMES[id] ?? protoOf(id)?.label ?? id
export const shortOf = id => protoOf(id)?.shortLabel ?? labelOf(id)
export const phaseName = (id, n) => protoOf(id)?.phaseLabels?.[n] ?? ''
export const SIDE_TEXT = { right: 'rechts', left: 'links', both: 'beide' }
export const sideText = side => SIDE_TEXT[side] ?? null

/** „die Schulter“ / „den Rücken“ … (Lead-Text und Rückfrage). */
const BODY_ACC = { Rücken: 'den Rücken', Nacken: 'den Nacken', Schulter: 'die Schulter', Ellenbogen: 'den Ellenbogen' }
const BODY_NOM = { Rücken: 'der Rücken', Nacken: 'der Nacken', Schulter: 'die Schulter', Ellenbogen: 'der Ellenbogen' }
export const bodyAcc = id => BODY_ACC[bodyPartOf(id)] ?? 'die Stelle'
export const bodyNom = id => BODY_NOM[bodyPartOf(id)] ?? 'die Stelle'
export const bodyPartOf = id => protoOf(id)?.bodyPart ?? 'Schulter' // Bizepssehne: Schulter

/** Körperstelle mit Seite („rechte Schulter“, „beide Ellenbogen“, „Rücken“). */
export function bodyPartText(state) {
  const part = bodyPartOf(state.protocol)
  const side = protoOf(state.protocol)?.sideMode === 'none' ? null : state.side
  if (!side) return part
  const plural = { Schulter: 'Schultern', Ellenbogen: 'Ellenbogen' }[part]
  const single = { Schulter: 'Schulter', Ellenbogen: 'Ellenbogen' }[part]
  if (!single) return part
  if (side === 'both') return `beide ${plural}`
  const adj = single === 'Schulter' ? (side === 'left' ? 'linke' : 'rechte') : (side === 'left' ? 'linker' : 'rechter')
  return `${adj} ${single}`
}

/** Seiten-Optionen je Therapie: none → [], lr → Links/Rechts, lrb → Rechts/Links/Beide (Pflicht); beide mit Vorbelegung rechts. */
export function sideOptions(id) {
  const mode = protoOf(id)?.sideMode ?? 'lr'
  if (mode === 'none') return { mode, options: [], preset: null, required: false }
  if (mode === 'lr') return { mode, options: [['right', 'Rechts'], ['left', 'Links']], preset: protoOf(id)?.sideDefault ?? 'right', required: false }
  // lrb (Infraspinatus, Tennisarm): Pflichtauswahl mit Vorbelegung „rechts“ (Vorlage §0, Entscheidung Fabian 11.12.2026; RT-S3), änderbar
  return { mode, options: [['right', 'Rechts'], ['left', 'Links'], ['both', 'Beide']], preset: protoOf(id)?.sideDefault ?? 'right', required: true }
}

const paused = s => s && s.active !== true && s.endedReason !== 'ended'

// ─── Schalter-Zeile ──────────────────────────────────────────────────────────

/** Feld bei „an“: Oberzeile, Wert, aria-label. */
export function fieldView(actives) {
  const list = actives ?? []
  if (list.length >= 2) {
    const names = list.map(s => shortOf(s.protocol))
    return {
      kicker: `Reha-Modus · ${list.length} Therapien`,
      value: names.join(' + '),
      aria: `${list.length} Therapien: ${list.map(s => labelOf(s.protocol)).join(' und ')}. Ändern`,
    }
  }
  const id = list[0]?.protocol
  return { kicker: 'Reha-Modus · Therapie', value: labelOf(id), aria: `Therapie: ${labelOf(id)}. Ändern` }
}

/** Unterzeile bei „aus“: „Aus · pausiert: Rücken, Infraspinatus“ / „Aus · Therapie wählen“. */
export function offSubline(map) {
  const names = THERAPY_ORDER.filter(id => paused(map?.[id])).map(shortOf)
  return names.length ? `Aus · pausiert: ${names.join(', ')}` : 'Aus · Therapie wählen'
}

// ─── Liste ───────────────────────────────────────────────────────────────────

/** Statuszeile einer aktiven Therapie. */
export function activeStatus(s, now = Date.now()) {
  const side = protoOf(s.protocol)?.sideMode === 'none' ? null : sideText(s.side)
  const since = s.startedAt ? (sameDay(s.startedAt, now) ? 'seit heute' : `seit ${dayLabel(s.startedAt)}`) : null
  // Spec 03: „Aktiv · Phase 2 · Subakut · seit Mo 7.12.“; mit Seite „Aktiv · Phase 1 · rechts · seit heute“ (ohne Phasenname)
  const phase = `Phase ${s.phase ?? 1}${!side && phaseName(s.protocol, s.phase ?? 1) ? ` · ${phaseName(s.protocol, s.phase ?? 1)}` : ''}`
  return ['Aktiv', phase, side, since].filter(Boolean).join(' · ')
}

/**
 * Fünf Zeilen der Liste in Fabians Reihenfolge.
 * kind: 'active' | 'paused' | 'none'; locked: Grund-Zeile oder null; status: Statuszeile oder null.
 */
export function therapyRows(map, { hasOpenSession = false, now = Date.now() } = {}) {
  const activeCount = activeStates(map).length
  return THERAPY_ORDER.filter(id => protoOf(id)).map(id => {
    const s = map?.[id]
    const kind = s?.active === true ? 'active' : paused(s) ? 'paused' : 'none'
    const full = kind !== 'active' && activeCount >= MAX_ACTIVE_THERAPIES
    let status = null
    let locked = null
    if (kind === 'active') {
      status = activeStatus(s, now)
    } else if (hasOpenSession) {
      locked = 'session'
    } else if (full) {
      locked = 'full'
      status = kind === 'paused' ? `Pausiert · ${LOCKED_LINE}` : LOCKED_LINE
    } else if (kind === 'paused') {
      status = `Pausiert · zuletzt Phase ${s.phase ?? 1}${sideText(s.side) && protoOf(id).sideMode !== 'none' ? `, ${sideText(s.side)}` : ''}`
    }
    return { id, label: labelOf(id), short: shortOf(id), kind, locked, status, aria: `${labelOf(id)}${status ? `. ${status}` : ''}` }
  })
}

/** Fußtext der Liste. */
export function listFooter(map, { hasOpenSession = false } = {}) {
  if (hasOpenSession) return null
  const n = activeStates(map).length
  if (n >= MAX_ACTIVE_THERAPIES) return 'Beenden geht in der Phase der Therapie: Zeile antippen.'
  return 'Bei zwei Therapien gilt je Übung die strengere Regel. Der tägliche Block bleibt bei etwa 15 Minuten.'
}

export function listLead(map) {
  return activeStates(map).length === 0
    ? 'Wähle, wofür dein Plan angepasst wird. Bis zu zwei gleichzeitig.'
    : 'Bis zu zwei gleichzeitig. Jede hat ihre eigene Phase.'
}

// ─── Aktivieren ──────────────────────────────────────────────────────────────

/** Startwerte des Aktivieren-Schritts (Phase 1 vorgewählt, bei pausierter Therapie der gespeicherte Stand). */
export function activateDefaults(id, map) {
  const s = map?.[id]
  const opts = sideOptions(id)
  const wasPaused = paused(s)
  return {
    phase: wasPaused ? (s.phase ?? 1) : 1,
    side: wasPaused && opts.options.some(([v]) => v === s.side) ? s.side : opts.preset,
    mode: 'add', // 'add' | 'replace'
    savedLine: wasPaused
      ? `Zuletzt Phase ${s.phase ?? 1} · ${phaseName(id, s.phase ?? 1)}${s.endedAt ? `, bis ${dayLabel(s.endedAt)}` : ''}`
      : null,
  }
}

/** Phasen-Tasten (Bizepssehne 1–3, sonst 1–4). */
export const phaseButtons = id => Array.from({ length: protoOf(id)?.maxPhase ?? 3 }, (_, i) => i + 1)

/** Knopf unten im Aktivieren-Schritt. */
export function activateButton({ id, side, mode, otherId }) {
  const need = sideOptions(id).required && !side
  if (need) return { label: 'Erst Seite wählen', disabled: true }
  if (mode === 'replace' && otherId) return { label: `${shortOf(id)} starten, ${shortOf(otherId)} beenden`, disabled: false }
  return { label: `${labelOf(id)} starten`, disabled: false }
}

/** Toast nach Start/Tausch. */
export function startToast({ id, phase, replacedId }) {
  return replacedId ? `${shortOf(id)} gestartet, ${shortOf(replacedId)} beendet` : `${labelOf(id)} gestartet · Phase ${phase}`
}

// ─── Plan: gesperrt / angepasst ──────────────────────────────────────────────

/** Gesperrt-Zeile: „3 gesperrt: Squat, RDL, Cable Crunch“ (mehr als vier: „… und 3 weitere“). */
export function lockedLine(names) {
  if (!names?.length) return null
  const shown = names.length > 4 ? `${names.slice(0, 3).join(', ')} und ${names.length - 3} weitere` : names.join(', ')
  return { count: names.length, text: shown }
}

/** Gründe je Therapie für gesperrte Übungen: „Unterer Rücken, Phase 2 · Infraspinatus, Phase 1“. */
export function blockReasons(states, id, now = Date.now()) {
  return statesOf(states).filter(s => s?.active === true && blockedIds(s, now).has(id)).map(s => `${labelOf(s.protocol)}, Phase ${s.phase ?? 1}`)
}

/** Namen der gesperrten Übungen des Tages: Basis-Slots, die gesperrt und nicht ersetzt sind. */
export function lockedForDay(baseSlots, slots, rehab, now = Date.now(), extraIds = []) {
  const blocked = new Set([...blockedIds(rehab, now), ...extraIds])
  const replaced = new Set((slots ?? []).map(s => s.rehabReplaces).filter(Boolean))
  const inPlan = new Set((slots ?? []).map(s => s.id))
  return (baseSlots ?? []).filter(s => !inPlan.has(s.id) && !replaced.has(s.id) && blocked.has(s.id))
}

/** Unterzeile einer angepassten Übung: „3 × 5 · nur schmerzfrei · Rücken“ (Regel-Teil gesondert, damit er `muted` sein kann). */
export function ruleLine(rehab, exercise, now = Date.now()) {
  const rule = effectiveRule(rehab, exercise, now)
  const why = rule?.why?.[0]
  if (!why) return null
  return { rule: why.short ?? null, therapy: shortOf(why.protocol) }
}

/** Abschnitte von „Heute angepasst“ (UX 07). entries = Plan-Zeilen { id, name, exercise, replaces } */
export function adjustedSheet({ rehab, entries, lockedSlots, exerciseNames = {}, dayText = 'Ganzkörper', now = Date.now() }) {
  const list = statesOf(rehab).filter(r => r?.active === true)
  const locked = (lockedSlots ?? []).map(s => ({ id: s.id, name: s.name, reason: blockReasons(list, s.id, now).join(' · ') }))
  const adjusted = []
  for (const e of entries ?? []) {
    if (!e.exercise) continue
    const rule = effectiveRule(list, e.exercise, now)
    const whys = rule?.why ?? []
    if (!whys.length && !e.replaces) continue
    const main = whys[0]
    adjusted.push({
      id: e.id,
      name: e.name,
      instead: e.replaces ? (exerciseNames[e.replaces] ?? e.replaces) : null,
      note: main?.note ?? main?.short ?? null,
      reason: main ? `${labelOf(main.protocol)}, Phase ${list.find(s => s.protocol === main.protocol)?.phase ?? 1}` : null,
      under: whys.slice(1).map(w => `${shortOf(w.protocol)}${w.short ? `: ${w.short}` : ''}`).join(' · ') || null,
    })
  }
  const hints = list.flatMap(s => (protoOf(s.protocol)?.ampelHints ?? []).map(t => `${shortOf(s.protocol)}: ${t}`))
  const lead = list.length > 1
    ? `${dayText} · je Übung gilt die strengere Regel.`
    : `${dayText} · ${labelOf(list[0]?.protocol)}, Phase ${list[0]?.phase ?? 1}.`
  return { lead, locked, adjusted, hints }
}

// ─── Phasen-Zeile je Therapie ───────────────────────────────────────────────

/** Phasen-Zeile unter dem Start-Knopf: „Rücken · Phase 2 · Subakut“ / „Kriterien für Phase 3“ / „0 von 1“. */
export function therapyPhaseRow(s, criteria, now = Date.now()) {
  const phase = s.phase ?? 1
  const max = maxPhaseOf(s)
  const proto = protoOf(s.protocol)
  const weeks = proto?.phase4Weeks ? phase4MinWeeks(proto) : undefined
  const isLast = phase >= max
  const checked = criteria.filter(c => c.checked).length
  const title = [shortOf(s.protocol), `Phase ${phase}`, isLast && weeks ? `Woche ${Math.min(rehabWeek(s, now), weeks)} von ${weeks}` : phaseName(s.protocol, phase)].filter(Boolean).join(' · ')
  return {
    title,
    sub: isLast ? (weeks ? phaseName(s.protocol, phase) : 'Reha beenden') : `Kriterien für Phase ${phase + 1}`,
    counter: !isLast && criteria.length ? `${checked} von ${criteria.length}` : null,
    hot: checked > 0,
  }
}

/** „Woche 21 · Rücken Phase 2 · Infraspinatus Phase 1“ / „Woche 21 · Unterer Rücken, Phase 2“. */
export function weekSubline(week, actives) {
  if (actives.length > 1) return `Woche ${week} · ${actives.map(s => `${shortOf(s.protocol)} Phase ${s.phase ?? 1}`).join(' · ')}`
  const s = actives[0]
  return `Woche ${week} · ${labelOf(s.protocol)}, Phase ${s.phase ?? 1}`
}

// ─── Beenden ────────────────────────────────────────────────────────────────

/** Texte der Rückfrage „<Eintrag> beenden?“ / „abschließen?“. */
export function endView({ state, others, comingBack, now = Date.now() }) {
  const id = state.protocol
  const finishing = canFinishTherapy(state, now)
  const word = finishing ? 'abschließen' : 'beenden'
  const names = comingBack ?? []
  const back = names.length > 3 ? `${names.slice(0, 2).join(', ')} und ${names.length - 2} weitere kommen zurück` : names.length ? `${names.length === 1 ? `${names[0]} kommt` : `${names.slice(0, -1).join(', ')} und ${names.at(-1)} kommen`} zurück` : 'Dein Plan wird wieder normal'
  const phase = state.phase ?? 1
  return {
    title: `${labelOf(id)} ${word}?`,
    lead: `Die Anpassungen für ${bodyAcc(id)} fallen ab der nächsten Einheit weg.`,
    backTitle: back,
    backText: ['Mit deinem gespeicherten Training Max (TM) von vor der Reha.',
      others?.length ? `${shortOf(others[0].protocol)} läuft weiter, seine Regeln gelten weiter.` : 'Danach ist der Reha-Modus aus.'].join(' '),
    open: !finishing && phase < maxPhaseOf(state) ? { title: `Phase ${phase} ist noch nicht abgeschlossen`, text: `Wenn ${bodyNom(id)} noch zieht, ist das zu früh. Dein Phasenstand bleibt gespeichert.` } : null,
    confirm: finishing ? 'Abschließen' : 'Beenden',
  }
}

/** Ausschalten-Rückfrage: Namen der pausierenden Therapien. */
export function pauseLine(actives) {
  const names = actives.map(s => shortOf(s.protocol))
  return `${names.length > 1 ? `${names.slice(0, -1).join(', ')} und ${names.at(-1)}` : names[0]} pausieren`
}

export function phaseKeysOf(s, now = Date.now()) { return phaseKeys(s, now) }
export { atPhase }

/** Was sich im Plan ändert: Namen der Übungen im Ganzkörperplan (gesperrt/angepasst) für Phase `phase`. */
export function previewPlanChange(id, phase, exercises, now = Date.now(), base = {}) {
  const proto = REHAB_PROTOCOLS[id]
  const gk = new Map(exercises.filter(e => e.gkDays?.length).map(e => [e.id, e.name]))
  const state = { active: true, protocol: id, phase, phaseStartedAt: now, startedAt: now, ...base }
  const keys = phaseKeys(state, now)
  const swapIds = (atPhase(proto?.gkOverrides, keys) ?? []).filter(o => o.use != null).map(o => o.replaces)
  // Ersetzte Übungen sind „angepasst“ (Ersatz im Slot), nicht „gesperrt“
  const blocked = [...blockedIds(state, now)].filter(x => gk.has(x) && !swapIds.includes(x)).map(x => gk.get(x))
  const rules = atPhase(proto?.loadRules, keys) ?? {}
  const adjusted = Object.entries(rules).filter(([x, r]) => gk.has(x) && (r.factor != null || r.short || r.setGoal != null || r.minRIR != null || r.pctOfFrozenTM != null)).map(([x]) => gk.get(x))
  const swaps = swapIds.map(x => gk.get(x)).filter(Boolean)
  return { blocked: [...new Set(blocked)], adjusted: [...new Set([...swaps, ...adjusted])], restored: [...new Set([...blocked, ...swaps])] }
}

/** Namen für „… kommen zurück“ beim Beenden: gesperrte und ersetzte Übungen dieser Therapie, die keine andere aktive Therapie weiter hält. */
export function comingBackNames(state, others, exercises, now = Date.now()) {
  const gk = new Map(exercises.filter(e => e.gkDays?.length).map(e => [e.id, e.name]))
  const held = new Set()
  for (const o of others ?? []) {
    for (const x of blockedIds(o, now)) held.add(x)
    for (const ov of atPhase(protoOf(o.protocol)?.gkOverrides, phaseKeys(o, now)) ?? []) held.add(ov.replaces)
  }
  const mine = new Set(blockedIds(state, now))
  for (const ov of atPhase(protoOf(state.protocol)?.gkOverrides, phaseKeys(state, now)) ?? []) mine.add(ov.replaces)
  return [...mine].filter(x => gk.has(x) && !held.has(x)).map(x => gk.get(x))
}

/** „Was gerade anders ist“ im Phasen-Screen (1–3 Sätze aus Ampel und App-Hinweis der Vorlage, kein neuer Inhalt). */
export function phaseBulletsOf(state, exercises, now = Date.now()) {
  const { blocked, adjusted } = previewPlanChange(state.protocol, state.phase ?? 1, exercises, now, { phaseStartedAt: state.phaseStartedAt, startedAt: state.startedAt })
  const proto = protoOf(state.protocol)
  const out = []
  if (blocked.length) out.push(`Gesperrt: ${blocked.join(', ')}`)
  if (adjusted.length) out.push(`Angepasst: ${adjusted.join(', ')}`)
  for (const h of proto?.ampelHints ?? []) out.push(h)
  if (proto?.painRuleExtra) out.push(proto.painRuleExtra)
  return out.slice(0, 3)
}

/** Warnzeichen je aktiver Therapie (wörtlich aus den Protokolldaten); bei einer Therapie ohne Abschnittskopf. */
export function warnSections(states) {
  const list = (states ?? []).filter(Boolean)
  if (list.length <= 1) return null
  return list.map(s => ({ title: labelOf(s.protocol), items: protoOf(s.protocol)?.warnings ?? [] }))
}
export const warnItems = states => (states ?? []).flatMap(s => protoOf(s.protocol)?.warnings ?? [])

/** Schmerz-Fragen am Ende des Kurzblocks: je Körperstelle (und Seite) eine; gleiche Stelle → eine Frage (RT-35). */
export function painGroups(states) {
  const out = []
  for (const s of (states ?? []).filter(Boolean)) {
    const key = bodyPartText(s)
    const title = key.charAt(0).toUpperCase() + key.slice(1)
    const g = out.find(x => x.key === title)
    if (g) { g.protocols.push(s.protocol); g.entries.push(labelOf(s.protocol)) } else out.push({ key: title, title, protocols: [s.protocol], entries: [labelOf(s.protocol)] })
  }
  return out
}

/** Lesezeile unter dem Raster: „2 von 10 · unter der Grenze von 3“. */
export const painReadLine = (v, limit = 3) => `${v} von 10 · ${v > limit ? 'über' : 'unter'} der Grenze von ${limit}`

/** Gruppenkopf auf dem Bereit-Screen: „Unterer Rücken · Phase 2 · rechts“. */
export function groupHead(g) {
  const side = protoOf(g.protocol)?.sideMode === 'none' ? null : sideText(g.side)
  return [labelOf(g.protocol), `Phase ${g.phase}`, side].filter(Boolean).join(' · ')
}
