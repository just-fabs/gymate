import { describe, it, expect } from 'vitest'
import { buildPlan, blockDurationS } from '../rehabBlock'
import {
  createPlayer, tick, view, pause, resume, togglePause, skip, skipExercise, back, start, extend,
  tapRep, setHold, setTempo, finishNow, summarize, buildRun, remainingS, resumeLabel,
  serialize, restore, sessionRecord, restoreSession, planSpecOf, activeSeconds,
} from '../rehabPlayer'

const REHAB = { active: true, protocol: 'biceps_lhb', phase: 1, side: 'right' }
const SEEN = { seenIntro: Object.fromEntries(
  ['rehab_pendulum', 'rehab_iso_biceps', 'rehab_iso_er_ir.er', 'rehab_iso_er_ir.ir', 'rehab_scap_setting', 'rehab_thread_needle']
    .map(k => [k, true])) }
const T0 = 1_700_000_000_000
const S = 1000

const plan = (optional = null, prefs = SEEN) => buildPlan(REHAB, prefs, optional)
const player = (opts = {}) => createPlayer(plan(opts.optional, opts.prefs), T0)

/** Tick bis `now`, Zustand + gesammelte Ereignisse. */
function run(state, now) { return tick(state, now) }

describe('Vorlauf und Haltezeit (Zeitstempel statt Zählen)', () => {
  it('Vorlauf 3-2-1 vor dem ersten Satz einer Übung, danach Halten rückwärts', () => {
    const s = player()
    expect(view(s, T0)).toMatchObject({ phase: 'lead', leadCount: 3 })
    expect(view(s, T0 + 1 * S)).toMatchObject({ phase: 'lead', leadCount: 2 })
    expect(view(s, T0 + 2999)).toMatchObject({ phase: 'lead', leadCount: 1 })
    expect(view(s, T0 + 3 * S)).toMatchObject({ phase: 'work', remainingS: 40, setIdx: 0, exIdx: 0 })
    expect(view(s, T0 + 3 * S + 13 * S)).toMatchObject({ phase: 'work', remainingS: 27 })
    expect(view(s, T0 + 3 * S + 13 * S).progress).toBeCloseTo(13 / 40)
  })

  it('Satzende → Ereignis setEnd, Satzpause 10 s, danach nächster Satz OHNE Vorlauf', () => {
    let { state, events } = run(player(), T0 + 43 * S)
    expect(events).toEqual([{ type: 'setEnd', ex: 0, set: 0, how: 'natural' }])
    expect(view(state, T0 + 43 * S)).toMatchObject({ phase: 'rest', remainingS: 10, setIdx: 0 })
    ;({ state, events } = run(state, T0 + 53 * S))
    expect(view(state, T0 + 53 * S)).toMatchObject({ phase: 'work', setIdx: 1, remainingS: 40 })
  })

  it('letzter Satz → exerciseEnd, Übungswechsel 12 s, dann Vorlauf der nächsten Übung', () => {
    const endBizeps = T0 + 3 * S + 5 * 40 * S + 4 * 10 * S // 243 s
    const { state, events } = run(player(), endBizeps)
    expect(events.at(-1)).toMatchObject({ type: 'exerciseEnd', ex: 0, set: 4 })
    expect(view(state, endBizeps)).toMatchObject({ phase: 'switch', exIdx: 1, remainingS: 12 })
    const r = run(state, endBizeps + 12 * S)
    expect(view(r.state, endBizeps + 12 * S)).toMatchObject({ phase: 'lead', exIdx: 1, leadCount: 3 })
  })

  it('Gesamtlauf: endet exakt auf der berechneten Zeit (484 s Plan + 4 × 3 s Vorlauf), blockEnd', () => {
    const total = blockDurationS(plan(), { withLead: true }) * S
    expect(total).toBe(496 * S)
    const early = run(player(), T0 + total - 1)
    expect(early.state.finished).toBe(false)
    const done = run(player(), T0 + total)
    expect(done.state.finished).toBe(true)
    expect(done.events.at(-1).type).toBe('blockEnd')
    expect(view(done.state, T0 + total).phase).toBe('done')
  })

  it('Zeitdrift: ein einziger, sehr später Tick (gedrosselter Hintergrund) verfälscht nichts', () => {
    const late = T0 + 3_600_000 // 1 h später, kein Zwischen-Tick
    const { state, events } = run(player(), late)
    expect(state.finished).toBe(true)
    // Endzeit = berechnete Grenze, NICHT der späte Tick-Zeitpunkt
    expect(state.finishedAt).toBe(T0 + 496 * S)
    expect(events.filter(e => e.type === 'setEnd' || e.type === 'exerciseEnd' || e.type === 'blockEnd')).toHaveLength(5 + 4 + 4 + 1)
    expect(activeSeconds(state, late)).toBe(496)
  })

  it('viele kleine Ticks == ein großer Tick (kein Rundungsdrift)', () => {
    let a = player()
    for (let t = T0; t <= T0 + 200 * S; t += 137) a = run(a, t).state
    const b = run(player(), T0 + 200 * S).state
    expect([a.idx, a.segStart, a.done]).toEqual([b.idx, b.segStart, b.done])
  })
})

