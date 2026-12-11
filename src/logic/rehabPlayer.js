import { buildCombinedPlan } from './rehabCombine'
import { buildPlan, coreComplete, totalDoneSets } from './rehabBlock'

/**
 * Reha-Player als reine Zustandsmaschine (Schritt B).
 *
 * Zeit kommt IMMER als Zeitstempel (`now`, ms) herein — es wird nie Sekunde für Sekunde
 * gezählt. Ein gedrosseltes/angehaltenes setInterval im Hintergrund kann die Uhr daher
 * nicht verfälschen: `tick(state, now)` rechnet bis zur Gegenwart nach, Segmentgrenzen
 * liegen exakt auf `segStart + Vorlauf + Dauer` (kein Drift beim Weiterschalten).
 *
 * Der Block ist eine flache Segmentliste:
 *   [intro?] work (rest work)* | switch [intro?] work (rest work)* | …
 * - work   Satz (Halten/Zählen), Vorlauf 3 s nur vor dem ersten Satz einer Übung
 * - rest   Satzpause
 * - switch Übungswechsel (gehört zur KOMMENDEN Übung)
 * - intro  wartet auf „Los“ (erstes Mal je Übung, Anleitung)
 * Alle Funktionen sind unveränderlich: sie liefern einen neuen Zustand.
 */

export const LEAD_S = 3
export const SWITCH_S = 12
export const DEFAULT_REST_S = 10

/** Satzdauer in s (null = „Selbst zählen“). */
function workDurS(ex) {
  if (ex.mode === 'hold') return ex.holdS
  if (ex.repHoldS) return ex.reps * ex.repHoldS + (ex.reps - 1) * (ex.releaseS ?? 0)
  return ex.tempoS ? ex.reps * ex.tempoS : null
}

export function buildSegments(plan, { switchS = SWITCH_S, leadS = LEAD_S } = {}) {
  const segs = []
  plan.forEach((ex, i) => {
    if (i > 0) segs.push({ kind: 'switch', ex: i, set: 0, durS: switchS })
    if (ex.intro) segs.push({ kind: 'intro', ex: i, set: 0, durS: null })
    for (let s = 0; s < ex.sets; s++) {
      segs.push({ kind: 'work', ex: i, set: s, durS: workDurS(ex), lead: s === 0 ? leadS : 0 })
      if (s < ex.sets - 1) segs.push({ kind: 'rest', ex: i, set: s, durS: ex.restS ?? DEFAULT_REST_S })
    }
  })
  return segs
}

export function createPlayer(plan, now, opts = {}) {
  const segs = buildSegments(plan, opts)
  const s = {
    plan, segs, opts,
    idx: 0, segStart: now, leadS: null, bonusMs: 0, manualRep: 0,
    paused: null, pausedMs: 0,
    done: {}, skipped: {},
    startedAt: now, finishedAt: null, finished: false,
  }
  return s
}

// ─── Hilfen ────────────────────────────────────────────────────────────────

const clone = s => ({ ...s, done: { ...s.done }, skipped: { ...s.skipped } })

function leadMs(s, seg) {
  if (seg.kind !== 'work') return 0
  return (s.leadS ?? seg.lead ?? 0) * 1000
}

function durMs(s, seg) {
  if (seg.durS == null) return null
  return seg.durS * 1000 + s.bonusMs
}

function isLastSetOfExercise(s, idx) {
  const seg = s.segs[idx]
  return seg.set === s.plan[seg.ex].sets - 1
}

function nextActiveIdx(s, from) {
  let i = from + 1
  while (i < s.segs.length && s.skipped[s.segs[i].ex]) i++
  return i
}

/** Segment verlassen → nächstes (setzt Start auf `at`, nicht auf „jetzt“: kein Drift). */
function advance(state, at, events, how = 'natural') {
  const s = clone(state)
  const seg = s.segs[s.idx]
  if (seg.kind === 'work') {
    s.done[s.idx] = true
    const lastSet = isLastSetOfExercise(s, s.idx)
    const lastEx = nextActiveIdx(s, s.idx) >= s.segs.length
    events.push({
      type: lastEx && lastSet ? 'blockEnd' : lastSet ? 'exerciseEnd' : 'setEnd',
      ex: seg.ex, set: seg.set, how,
    })
  }
  const next = nextActiveIdx(s, s.idx)
  s.leadS = null
  s.bonusMs = 0
  s.manualRep = 0
  s.segStart = at
  if (next >= s.segs.length) {
    s.finished = true
    s.finishedAt = at
    s.idx = s.segs.length - 1
    if (!events.some(e => e.type === 'blockEnd')) events.push({ type: 'blockEnd', how })
  } else {
    s.idx = next
  }
  return s
}

