import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { getState } from '../db/database'
import { rehabInEffect, getProtocol, getRehabView, statesOf } from '../logic/rehab'
import { planForRehab, isMultiRehab, stateForProtocol, buildCombinedPlan, lastPainByTherapy } from '../logic/rehabCombine'
import { dailyBlockDef } from '../logic/rehabBlock'
import { painGroups, groupHead, labelOf as therapyLabel, shortOf, warnSections, warnItems } from '../logic/rehabTherapyUi'
import { buildPlan, durationLabel, exerciseInfo, normalizePrefs, coreComplete, approxMinutes, shouldShowWakeHint } from '../logic/rehabBlock'
import {
  createPlayer, tick, view, pause, resume, skip, skipExercise, back, start, extend, tapRep, setHold, setTempo,
  finishNow, remainingS, resumeLabel, buildRun, runToSave, planSpecOf, sessionRecord, restoreSession, summarize,
  toggle, guardClock,
} from '../logic/rehabPlayer'
import { rehabDay, weekDots, series, showZeroSeries, rotationSuggestion } from '../logic/rehabStats'
import {
  loadPrefs, loadSession, saveRun, setPain, setPainByPart, getLogs, saveSession, clearSession, saveHold, savePrefs, markIntroSeen,
} from '../logic/rehabStore'
import { primeAudio, audioReady } from '../logic/pause'
import { cue, vibrate } from '../logic/rehabCues'
import { createWakeLock } from '../logic/wakeLock'
import { RunView, ReadyView, PainView, PainMultiView, ResultView } from './RehabPlayerViews'
import { EndSheet, GuideSheet, WarnSheet } from './RehabSheets'
import { OptionalChips, ExtraChips, useRehabDaily } from './RehabTodayCard'

const TEMPO_STEPS = [3, 4, 5, 6, 0] // 0 = „Selbst zählen“
const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

function nextLabel(state, v) {
  const under = v.phase === 'paused' ? v.under : v.phase
  const ex = v.ex
  const lastSet = v.setIdx >= ex.sets - 1
  if (under === 'lead') return ex.mode === 'hold' ? `Danach: Halten ${ex.holdS} s` : `Danach: ${ex.reps} Wiederholungen`
  if (under === 'rest') return `Danach: Satz ${v.setIdx + 2}`
  if (under === 'switch' || under === 'intro') return 'Danach: Satz 1'
  if (!lastSet) return `Danach: Pause ${ex.restS} s, Satz ${v.setIdx + 2}`
  const nextEx = state.plan.find((_, i) => i > v.exIdx && !state.skipped[i])
  return nextEx ? `Danach: Wechsel 12 s, ${nextEx.name}` : 'Danach: fertig'
}

/**
 * Reha-Player (Container): hält die Zustandsmaschine (rehabPlayer.js), die Uhr (Zeitstempel,
 * `Date.now()` pro Tick — nie Sekunden zählen), Wake Lock, Ton/Vibration, Persistenz.
 * mode: 'start' (direkt mit Vorlauf) | 'ready' (Shortcut: „Los“ nötig) | 'resume' (Stand von heute).
 */