describe('Pause, Weiter, Hintergrund', () => {
  it('Pause hält die Restzeit fest; Tick im Hintergrund ändert nichts', () => {
    let s = run(player(), T0 + 13 * S).state // 10 s im Satz → 30 s übrig
    s = pause(s, T0 + 13 * S, 'background')
    expect(view(s, T0 + 13 * S)).toMatchObject({ phase: 'paused', under: 'work', remainingS: 30, pausedReason: 'background' })
    const t = run(s, T0 + 999 * S)
    expect(t.events).toEqual([])
    expect(view(t.state, T0 + 999 * S).remainingS).toBe(30)
  })

  it('Weiter startet IMMER am Satzanfang mit 3 s Vorlauf (nie mitten in der Haltezeit)', () => {
    let s = run(player(), T0 + 33 * S).state // Satz 1, 30 s drin
    s = pause(s, T0 + 33 * S)
    const r = resume(s, T0 + 100 * S)
    expect(view(r, T0 + 100 * S)).toMatchObject({ phase: 'lead', leadCount: 3, setIdx: 0 })
    expect(view(r, T0 + 103 * S)).toMatchObject({ phase: 'work', remainingS: 40 })
  })

  it('Pause in der Satzpause → Weiter bei dem KOMMENDEN Satz; Label „Weiter bei Übung 1, Satz 3“', () => {
    let { state } = run(player(), T0 + 3 * S + 2 * 40 * S + 10 * S + 5 * S) // in Pause nach Satz 2? (Satz 1+Pause+Satz 2 fertig)
    state = run(player(), T0 + 3 * S + 40 * S + 10 * S + 40 * S + 4 * S).state // 4 s in Satzpause nach Satz 2
    expect(view(state, T0 + 3 * S + 40 * S + 10 * S + 40 * S + 4 * S).phase).toBe('rest')
    const now = T0 + 3 * S + 40 * S + 10 * S + 40 * S + 4 * S
    const p = pause(state, now, 'tap')
    expect(resumeLabel(p)).toBe('Weiter bei Übung 1, Satz 3')
    const r = resume(p, now + 60 * S)
    expect(view(r, now + 60 * S)).toMatchObject({ phase: 'lead', setIdx: 2 })
    expect(summarize(r)[0].doneSets).toBe(2)
  })

  it('Pausenzeit zählt nicht in die aktive Dauer', () => {
    let s = run(player(), T0 + 13 * S).state
    s = pause(s, T0 + 13 * S)
    s = resume(s, T0 + 313 * S) // 300 s Pause
    expect(s.pausedMs).toBe(300 * S)
    const fin = finishNow(s, T0 + 400 * S)
    expect(activeSeconds(fin, T0 + 400 * S)).toBe(100)
  })

  it('Tipp irgendwo = Pause/Weiter (togglePause)', () => {
    let s = player()
    s = togglePause(s, T0 + 5 * S)
    expect(view(s, T0 + 5 * S).phase).toBe('paused')
    s = togglePause(s, T0 + 6 * S)
    expect(view(s, T0 + 6 * S).phase).toBe('lead')
  })
})