/** Index des Satzes, an dessen Anfang „Weiter“ fortsetzt (kommender bzw. aktueller Satz). */
export function resumeTargetIdx(state) {
  const { segs, idx } = state
  const seg = segs[idx]
  if (seg.kind === 'work' || seg.kind === 'intro') return idx
  // rest/switch → nächstes Segment (work oder intro der kommenden Übung)
  return Math.min(idx + 1, segs.length - 1)
}

// ─── Ansicht ───────────────────────────────────────────────────────────────

/**
 * Abgeleitete Anzeige. phase: 'intro' | 'lead' | 'work' | 'rest' | 'switch' | 'paused' | 'done'.
 * Bei 'paused' beschreibt `under` die darunterliegende Phase.
 */
export function view(state, now) {
  const s = state
  if (s.finished) return { phase: 'done', exIdx: s.plan.length - 1, ex: s.plan[s.plan.length - 1] }
  const seg = s.segs[s.idx]
  const ex = s.plan[seg.ex]
  const at = s.paused ? s.paused.at : now
  const elapsed = Math.max(0, at - s.segStart)
  const lead = leadMs(s, seg)
  const dur = durMs(s, seg)
  const base = {
    exIdx: seg.ex, ex, setIdx: seg.set, setsTotal: ex.sets, kind: seg.kind,
    paused: !!s.paused, pausedReason: s.paused?.reason ?? null,
    doneSets: doneSetsOf(s, seg.ex),
  }
  let v
  if (seg.kind === 'intro') {
    v = { ...base, phase: 'intro' }
  } else if (seg.kind === 'work' && elapsed < lead) {
    v = { ...base, phase: 'lead', leadCount: Math.ceil((lead - elapsed) / 1000), remainingS: Math.ceil((lead - elapsed) / 1000) }
  } else {
    const t = elapsed - lead
    const remainingMs = dur == null ? null : Math.max(0, dur - t)
    v = {
      ...base, phase: seg.kind,
      elapsedS: Math.floor(t / 1000),
      remainingS: remainingMs == null ? null : Math.ceil(remainingMs / 1000),
      totalS: dur == null ? null : Math.round(dur / 1000),
      progress: dur ? Math.min(1, t / dur) : null,
    }
    if (seg.kind === 'work' && ex.mode === 'reps') Object.assign(v, repView(s, ex, t))
  }
  if (s.paused) {
    // Kopfzeile, Punkte und Fläche zeigen denselben Satz: den, an dem „Weiter“ fortsetzt (E13-9, A2)
    const tIdx = resumeTargetIdx(s)
    const tSeg = s.segs[tIdx]
    return {
      ...v, phase: 'paused', under: v.phase,
      remainingS: v.remainingS ?? null,
      resumeExIdx: tSeg.ex, resumeSetIdx: tSeg.set,
      resumeStartS: tSeg.kind === 'work' && tSeg.durS != null ? tSeg.durS : null,
      resumeDoneSets: doneSetsOf(s, tSeg.ex),
    }
  }
  return v
}

function repView(s, ex, tMs) {
  const base = { repsTotal: ex.reps }
  if (ex.repHoldS) {
    const cycle = (ex.repHoldS + (ex.releaseS ?? 0)) * 1000
    const rep = Math.min(ex.reps - 1, Math.floor(tMs / cycle))
    const within = tMs - rep * cycle
    const holding = within < ex.repHoldS * 1000
    return {
      ...base, rep: rep + 1, repPhase: holding ? 'hold' : 'release',
      repRemainingS: holding
        ? Math.ceil((ex.repHoldS * 1000 - within) / 1000)
        : Math.ceil((cycle - within) / 1000),
      repHoldS: ex.repHoldS,
    }
  }
  if (!ex.tempoS) return { ...base, rep: Math.min(ex.reps, s.manualRep + 1), manual: true, repsDone: s.manualRep }
  const rep = Math.min(ex.reps, Math.floor(tMs / (ex.tempoS * 1000)) + 1)
  return { ...base, rep, tempoS: ex.tempoS }
}

export function doneSetsOf(state, exIdx) {
  let n = 0
  state.segs.forEach((seg, i) => { if (seg.kind === 'work' && seg.ex === exIdx && state.done[i]) n++ })
  return n
}