export default function RehabPlayer({ mode, onExit }) {
  const [boot, setBoot] = useState(null)
  const [stage, setStage] = useState('loading') // loading | ready | run | pain | result
  const [ps, setPs] = useState(null)
  const psRef = useRef(null)
  const [now, setNow] = useState(() => Date.now())
  const [sheet, setSheet] = useState(null) // end | guide | warn
  const [flash, setFlash] = useState(false)
  const [msg, setMsg] = useState(false)
  const [painError, setPainError] = useState(null)
  const [painValues, setPainValues] = useState({}) // zwei Therapien: Wert je Körperstelle
  const [undoLeft, setUndoLeft] = useState(0)
  const [declined, setDeclined] = useState(false)
  const [changing, setChanging] = useState(false)
  const [wakeHint, setWakeHint] = useState(false)
  const [, bump] = useState(0)

  const lastView = useRef(null)
  const dayRef = useRef(rehabDay())
  const specRef = useRef(null)
  const runRef = useRef(null)
  const logIdRef = useRef(null)
  const finishing = useRef(false)
  const lastTickRef = useRef(null)
  const savingRef = useRef(null)
  const wake = useRef(null)
  const tipsRef = useRef(false)
  const daily = useRehabDaily()

  const rehab = boot?.rehab
  const soundOn = boot?.soundOn ?? true

  // ─── Laden ───────────────────────────────────────────────────────────────
  useEffect(() => {
    let alive = true
    ;(async () => {
      const [program, rehabState, prefs, session, sound, logs] = await Promise.all([
        getState('program'), getRehabView(), loadPrefs(), loadSession(), getState('pauseSoundEnabled'), getLogs(),
      ])
      if (!alive) return
      if (!rehabInEffect(program ?? 'sbs', rehabState)) { onExit(); return }
      const today = rehabDay()
      const b = { rehab: rehabState, prefs, logs, session: session?.date === today ? session : null, soundOn: sound ?? true }
      setBoot(b)
      wake.current = createWakeLock()
      // Hinweis „Bildschirm hält nicht von selbst an“ nur ein einziges Mal (E13-11, A4)
      if (shouldShowWakeHint(wake.current.supported, prefs)) {
        setWakeHint(true)
        savePrefs({ wakeHintShown: true }).catch(() => {})
      }
      if (mode === 'ready') setStage('ready')
      else if (mode === 'resume' && b.session) beginFromSession(b, b.session)
      else beginRun(b, optionalOf(prefs, today))
    })().catch(err => { console.error('Reha-Player: Laden fehlgeschlagen', err); onExit() })
    return () => { alive = false; wake.current?.destroy() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const optionalOf = (prefs, today) => (prefs.optionalToday?.day === today ? prefs.optionalToday.id : null)
  const extraKeysOf = (prefs, today) => (prefs.extraToday?.day === today ? (prefs.extraToday.keys ?? []) : [])
  const multiCtx = (logs, prefs, today) => ({ pain: lastPainByTherapy(logs), logs, extraKeys: extraKeysOf(prefs, today) })

  function commit(next, events = [], t = Date.now()) {
    psRef.current = next
    lastTickRef.current = t
    setPs(next)
    lastView.current = view(next, t)
    setNow(t)
    for (const e of events) onEvent(e, next, t)
  }

  function onEvent(e, next, t) {
    if (e.type === 'setEnd' || e.type === 'exerciseEnd' || e.type === 'blockEnd') {
      cue(e.type === 'setEnd' ? 'setEnd' : e.type, { sound: soundOn })
      setFlash(true); setMsg(true)
      setTimeout(() => setFlash(false), 220)
      setTimeout(() => setMsg(false), 1500)
      if (e.type === 'blockEnd') finishRun(next)
      else persist(next, t)
    }
  }

  const persist = useCallback((s, t = Date.now()) => {
    if (!specRef.current) return
    saveSession(sessionRecord(s, { date: dayRef.current, spec: specRef.current, now: t })).catch(err => console.error('Session speichern', err))
  }, [])

  function startWake() { wake.current?.request() }

  function beginRun(b, optionalId) {
    const t = Date.now()
    const ctx = multiCtx(b.logs ?? daily?.logs ?? [], b.prefs, rehabDay(t))
    const plan = planForRehab(b.rehab, b.prefs, optionalId, ctx)
    const s = createPlayer(plan, t)
    dayRef.current = rehabDay(t)
    specRef.current = planSpecOf(s, b.rehab, optionalId, { pain: ctx.pain, extraKeys: ctx.extraKeys })
    tipsRef.current = (b.prefs.tipsShown ?? 0) < 3
    savePrefs({ tipsShown: (b.prefs.tipsShown ?? 0) + 1 }).catch(() => {})
    setStage('run')
    commit(s, [], t)
    startWake()
  }

  function beginFromSession(b, session) {
    const t = Date.now()
    const s0 = restoreSession(session, t)
    const s = { ...s0, paused: { ...s0.paused, reason: 'saved' } }
    dayRef.current = session.date
    specRef.current = session.spec
    tipsRef.current = false
    setStage('run')
    commit(s, [], t)
    startWake()
  }

  // ─── Aktionen (immer erst bis „jetzt“ nachrechnen) ──────────────────────────
  function act(fn, { save = false } = {}) {
    const cur = psRef.current
    if (!cur || cur.finished) return
    const t = Date.now()
    // Zeitsprung seit dem letzten Tick: nicht nachrechnen, pausieren; die Aktion entfällt (E13-3)
    const g = guardClock(cur, lastTickRef.current, t)
    if (g.jumped) { commit(g.state, [], t); persist(g.state, t); return }
    const a = tick(cur, t)
    const r = fn(a.state, t)
    const next = r.state ?? r
    const events = [...a.events, ...(r.events ?? [])]
    commit(next, events, t)
    if (save && !next.finished) persist(next, t)
  }

  // Pause/Weiter mit Tipp-Sperre (~400 ms): ein Doppeltipp pausiert nicht gleich wieder (E13-1)
  const onToggle = () => act((s, t) => {
    if (s.paused) primeAudio()
    return toggle(s, t, 'tap')
  }, { save: true })

  function onSurfaceTap() {
    const s = psRef.current
    if (!s || s.finished) return
    const seg = s.segs[s.idx]
    if (seg.kind === 'intro') return
    // „Selbst zählen“: Tipp zählt +1, Pause nur über den Knopf unten
    if (!s.paused && seg.kind === 'work' && seg.durS == null) { act((st, t) => tapRep(st, t)); return }
    onToggle()
  }

  const onBack = () => act((s, t) => back(s, t), { save: true })
  const onSkip = () => act((s, t) => skip(s, t), { save: true })
  const onStart = () => act((s, t) => {
    const key = s.plan[s.segs[s.idx].ex].key
    markIntroSeen(key).catch(() => {})
    return start(s, t)
  })

  function onHold(holdKey, sec) {
    act((s) => setHold(s, holdKey, sec))
    saveHold(holdKey, sec, rehabDay()).catch(err => console.error(err))
  }
  const onExtend = () => act(s => extend(s, 15))
  function onTempo() {
    const cur = psRef.current
    const ex = cur.plan.find(e => e.tempoS !== undefined)
    const next = TEMPO_STEPS[(TEMPO_STEPS.indexOf(ex.tempoS) + 1) % TEMPO_STEPS.length]
    act((s, t) => setTempo(s, next, t))
    savePrefs({ tempoSec: next }).catch(() => {})
  }

  const openGuide = () => { act((s, t) => pause(s, t, 'guide'), { save: true }); setSheet('guide') }
  const openEnd = () => { act((s, t) => pause(s, t, 'end'), { save: true }); setSheet('end') }

  // ─── Ticker + Töne ───────────────────────────────────────────────────────
  useEffect(() => {
    if (stage !== 'run') return
    const id = setInterval(() => {
      const cur = psRef.current
      if (!cur || cur.finished || cur.paused) return
      const t = Date.now()
      const g = guardClock(cur, lastTickRef.current, t)
      if (g.jumped) { commit(g.state, [], t); persist(g.state, t); return }
      lastTickRef.current = t
      const a = tick(cur, t)
      const nv = view(a.state, t)
      const lv = lastView.current
      if (lv && !a.events.length) {
        if (nv.phase === 'lead' && lv.phase === 'lead' && nv.leadCount !== lv.leadCount) cue('tick', { sound: soundOn })
        else if ((lv.phase === 'lead' || lv.phase === 'rest') && nv.phase === 'work') cue('go', { sound: soundOn })
        else if (nv.phase === 'rest' && nv.remainingS > 0 && nv.remainingS <= 3 && nv.remainingS !== lv.remainingS) cue('softTick', { sound: soundOn })
        else if (nv.phase === 'work' && lv.phase === 'work' && nv.rep != null && nv.rep !== lv.rep) cue('rep', { sound: soundOn })
      } else if (lv && a.events.length && nv.phase === 'work' && (lv.phase === 'rest')) {
        cue('go', { sound: soundOn })
      }
      lastView.current = nv
      if (a.state !== cur || a.events.length) { psRef.current = a.state; setPs(a.state); for (const e of a.events) onEvent(e, a.state, t) }
      setNow(t)
    }, 200)
    return () => clearInterval(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, soundOn])

  // Hintergrund/Sperrbildschirm/Anruf → Pause mit gespeichertem Stand (Wake Lock holt sich der Helfer zurück)
  useEffect(() => {
    if (stage !== 'run') return
    const onHide = () => {
      if (document.visibilityState !== 'hidden') return
      act((s, t) => (s.paused ? s : pause(s, t, 'background')), { save: true })
    }
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', onHide)
    return () => { document.removeEventListener('visibilitychange', onHide); window.removeEventListener('pagehide', onHide) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage])

  // ─── Abschluss ───────────────────────────────────────────────────────────
  async function finishRun(state) {
    if (finishing.current) return
    finishing.current = true
    const t = Date.now()
    const fin = state.finished ? state : finishNow(state, t)
    psRef.current = fin
    wake.current?.release()
    const first = statesOf(boot?.rehab).filter(r => r?.active === true)[0] ?? boot?.rehab
    const run = runToSave(fin, {
      date: dayRef.current, phase: first?.phase ?? 1, side: first?.side ?? 'right', now: t,
      protocol: first?.protocol ?? null,
      therapies: isMultiRehab(boot?.rehab) ? statesOf(boot.rehab).filter(r => r?.active === true).map(r => r.protocol) : null,
    })
    setSheet(null)
    if (!run) {
      // Kein einziger Satz erledigt: nichts speichern, kein „teilweise“-Ring (E13-13)
      try { await clearSession() } catch (err) { console.error(err) }
      onExit()
      return
    }
    runRef.current = run
    setStage('pain')
    savingRef.current = (async () => {
      logIdRef.current = await saveRun(run)
      await clearSession()
    })()
    try { await savingRef.current } catch (err) { console.error('Reha-Log speichern', err) }
  }

  async function onPickPain(value) {
    setPainError(null)
    try {
      // Läuft das Speichern vom Abschluss noch, darauf warten statt ein zweites Mal zu speichern (K1)
      try { await savingRef.current } catch { /* unten erneut versucht */ }
      if (logIdRef.current == null) { logIdRef.current = await saveRun(runRef.current); await clearSession() }
      await setPain(logIdRef.current, value)
      setChanging(false)
      setUndoLeft(5)
      setStage('result')
    } catch (err) {
      console.error(err)
      setPainError('Konnte nicht gespeichert werden. Tippe die Zahl noch einmal.')
    }
  }

  async function onSubmitPainMulti() {
    const groups = painGroups(statesOf(boot.rehab).filter(r => r?.active === true))
    if (groups.some(g => painValues[g.key] == null)) return
    setPainError(null)
    try {
      try { await savingRef.current } catch { /* unten erneut versucht */ }
      if (logIdRef.current == null) { logIdRef.current = await saveRun(runRef.current); await clearSession() }
      await setPainByPart(logIdRef.current, groups, painValues)
      setChanging(false)
      setUndoLeft(5)
      setStage('result')
    } catch (err) {
      console.error(err)
      setPainError('Konnte nicht gespeichert werden. Tippe „Fertig“ noch einmal.')
    }
  }

  useEffect(() => {
    if (undoLeft <= 0) return
    const id = setTimeout(() => setUndoLeft(n => n - 1), 1000)
    return () => clearTimeout(id)
  }, [undoLeft])

  async function onLater() {
    const s = psRef.current
    persist(s)
    wake.current?.release()
    setSheet(null)
    onExit()
  }

  // ─── Rendern ─────────────────────────────────────────────────────────────
  const shell = children => (
    <div className="fixed inset-0 z-[70] bg-ground text-white">
      <div className="h-full max-w-lg mx-auto pb-3">{children}</div>
    </div>
  )

  if (stage === 'loading' || !boot) {
    return shell(<div className="h-full flex items-center justify-center text-faint text-sm">Lade Kurzblock…</div>)
  }

  const proto = getProtocol(rehab)
  const painLimit = proto?.painLimit ?? 3

  if (stage === 'ready') {
    const prefs = daily?.prefs ?? boot.prefs
    const today = rehabDay()
    const multi = isMultiRehab(rehab)
    const actives = statesOf(rehab).filter(r => r?.active === true)
    const combined = multi ? buildCombinedPlan({ rehab: actives, prefs, ...multiCtx(daily?.logs ?? boot.logs ?? [], prefs, today) }) : null
    const plan = multi ? combined.plan : buildPlan(rehab, prefs, optionalOf(prefs, today))
    const asideList = multi ? combined.aside.map(a => ({ ...a, group: shortOf(a.protocol) })) : (dailyBlockDef(rehab)?.aside ?? [])
    const extraNotes = actives.filter(r => getProtocol(r)?.painRuleExtra).map(r => ({ protocol: r.protocol, text: getProtocol(r).painRuleExtra }))
    return shell(
      <ReadyView
        plan={plan} phase={rehab.phase ?? 1} durationText={durationLabel(plan)}
        combined={combined} aside={asideList} extraNotes={extraNotes}
        therapyNames={{ head: g => groupHead(g) }}
        extras={multi && combined.optional.length > 0 ? <ExtraChips combined={combined} prefs={prefs} today={today} /> : null}
        seriesCount={daily ? series(daily.logs, today) : 0}
        wakeMissing={wakeHint} wakeSupported={!!wake.current?.supported}
        chips={multi ? null : <OptionalChips rehab={rehab} prefs={prefs} today={today} />}
        onGo={() => { primeAudio(); beginRun({ ...boot, prefs }, optionalOf(prefs, today)) }}
        onSoundTest={() => { primeAudio(); setTimeout(() => cue('go', { sound: soundOn }), 60); vibrate(80) }}
        onClose={onExit}
      />
    )
  }

  if (stage === 'run' && ps) {
    const v = view(ps, now)
    if (v.phase === 'done') return shell(<div className="h-full flex items-center justify-center text-faint text-sm">Speichere…</div>)
    const shownEx = v.phase === 'paused' ? ps.plan[v.resumeExIdx] : v.ex // pausiert: die Übung, an der „Weiter“ fortsetzt
    const key = shownEx.key
    const infoState = stateForProtocol(rehab, shownEx.protocol)
    const info0 = exerciseInfo(infoState, key)
    const info = info0 ? { ...info0, attention: getProtocol(infoState)?.painRuleExtra ?? null } : { hint: '', how: '', mistake: '', link: '#', linkLabel: '', name: shownEx.name }
    const rem = remainingS(ps, now)
    const doneEx = summarize(ps).filter(i => i.status === 'done').length
    return shell(
      <>
        <RunView
          rehab={stateForProtocol(rehab, shownEx.protocol)} plan={ps.plan} state={ps} v={v} info={info}
          groupLabel={isMultiRehab(rehab) ? therapyLabel(shownEx.protocol) : null}
          nextText={nextLabel(ps, v)}
          remainingMin={rem <= 0 ? 'gleich fertig' : `noch ca. ${approxMinutes(rem)} Min`}
          flash={flash} msg={msg} reduced={reducedMotion()} soundOff={soundOn && !audioReady()}
          onEnableSound={() => { primeAudio(); setTimeout(() => { cue('go', { sound: true }); bump(n => n + 1) }, 80) }}
          showTapHint={tipsRef.current} wakeHint={wakeHint} onDismissWakeHint={() => setWakeHint(false)}
          resumeText={resumeLabel(ps)}
          prevName={shownEx && ps.plan.indexOf(shownEx) > 0 ? ps.plan[ps.plan.indexOf(shownEx) - 1].name : null}
          onClose={openEnd} onGuide={openGuide} onSurfaceTap={onSurfaceTap} onBack={onBack} onToggle={onToggle}
          onSkip={onSkip} onStart={onStart} onHold={onHold} onExtend={onExtend} onTempo={onTempo}
        />
        {sheet === 'guide' && <GuideSheet info={info} onClose={() => setSheet(null)} />}
        {sheet === 'end' && (
          <EndSheet
            doneCount={doneEx} total={ps.plan.length}
            canSkipExercise={v.phase !== 'done'}
            onContinue={() => { setSheet(null); act((s, t) => (s.paused ? resume(s, t) : s), { save: true }) }}
            onLater={onLater}
            onFinish={() => finishRun(psRef.current)}
            onSkipExercise={() => { setSheet(null); act((s, t) => skipExercise(s, t), { save: true }) }}
          />
        )}
      </>
    )
  }

  // pain / result
  const run = runRef.current
  const items = run?.items ?? []
  const doneCount = items.filter(i => i.status === 'done').length
  const minutes = Math.max(1, Math.round((run?.durationSec ?? 0) / 60))
  const summary = `${doneCount} von ${items.length} Übungen · ${minutes} Min`
  const complete = coreComplete(items)

  const multi = isMultiRehab(rehab)
  const warnProps = () => ({ items: warnItems(statesOf(rehab).filter(r => r?.active === true)), sections: multi ? warnSections(statesOf(rehab).filter(r => r?.active === true)) : null })

  if (stage === 'pain' && multi) {
    return shell(
      <>
        <PainMultiView
          groups={painGroups(statesOf(rehab).filter(r => r?.active === true))} values={painValues}
          onChange={(k, v) => setPainValues(p => ({ ...p, [k]: v }))}
          onDone={onSubmitPainMulti} onWarn={() => setSheet('warn')} error={painError} painLimit={painLimit}
        />
        {sheet === 'warn' && <WarnSheet {...warnProps()} onClose={() => setSheet(null)} />}
      </>
    )
  }

  if (stage === 'pain') {
    return shell(
      <>
        <PainView
          title={changing ? 'Schmerzwert ändern' : complete ? 'Kurzblock fertig' : 'Schmerz bis jetzt'}
          heading={changing ? 'Wie stark war der Schmerz?' : undefined}
          summary={summary} error={painError} current={changing ? (daily?.logs.find(l => l.id === logIdRef.current)?.painDuring ?? null) : null}
          onPick={onPickPain} onWarn={() => setSheet('warn')}
        />
        {sheet === 'warn' && <WarnSheet {...warnProps()} onClose={() => setSheet(null)} />}
      </>
    )
  }

  // result
  const today = dayRef.current
  const logs = daily?.logs ?? []
  const log = logs.find(l => l.id === logIdRef.current) ?? { ...run, painDuring: null }
  const prefs = daily?.prefs ?? boot.prefs
  const rotHold = multi ? null : buildPlan(rehab, prefs).find(e => e.key === 'rehab_iso_er_ir.er')?.holdS
  const suggestion = !declined && run?.status === 'done' && !log.extra && rotHold != null
    ? rotationSuggestion(logs, rotHold, { painLimit, raisedOn: prefs.rotationRaisedOn })
    : null
  return shell(
    <>
      <ResultView
        log={log} minutes={minutes} exercisesText={`${doneCount} von ${items.length} Übungen`} painLimit={painLimit}
        partial={run?.status !== 'done'}
        dots={weekDots(logs, today, rehab.startedAt ? rehabDay(rehab.startedAt) : null)}
        count={series(logs, today)} showZero={showZeroSeries(logs, today)}
        suggestion={suggestion} undoLeft={undoLeft}
        onChangePain={() => { setChanging(true); setPainError(null); setStage('pain') }}
        onDone={onExit} onWarn={() => setSheet('warn')}
        onApplySuggestion={() => saveHold('rehab_iso_er_ir', suggestion.to, rehabDay()).catch(console.error)}
        onDeclineSuggestion={() => setDeclined(true)}
      />
      {sheet === 'warn' && <WarnSheet {...warnProps()} onClose={() => setSheet(null)} />}
    </>
  )
}