describe('Überspringen und Zurück', () => {
  it('Überspringen im Satz: Satz zählt als erledigt, weiter mit Satzpause', () => {
    const now = T0 + 10 * S
    const { state, events } = skip(player(), now)
    expect(events[0]).toMatchObject({ type: 'setEnd', how: 'skip' })
    expect(summarize(state)[0].doneSets).toBe(1)
    expect(view(state, now)).toMatchObject({ phase: 'rest', remainingS: 10 })
  })

  it('Überspringen im Vorlauf beendet nur den Vorlauf (kein erledigter Satz ohne Übung)', () => {
    const { state } = skip(player(), T0 + 1 * S)
    expect(summarize(state)[0].doneSets).toBe(0)
    expect(view(state, T0 + 1 * S)).toMatchObject({ phase: 'work', remainingS: 40 })
  })

  it('Überspringen in der Satzpause beendet die Wartezeit', () => {
    const now = T0 + 46 * S
    const s = run(player(), now).state
    const r = skip(s, now).state
    expect(view(r, now)).toMatchObject({ phase: 'work', setIdx: 1 })
    expect(summarize(r)[0].doneSets).toBe(1)
  })

  it('Überspringen im Übungswechsel lässt die KOMMENDE Übung aus', () => {
    const endBizeps = T0 + 243 * S
    const s = run(player(), endBizeps + 2 * S).state
    expect(view(s, endBizeps + 2 * S)).toMatchObject({ phase: 'switch', exIdx: 1 })
    const r = skip(s, endBizeps + 2 * S).state
    expect(view(r, endBizeps + 2 * S)).toMatchObject({ phase: 'switch', exIdx: 2 }) // Wechsel zur Innenrotation
    expect(summarize(r).map(i => i.status)).toEqual(['done', 'skipped', 'skipped', 'skipped'])
  })

  it('Übung auslassen mitten drin: „teilweise“ bei erledigten Sätzen, danach Wechsel', () => {
    const now = T0 + 3 * S + 40 * S + 10 * S + 10 * S
    let s = run(player(), now).state
    s = skipExercise(s, now).state
    expect(summarize(s)[0]).toMatchObject({ status: 'partial', doneSets: 1 })
    expect(view(s, now)).toMatchObject({ phase: 'switch', exIdx: 1 })
  })

  it('letzte Übung auslassen beendet den Block', () => {
    const lastStart = T0 + (496 - 68 - 3) * S
    let s = run(player(), lastStart + 5 * S).state
    expect(view(s, lastStart + 5 * S).exIdx).toBe(3)
    const r = skipExercise(s, lastStart + 5 * S)
    expect(r.state.finished).toBe(true)
    expect(r.events.at(-1).type).toBe('blockEnd')
  })

  it('Zurück: Satz läuft > 3 s → startet neu mit Vorlauf', () => {
    const now = T0 + 3 * S + 10 * S
    const s = run(player(), now).state
    const r = back(s, now)
    expect(view(r, now)).toMatchObject({ phase: 'lead', setIdx: 0, leadCount: 3 })
  })

  it('Zurück in den ersten 3 s: vorheriger Satz, Zählung des Satzes wird zurückgenommen', () => {
    const t = T0 + 3 * S + 40 * S + 10 * S + 1 * S // 1 s in Satz 2
    const s = run(player(), t).state
    expect(summarize(s)[0].doneSets).toBe(1)
    const r = back(s, t)
    expect(view(r, t)).toMatchObject({ phase: 'lead', setIdx: 0 })
    expect(summarize(r)[0].doneSets).toBe(0)
  })

  it('Zurück in der Satzpause: Satz, der gerade zu Ende ging, wiederholen', () => {
    const t = T0 + 43 * S + 4 * S
    const s = run(player(), t).state
    const r = back(s, t)
    expect(view(r, t)).toMatchObject({ phase: 'lead', setIdx: 0 })
    expect(summarize(r)[0].doneSets).toBe(0)
  })

  it('Zurück im Übungswechsel: letzter Satz der vorherigen Übung', () => {
    const t = T0 + 243 * S + 3 * S
    const s = run(player(), t).state
    const r = back(s, t)
    expect(view(r, t)).toMatchObject({ phase: 'lead', exIdx: 0, setIdx: 4 })
    expect(summarize(r)[0].doneSets).toBe(4)
  })

  it('Skip/Zurück auch im pausierten Zustand — bleibt pausiert', () => {
    let s = run(player(), T0 + 20 * S).state
    s = pause(s, T0 + 20 * S)
    const k = skip(s, T0 + 30 * S).state
    expect(view(k, T0 + 30 * S)).toMatchObject({ phase: 'paused', under: 'rest' })
    expect(resumeLabel(k)).toBe('Weiter bei Übung 1, Satz 2')
  })
})