// ─── Übergänge ─────────────────────────────────────────────────────────────

/** Rechnet bis `now` nach; liefert Segmentende-Ereignisse für Ton/Vibration/Blitz. */
export function tick(state, now) {
  if (state.finished || state.paused) return { state, events: [] }
  let s = state
  const events = []
  for (let guard = 0; guard < 200 && !s.finished; guard++) {
    const seg = s.segs[s.idx]
    const dur = durMs(s, seg)
    if (dur == null) break // intro / „Selbst zählen“ warten auf eine Eingabe
    const end = s.segStart + leadMs(s, seg) + dur
    if (now < end) break
    s = advance(s, end, events, 'natural')
  }
  return { state: s, events }
}

export function pause(state, now, reason = 'tap') {
  if (state.finished || state.paused) return state
  const v = view(state, now)
  return { ...state, paused: { at: now, reason, remainingS: v.remainingS ?? null, under: v.phase } }
}

/** „Weiter“: immer an den Anfang des Satzes, 3 s Vorlauf (die Sehne bekommt keinen halben Satz). */
export function resume(state, now) {
  if (!state.paused || state.finished) return state
  const s = clone(state)
  const target = resumeTargetIdx(s)
  const seg = s.segs[target]
  s.pausedMs += Math.max(0, now - s.paused.at)
  s.paused = null
  s.idx = target
  s.segStart = now
  s.bonusMs = 0
  s.manualRep = 0
  s.leadS = seg.kind === 'work' ? LEAD_S : null
  return s
}

export const togglePause = (state, now, reason = 'tap') =>
  state.paused ? resume(state, now) : pause(state, now, reason)

/** Sperre nach „Los“/„Weiter“/„Pause“: ein zweiter Tipp auf denselben Platz wirkt nicht (E13-1, B1). */
export const TAP_LOCK_MS = 400

/**
 * Tipp auf Pause/Weiter bzw. die Fläche. Innerhalb von `TAP_LOCK_MS` nach dem letzten
 * Zustandswechsel per Knopf (`stamp`) passiert nichts. Hintergrund-Pause, ✕ und Anleitung
 * rufen `pause` direkt und sind nie gesperrt.
 */
export function toggle(state, now, reason = 'tap') {
  if (state.finished) return state
  if (state.lockedAt != null && now - state.lockedAt >= 0 && now - state.lockedAt < TAP_LOCK_MS) return state
  return { ...togglePause(state, now, reason), lockedAt: now }
}

/** Merkt den Zeitpunkt eines Knopf-Wechsels für die Tipp-Sperre (z. B. „Los“). */
export const stamp = (state, now) => ({ ...state, lockedAt: now })

/**
 * Zeitsprung-Schutz (E13-3, B3/K3): läuft der Player und liegt der letzte Tick > `maxGapMs` zurück
 * (eingefrorene Seite ohne `hidden`-Ereignis) oder ging die Uhr rückwärts, wird NICHT nachgerechnet,
 * sondern wie im Hintergrund pausiert — am letzten vertrauenswürdigen Zeitpunkt. „Weiter“ setzt dann
 * am Satzanfang fort. `jumped` sagt dem Container, dass er keine Aktion mehr ausführen soll.
 */
export const MAX_TICK_GAP_MS = 10_000
export function guardClock(state, lastTickAt, now, maxGapMs = MAX_TICK_GAP_MS) {
  if (state.finished || state.paused || lastTickAt == null) return { state, jumped: false }
  if (now - lastTickAt > maxGapMs || now < lastTickAt) {
    return { state: pause(state, Math.min(lastTickAt, now), 'jump'), jumped: true }
  }
  return { state, jumped: false }
}

/** Aktion auf einem pausierten Zustand ausführen und danach pausiert lassen. */
function whilePaused(state, now, fn) {
  if (!state.paused) return fn(state)
  const shift = Math.max(0, now - state.paused.at)
  // Die bisherige Pausendauer buchen, bevor `paused.at` auf `now` rückt (E13-4, S2)
  const tmp = { ...state, segStart: state.segStart + shift, pausedMs: state.pausedMs + shift, paused: null }
  const res = fn(tmp)
  const next = res.state ?? res
  const out = next.finished ? next : { ...next, paused: { at: now, reason: state.paused.reason } }
  return res.state ? { state: out, events: res.events } : out
}

/**
 * Überspringen. Satz: endet und zählt als erledigt; Satzpause: Wartezeit endet;
 * Übungswechsel/intro: die kommende Übung wird ausgelassen.
 */