describe('Fortsetzen nach App-Neustart (gespeicherter Stand)', () => {
  it('Stand → serialize → restore: pausiert, erledigte Sätze bleiben, Weiter am Satzanfang', () => {
    const t = T0 + 3 * S + 2 * 40 * S + 10 * S + 3 * S // 3 s in der Pause nach Satz 2
    const s = run(player(), t).state
    const spec = planSpecOf(s, REHAB, null)
    const saved = JSON.parse(JSON.stringify(sessionRecord(s, { date: '2026-11-23', spec, now: t })))
    const later = t + 5 * 3600 * S // App-Neustart Stunden später
    const r = restoreSession(saved, later)
    expect(view(r, later)).toMatchObject({ phase: 'paused', pausedReason: 'restart' })
    expect(tick(r, later + 999 * S).events).toEqual([]) // läuft NICHT von selbst weiter
    expect(resumeLabel(r)).toBe('Weiter bei Übung 1, Satz 3')
    expect(summarize(r)[0].doneSets).toBe(2)
    const go = resume(r, later)
    expect(view(go, later)).toMatchObject({ phase: 'lead', exIdx: 0, setIdx: 2 })
    expect(view(go, later + 3 * S)).toMatchObject({ phase: 'work', remainingS: 40 })
  })

  it('Plan wird aus dem Stand identisch neu gebaut (Haltezeiten, optionale Übung, Intro-Stand)', () => {
    const prefs = { seenIntro: { rehab_iso_biceps: true }, holdSec: { rehab_iso_er_ir: 20 } }
    const s = createPlayer(plan('rehab_pendulum', prefs), T0)
    const saved = JSON.parse(JSON.stringify(sessionRecord(s, { date: 'x', spec: planSpecOf(s, REHAB, 'rehab_pendulum'), now: T0 })))
    const r = restoreSession(saved, T0 + 1)
    expect(r.plan.map(e => [e.key, e.holdS, e.intro])).toEqual(s.plan.map(e => [e.key, e.holdS, e.intro]))
    expect(r.segs).toEqual(s.segs)
  })

  it('Neustart ganz am Anfang (Intro-Segment): Weiter bleibt beim Intro', () => {
    const s = createPlayer(plan(null, { seenIntro: {} }), T0)
    expect(view(s, T0).phase).toBe('intro')
    const spec = planSpecOf(s, REHAB, null)
    const r = restoreSession(JSON.parse(JSON.stringify(sessionRecord(s, { date: 'x', spec, now: T0 }))), T0 + 1000)
    expect(view(resume(r, T0 + 1000), T0 + 1000).phase).toBe('intro')
  })
})

describe('Anleitung beim ersten Mal (intro)', () => {
  it('wartet auf „Los“ (kein Auto-Weiter), danach Vorlauf', () => {
    const s = createPlayer(plan(null, { seenIntro: {} }), T0)
    expect(view(s, T0 + 999 * S).phase).toBe('intro')
    expect(tick(s, T0 + 999 * S).events).toEqual([])
    const { state } = start(s, T0 + 20 * S)
    expect(view(state, T0 + 20 * S)).toMatchObject({ phase: 'lead', leadCount: 3 })
  })
})

describe('Wiederholungs-Übungen', () => {
  it('Schulterblätter: 10 × 5 s halten, 2 s lösen — Zähler und Halte-Rest', () => {
    let s = createPlayer(plan().slice(3), T0) // nur Schulterblätter
    const w = T0 + 3 * S // Arbeit beginnt
    expect(view(s, w)).toMatchObject({ phase: 'work', rep: 1, repPhase: 'hold', repRemainingS: 5, repsTotal: 10 })
    expect(view(s, w + 4500)).toMatchObject({ rep: 1, repPhase: 'hold', repRemainingS: 1 })
    expect(view(s, w + 5500)).toMatchObject({ rep: 1, repPhase: 'release' })
    expect(view(s, w + 7 * S)).toMatchObject({ rep: 2, repPhase: 'hold', repRemainingS: 5 })
    expect(view(s, w + 63 * S)).toMatchObject({ rep: 10, repPhase: 'hold', repRemainingS: 5 })
    expect(view(s, w + 67 * S)).toMatchObject({ rep: 10, repRemainingS: 1 })
    expect(tick(s, w + 68 * S).state.finished).toBe(true)
  })

  it('Thread the Needle: Takt 4 s, Seitenwechsel rechts → links, 2 × 8', () => {
    const s = createPlayer(plan('rehab_thread_needle').slice(4), T0)
    expect(s.plan).toHaveLength(1)
    const w = T0 + 3 * S
    expect(view(s, w)).toMatchObject({ phase: 'work', rep: 1, setIdx: 0, tempoS: 4 })
    expect(view(s, w + 4 * S).rep).toBe(2)
    expect(view(s, w + 31 * S).rep).toBe(8)
    const r = tick(s, w + 32 * S)
    expect(view(r.state, w + 32 * S)).toMatchObject({ phase: 'rest', setIdx: 0 })
    const l = tick(r.state, w + 42 * S)
    expect(view(l.state, w + 42 * S)).toMatchObject({ phase: 'work', setIdx: 1, rep: 1 })
  })

  it('„Selbst zählen“ (Takt 0): Tipp = +1, nach 8 endet der Satz, kein Auto-Ende', () => {
    let s = createPlayer(plan('rehab_thread_needle').slice(4), T0)
    s = setTempo(s, 0, T0)
    const w = T0 + 3 * S
    expect(tick(s, w + 999 * S).events).toEqual([])
    expect(view(s, w + 5 * S)).toMatchObject({ phase: 'work', manual: true, rep: 1 })
    for (let i = 0; i < 7; i++) s = tapRep(s, w + (10 + i) * S).state
    expect(view(s, w + 20 * S)).toMatchObject({ rep: 8, phase: 'work' })
    const r = tapRep(s, w + 21 * S)
    expect(r.events[0]).toMatchObject({ type: 'setEnd' })
    expect(view(r.state, w + 21 * S).phase).toBe('rest')
  })

  it('Tippen im Vorlauf zählt nicht (Takt aus den Präferenzen: 0 = Selbst zählen)', () => {
    const s = createPlayer(plan('rehab_thread_needle', { ...SEEN, tempoSec: 0 }).slice(4), T0)
    expect(s.plan[0].tempoS).toBe(0)
    expect(tapRep(s, T0 + 1 * S).state.manualRep).toBe(0)
    expect(tapRep(s, T0 + 4 * S).state.manualRep).toBe(1)
  })
})