export function skip(state, now) {
  if (state.finished) return { state, events: [] }
  return whilePaused(state, now, s0 => {
    const seg = s0.segs[s0.idx]
    if (seg.kind === 'switch' || seg.kind === 'intro') return skipExercise(s0, now)
    // Im Vorlauf wurde noch nichts geübt: „Überspringen“ beendet nur den Vorlauf
    if (seg.kind === 'work' && now - s0.segStart < leadMs(s0, seg)) {
      return { state: { ...s0, leadS: 0, segStart: now }, events: [] }
    }
    const events = []
    const s = advance(s0, now, events, 'skip')
    return { state: s, events }
  })
}

/** Aktuelle Übung auslassen (Status „übersprungen“, bzw. „teilweise“ falls Sätze schon erledigt). */
export function skipExercise(state, now) {
  if (state.finished) return { state, events: [] }
  return whilePaused(state, now, s0 => {
    const s = clone(s0)
    const exIdx = s.segs[s.idx].ex
    s.skipped[exIdx] = true
    const events = []
    const next = nextActiveIdx(s, s.idx)
    s.leadS = null; s.bonusMs = 0; s.manualRep = 0; s.segStart = now
    if (next >= s.segs.length) {
      s.finished = true; s.finishedAt = now
      events.push({ type: 'blockEnd', how: 'skipExercise' })
    } else {
      s.idx = next
    }
    return { state: s, events }
  })
}

/**
 * Zurück: läuft der Satz länger als 3 s → startet er neu (3 s Vorlauf). Innerhalb der ersten
 * 3 s oder in Pause/Wechsel: vorheriger Satz (bzw. letzter erledigter, Satz zählt dann wieder
 * als nicht erledigt — keine Daten gehen verloren, nur die Zählung).
 */
export function back(state, now) {
  if (state.finished) return state
  return whilePaused(state, now, s0 => {
    const s = clone(s0)
    const seg = s.segs[s.idx]
    const prevWork = from => {
      for (let i = from; i >= 0; i--) if (s.segs[i].kind === 'work') return i
      return -1
    }
    let target
    if (seg.kind === 'work') {
      const sinceWork = now - s.segStart - leadMs(s, seg)
      target = sinceWork > 3000 ? s.idx : prevWork(s.idx - 1)
      if (target < 0) target = s.idx
    } else if (seg.kind === 'rest') {
      target = prevWork(s.idx - 1) // Satz, der gerade zu Ende ging
    } else {
      target = prevWork(s.idx - 1) // switch/intro: letzter Satz der vorherigen Übung
      if (target < 0) target = s.idx // erste Übung: nichts davor → neu beginnen
    }
    if (target < 0) target = 0
    Object.keys(s.done).forEach(k => { if (+k >= target) delete s.done[k] })
    const tEx = s.segs[target].ex
    delete s.skipped[tEx]
    s.idx = target
    s.segStart = now
    s.bonusMs = 0
    s.manualRep = 0
    s.leadS = s.segs[target].kind === 'work' ? LEAD_S : null
    return s
  })
}

/** „Los“ im intro-Segment (Anleitung gelesen). */
export function start(state, now) {
  if (state.finished) return { state, events: [] }
  const seg = state.segs[state.idx]
  if (seg.kind !== 'intro') return { state, events: [] }
  const events = []
  return { state: stamp(advance(state, now, events, 'start'), now), events }
}

/** +N s auf Satzpause/Übungswechsel. */
export function extend(state, sec) {
  const seg = state.segs[state.idx]
  if (state.finished || state.paused || (seg.kind !== 'rest' && seg.kind !== 'switch')) return state
  return { ...state, bonusMs: state.bonusMs + sec * 1000 }
}

/** „Selbst zählen“ (Takt aus): ein Tipp = +1 Wiederholung. */
export function tapRep(state, now) {
  const seg = state.segs[state.idx]
  const ex = state.plan[seg.ex]
  if (state.finished || state.paused || seg.kind !== 'work' || seg.durS != null) return { state, events: [] }
  if (now - state.segStart < leadMs(state, seg)) return { state, events: [] }
  const s = { ...state, manualRep: state.manualRep + 1 }
  if (s.manualRep >= ex.reps) {
    const events = []
    return { state: advance(s, now, events, 'manual'), events }
  }
  return { state: s, events: [] }
}

/**
 * Haltezeit ändern (Stepper, gemerkt). Nur für Übungen, die noch nicht laufen: aktuell im
 * Wechsel/intro vor der Übung bzw. spätere Übungen. Wirkt auf alle Teile mit gleichem `holdKey`
 * (Außen- und Innenrotation teilen sich die Zeit).
 */
export function setHold(state, holdKey, holdS) {
  const curEx = state.segs[state.idx].ex
  const curKind = state.segs[state.idx].kind
  const plan = state.plan.map((e, i) => {
    if (e.holdKey !== holdKey || e.mode !== 'hold') return e
    const started = i < curEx || (i === curEx && curKind !== 'switch' && curKind !== 'intro')
    return started ? e : { ...e, holdS }
  })
  const segs = buildSegments(plan, state.opts)
  return { ...state, plan, segs }
}

/**
 * Takt (Thread the Needle) ändern: 0 = Selbst zählen. Läuft der Satz gerade, beginnt er
 * ohne Vorlauf neu (Zählung und Takt passen sonst nicht zusammen).
 */
export function setTempo(state, tempoS, now) {
  const plan = state.plan.map(e => (e.mode === 'reps' && e.tempoS !== undefined ? { ...e, tempoS } : e))
  const segs = buildSegments(plan, state.opts)
  const cur = state.segs[state.idx]
  const s = { ...state, plan, segs, manualRep: 0 }
  if (cur.kind === 'work' && plan[cur.ex].tempoS !== undefined) { s.leadS = 0; s.segStart = state.paused ? state.segStart : now }
  return s
}

/** Block jetzt beenden (Teilabbruch oder Ende): Zählung bleibt, Rest zählt als nicht erledigt. */
export function finishNow(state, now) {
  if (state.finished) return state
  const at = state.paused ? state.paused.at : now
  return {
    ...state, finished: true, finishedAt: at,
    pausedMs: state.pausedMs, paused: null,
  }
}

// ─── Restzeit, Ergebnis, Persistenz ────────────────────────────────────────

/** Geschätzte Restzeit des Blocks in s (Vorlauf eingerechnet; „Selbst zählen“ mit 4 s je Wdh). */
export function remainingS(state, now) {
  if (state.finished) return 0
  const v = view(state, now)
  const phase = v.phase === 'paused' ? v.under : v.phase
  let total = 0
  for (let i = state.idx; i < state.segs.length; i++) {
    const seg = state.segs[i]
    if (state.skipped[seg.ex]) continue
    const ex = state.plan[seg.ex]
    const dur = seg.kind === 'intro' ? 0 : (seg.durS ?? ex.reps * 4)
    if (i !== state.idx) { total += dur + (seg.kind === 'work' ? (seg.lead ?? 0) : 0); continue }
    if (phase === 'lead') total += v.remainingS + dur
    else if (v.remainingS != null) total += v.remainingS
    else total += dur
  }
  return total
}

/** Kurzfassung je Übung fürs Log (status: done | partial | skipped). */
export function summarize(state) {
  return state.plan.map((ex, i) => {
    const doneSets = doneSetsOf(state, i)
    const status = doneSets >= ex.sets ? 'done' : doneSets > 0 ? 'partial' : 'skipped'
    const item = { id: ex.id, status, plannedSets: ex.sets, doneSets }
    if (ex.part) item.part = ex.part
    if (ex.optional) item.optional = true
    if (ex.mode === 'hold') item.holdSec = ex.holdS
    else if (ex.repHoldS) item.holdSec = ex.repHoldS
    if (ex.tempoS !== undefined) item.tempoSec = ex.tempoS
    return item
  })
}

export function activeSeconds(state, now) {
  const end = state.finishedAt ?? state.paused?.at ?? now
  return Math.max(0, Math.round((end - state.startedAt - state.pausedMs) / 1000))
}

/** JSON-sicherer Stand für `rehabSession` (Plan wird beim Laden aus `spec` neu gebaut). */
export function serialize(state, now, extra = {}) {
  return {
    idx: state.idx,
    done: Object.keys(state.done).map(Number),
    skipped: Object.keys(state.skipped).map(Number),
    startedAt: state.startedAt,
    pausedMs: state.pausedMs + (state.paused ? Math.max(0, now - state.paused.at) : 0),
    updatedAt: now,
    ...extra,
  }
}

/**
 * Stand wiederherstellen — IMMER pausiert (nach App-Neustart/Absturz läuft nichts weiter):
 * „Weiter“ setzt am Satzanfang fort. Die Uhrzeit des gespeicherten Stands spielt keine Rolle.
 */