describe('Stepper und +15 s', () => {
  it('Haltezeit ändern wirkt auf Außen UND Innen (gemeinsame Rotationszeit), nicht auf laufende Übung', () => {
    let s = player()
    s = setHold(s, 'rehab_iso_er_ir', 25)
    expect(s.plan.map(e => e.holdS ?? null)).toEqual([40, 25, 25, null])
    s = setHold(s, 'rehab_iso_biceps', 30) // läuft gerade (Übung 1, Vorlauf/Satz) → unverändert
    expect(s.plan[0].holdS).toBe(40)
  })

  it('im Wechsel vor der Übung geänderte Zeit gilt sofort', () => {
    const t = T0 + 243 * S + 1 * S
    let s = run(player(), t).state // Wechsel zur Außenrotation
    s = setHold(s, 'rehab_iso_er_ir', 30)
    expect(s.plan[1].holdS).toBe(30)
    const g = tick(s, t + 11 * S + 3 * S).state
    expect(view(g, t + 11 * S + 3 * S)).toMatchObject({ phase: 'work', remainingS: 30 })
  })

  it('+15 s verlängert Wechsel/Pause, nicht den Satz', () => {
    const t = T0 + 243 * S + 1 * S
    let s = run(player(), t).state
    s = extend(s, 15)
    expect(view(s, t)).toMatchObject({ phase: 'switch', remainingS: 11 + 15 })
    const w = player()
    expect(extend(w, 15)).toBe(w)
  })
})

describe('Ergebnis (Teil-Erledigung)', () => {
  it('Abbruch nach der ersten Übung → partial mit erledigten Sätzen', () => {
    const t = T0 + 243 * S + 20 * S
    let s = run(player(), t).state
    s = finishNow(s, t)
    const rec = buildRun(s, { date: '2026-11-23', phase: 1, side: 'right', now: t })
    expect(rec.status).toBe('partial')
    expect(rec.items.map(i => [i.id, i.part ?? null, i.status, i.doneSets])).toEqual([
      ['rehab_iso_biceps', null, 'done', 5],
      ['rehab_iso_er_ir', 'er', 'skipped', 0],
      ['rehab_iso_er_ir', 'ir', 'skipped', 0],
      ['rehab_scap_setting', null, 'skipped', 0],
    ])
    expect(rec.painDuring).toBeNull()
  })

  it('kompletter Kern = done; Haltezeit/Takt werden mitgeschrieben', () => {
    const s = run(player({ optional: 'rehab_thread_needle' }), T0 + 3600 * S).state
    const rec = buildRun(s, { date: 'd', now: T0 + 3600 * S })
    expect(rec.status).toBe('done')
    expect(rec.items.find(i => i.part === 'er')).toMatchObject({ holdSec: 10, doneSets: 4, plannedSets: 4 })
    expect(rec.items.find(i => i.id === 'rehab_thread_needle')).toMatchObject({ tempoSec: 4, optional: true, doneSets: 2 })
    expect(rec.durationSec).toBe(blockDurationS(plan('rehab_thread_needle'), { withLead: true }))
  })

  it('ausgelassene optionale Übung macht den Tag nicht „teilweise“', () => {
    let s = createPlayer(plan('rehab_pendulum'), T0)
    s = skipExercise(s, T0 + 1 * S).state // Pendeln auslassen
    const s2 = run(s, T0 + 3600 * S).state
    const rec = buildRun(s2, { date: 'd', now: T0 + 3600 * S })
    expect(rec.items[0]).toMatchObject({ id: 'rehab_pendulum', status: 'skipped', optional: true })
    expect(rec.status).toBe('done')
  })

  it('Restzeit-Schätzung sinkt mit dem Fortschritt und ist 0 am Ende', () => {
    const s = player()
    expect(remainingS(s, T0)).toBe(496)
    expect(remainingS(run(s, T0 + 100 * S).state, T0 + 100 * S)).toBe(396)
    expect(remainingS(run(s, T0 + 9999 * S).state, T0 + 9999 * S)).toBe(0)
  })
})