export function restore(plan, saved, now, opts = {}) {
  const s = createPlayer(plan, now, opts)
  const idx = Math.min(Math.max(0, saved.idx ?? 0), s.segs.length - 1)
  const done = {}
  for (const k of saved.done ?? []) if (s.segs[k]?.kind === 'work') done[k] = true
  const skipped = {}
  for (const k of saved.skipped ?? []) skipped[k] = true
  return {
    ...s, idx, done, skipped,
    startedAt: saved.startedAt ?? now,
    pausedMs: saved.pausedMs ?? 0,
    paused: { at: now, reason: 'restart' },
  }
}

/** Text „Weiter bei Übung 3, Satz 2“. */
export function resumeLabel(state) {
  const seg = state.segs[resumeTargetIdx(state)]
  const ex = state.plan[seg.ex]
  return ex.sets > 1 || ex.sideLabels
    ? `Weiter bei Übung ${seg.ex + 1}, Satz ${seg.set + 1}`
    : `Weiter bei Übung ${seg.ex + 1}`
}

// ─── Log und Fortsetzungs-Stand (reine Aufbereitung, I/O in rehabStore.js) ──

/** Feld-Set für `rehabLogs`: komplett (Kern fertig) = 'done', sonst 'partial'. */
export function buildRun(state, { date, phase = 1, side = 'right', now, protocol = null, therapies = null }) {
  const items = summarize(state)
  return {
    block: 'daily', date, phase, side,
    ...(protocol ? { protocol } : {}),
    // zwei Therapien: Liste der Protokoll-IDs (Rhythmus „jeden 2. Tag“, Schmerz je Therapie)
    ...(therapies ? { therapies } : {}),
    status: coreComplete(items) ? 'done' : 'partial',
    startedAt: state.startedAt,
    finishedAt: state.finishedAt ?? now,
    durationSec: activeSeconds(state, now),
    items,
    painDuring: null,
  }
}

/**
 * Lauf fürs Speichern oder `null`, wenn kein einziger Satz erledigt wurde (E13-13, O2):
 * „Jetzt beenden“ ohne Satz schreibt weder Eintrag noch „teilweise“-Ring.
 */
export function runToSave(state, ctx) {
  const run = buildRun(state, ctx)
  return totalDoneSets(run.items) > 0 ? run : null
}

/** Alles, was zum Neubau des Plans nötig ist (Haltezeiten/Takt wie zuletzt, Intro-Stand wie beim Start). */
export function planSpecOf(state, rehabSnap, optionalId, multi = null) {
  const holdSec = {}
  const seenIntro = {}
  let tempoSec = null
  for (const e of state.plan) {
    if (e.mode === 'hold') holdSec[e.holdKey] = e.holdS
    if (e.tempoS !== undefined) tempoSec = e.tempoS
    if (!e.intro) seenIntro[e.key] = true
  }
  const prefs = { holdSec, seenIntro, tempoSec }
  if (rehabSnap?.therapies?.length > 1) {
    // zwei Therapien: Zustände + Reihenfolge-Eingaben festhalten, damit der Plan nach dem Neustart gleich aufgebaut wird
    return {
      rehab: { active: true, protocol: rehabSnap.protocol, therapies: rehabSnap.therapies.map(t => ({ protocol: t.protocol, phase: t.phase ?? 1, side: t.side, active: true, activatedAt: t.activatedAt, phaseStartedAt: t.phaseStartedAt, startedAt: t.startedAt })) },
      optional: null, prefs, multi: { pain: multi?.pain ?? {}, extraKeys: multi?.extraKeys ?? [] },
    }
  }
  return { rehab: { protocol: rehabSnap?.protocol, phase: rehabSnap?.phase ?? 1, side: rehabSnap?.side ?? 'right', active: true }, optional: optionalId ?? null, prefs }
}

export const planFromSpec = spec => spec.rehab?.therapies
  ? buildCombinedPlan({ rehab: spec.rehab.therapies, prefs: spec.prefs, pain: spec.multi?.pain ?? {}, extraKeys: spec.multi?.extraKeys ?? [] }).plan
  : buildPlan(spec.rehab, spec.prefs, spec.optional)

/** Datensatz für `rehabSession`. */
export function sessionRecord(state, { date, spec, now, running = false }) {
  return {
    date, block: 'daily', state: running ? 'running' : 'paused', spec,
    ...serialize(state, now),
  }
}

/** Gespeicherten Stand → pausierter Player (Neustart/Rückkehr). */
export function restoreSession(session, now) {
  return restore(planFromSpec(session.spec), session, now)
}
