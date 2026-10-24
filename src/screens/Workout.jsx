import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react'
import { db } from '../db/database'
import { useLiveQuery } from 'dexie-react-hooks'
import WorkoutCard from '../components/WorkoutCard'
import CardioWarmup from '../components/CardioWarmup'
import SetDashboard from '../components/SetDashboard'
import WorkoutSummary from '../components/WorkoutSummary'
import { completeWorkout, skipWorkout, forceCompleteWorkout, findActiveLog, closeTiming } from '../logic/autoregulation'
import { lastSessionDurationMs } from '../logic/stats'
import { calcWarmupSets } from '../logic/warmup'
import { calcPlatesPerSide } from '../logic/plateCalculator'
import { effectiveBarWeight, usesBarbellPlates } from '../logic/equipment'
import { dayName, sessionTargets } from '../logic/program'
import { pausePresets, primeAudio } from '../logic/pause'
import {
  IconDots, IconPlay, IconPause, IconSkip, IconStop, IconTrash, IconCheck, IconInfo
} from '../components/Icons'

const WARMUP_COUNT = 5

function computeCurrentSet(activeCardId, log, exercises, warmupCheckedMap, warmupSetsMap, barbellConfig) {
  if (!activeCardId || !log || !exercises) return null
  const exLog = log.exercises.find(e => e.exerciseId === activeCardId)
  const exercise = exercises[activeCardId]
  if (!exLog || !exercise || exLog.manuallyClosed) return null

  const checked = warmupCheckedMap[activeCardId] ?? Array(WARMUP_COUNT).fill(false)
  const warmupSets = warmupSetsMap[activeCardId] ?? null
  const barWeight = effectiveBarWeight(exercise, barbellConfig.barbellWeight)
  const plated = usesBarbellPlates(exercise)

  // Nächster offener Aufwärmsatz
  if (warmupSets) {
    const nextIdx = checked.findIndex(v => !v)
    if (nextIdx !== -1) {
      const ws = warmupSets[nextIdx]
      return {
        exerciseName: exercise.name,
        setLabel: ws.label,
        weight: ws.weight,
        reps: ws.reps,
        isWarmup: true,
        warmupIdx: nextIdx,
        plates: ws.plates,
        type: exercise.type,
        equipment: exercise.equipment ?? 'barbell',
        barWeight,
      }
    }
  }

  // Arbeitssätze — Soll kommt aus dem Log (Wochenschema), Übung nur als Fallback für Alt-Logs
  const { setGoal, repsPerSet } = sessionTargets(exLog, exercise)
  const setsCompleted = exLog.setsCompleted ?? 0
  if (setsCompleted < setGoal) {
    return {
      exerciseName: exercise.name,
      setLabel: `Satz ${setsCompleted + 1}/${setGoal}`,
      weight: exLog.weight,
      reps: repsPerSet,
      isWarmup: false,
      plates: plated ? calcPlatesPerSide(exLog.weight, barWeight, barbellConfig.plateCounts) : null,
      type: exercise.type,
      equipment: exercise.equipment ?? 'barbell',
      barWeight,
    }
  }

  return null // Alle Sätze erledigt, RIR noch ausstehend
}

function MenuItem({ icon, label, danger, onClick }) {
  return (
    <button
      onClick={onClick}
      className={`w-full flex items-center gap-2.5 px-3.5 py-2.5 text-sm text-left transition-colors
        ${danger ? 'text-red-400 hover:bg-red-900/20' : 'text-slate-200 hover:bg-surface-3'}`}
    >
      {icon}{label}
    </button>
  )
}

export default function Workout({ onNavigate }) {
  const [week, setWeek]               = useState(6)
  const [day, setDay]                 = useState(1)
  const [logId, setLogId]             = useState(null)
  const [completing, setCompleting]   = useState(false)
  const [done, setDone]               = useState(false)
  const [skipped, setSkipped]         = useState(false)
  const [aborted, setAborted]         = useState(false)
  const [noActiveLog, setNoActiveLog] = useState(false)
  const [showMenu, setShowMenu]                 = useState(false)
  const [showSkipConfirm, setShowSkipConfirm]   = useState(false)
  const [showForceConfirm, setShowForceConfirm] = useState(false)
  const [showAbortConfirm, setShowAbortConfirm] = useState(false)
  const [refreshTick, setRefreshTick] = useState(0)
  const [activeCardId, setActiveCardId] = useState(null)
  const [warmupCheckedMap, setWarmupCheckedMap] = useState({})
  const [warmupSetsMap, setWarmupSetsMap]       = useState({})
  const [barbellConfig, setBarbellConfig]       = useState({ barbellWeight: 20, plateCounts: {} })
  const [barMinimized, setBarMinimized]         = useState(false)
  const [elapsedSecs, setElapsedSecs]           = useState(0)
  const [prevDuration, setPrevDuration]         = useState(null)
  const [pauseRemaining, setPauseRemaining]     = useState(null)
  const [pauseTotal, setPauseTotal]             = useState(null)
  const [pauseRunning, setPauseRunning]         = useState(false)
  const [pauseEnabled, setPauseEnabled]         = useState(true)
  const [pauseDurations, setPauseDurations]     = useState({ main: 180, variation: 120, accessory: 60 })
  const [pauseSound, setPauseSound]             = useState(true)
  const [leavingForLater, setLeavingForLater]   = useState(false)
  const [isWorkoutPaused, setIsWorkoutPaused]   = useState(false)
  const startRef                                = useRef(null)
  const pausedTotalRef                          = useRef(0)
  const pausedStartedRef                        = useRef(null)
  const timerIntervalRef                        = useRef(null)
  const pauseIntervalRef                        = useRef(null)
  const allDoneRef                              = useRef(false)
  const pauseStartedAtRef                       = useRef(null) // timestamp when pause-between-sets timer started
  const pauseTotalRef                           = useRef(null) // total seconds for current pause-between-sets timer

  useEffect(() => {
    async function init() {
      const w  = await db.appState.get('currentWeek')
      const d  = await db.appState.get('currentDay')
      const bw = await db.appState.get('barbellWeight')
      const pc = await db.appState.get('plateCounts')
      const currentWeek = w?.value ?? 6
      const currentDay  = d?.value ?? 1
      setWeek(currentWeek)
      setDay(currentDay)
      setBarbellConfig({ barbellWeight: bw?.value ?? 20, plateCounts: pc?.value ?? {} })
      const log = await findActiveLog(currentWeek, currentDay)
      if (!log) {
        setNoActiveLog(true)
        setTimeout(() => onNavigate('dashboard'), 1000)
        return
      }
      startRef.current = log?.startedAt ?? null
      pausedTotalRef.current = log?.totalPausedMs ?? 0
      pausedStartedRef.current = log?.pausedAt ?? null
      setIsWorkoutPaused(Boolean(log?.pausedAt))
      setLogId(log.id)

      // Pausentimer-Einstellungen laden
      const pe = await db.appState.get('pauseTimerEnabled')
      const pd = await db.appState.get('pauseTimerDurations')
      const ps = await db.appState.get('pauseSoundEnabled')
      if (pe) setPauseEnabled(pe.value)
      if (pd) setPauseDurations(pd.value)
      if (ps) setPauseSound(ps.value)

      // Letzte Dauer für diesen Tag (im selben Programm) laden
      const prevMs = lastSessionDurationMs(await db.workoutLogs.toArray(), log)
      if (prevMs != null) setPrevDuration(Math.floor(prevMs / 1000))
    }
    init()
  }, [])

  // Pause-Countdown — timestamp-basiert, läuft korrekt im Hintergrund.
  // Reagiert auf Rückkehr aus dem Hintergrund (Tab/App wieder aktiv).
  useEffect(() => {
    function onVisibility() {
      if (document.visibilityState === 'visible') tickPause()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [])

  function tickPause() {
    if (!pauseStartedAtRef.current || !pauseTotalRef.current) return
    const elapsed = Math.floor((Date.now() - pauseStartedAtRef.current) / 1000)
    const remaining = Math.max(0, pauseTotalRef.current - elapsed)
    setPauseRemaining(remaining)
    if (remaining <= 0) {
      clearInterval(pauseIntervalRef.current)
      pauseIntervalRef.current = null
      setPauseRunning(false)
    }
  }

  // Startet (oder restartet) den Pausentimer. Baut das Interval HIER direkt auf,
  // statt über einen Effekt mit `pauseRunning` als Dependency: lief bereits ein
  // Timer (z. B. weil ein weiterer Satz erledigt wird, während die vorherige
  // Pause noch zählt), blieb `pauseRunning` beim erneuten `setPauseRunning(true)`
  // unverändert (true -> true) — React hat den Effekt dann NICHT neu ausgeführt,
  // und `clearInterval` im alten Effekt-Aufruf hatte bereits das einzige laufende
  // Interval gekappt, ohne dass ein neues entstand. Ergebnis: der Countdown blieb
  // stehen, bis man ihn über das X manuell zurücksetzte und neu startete — genau
  // der gemeldete Bug "nur der erste Satz triggert den Pausentimer".
  function startPauseTimer(duration) {
    // Läuft immer aus einem User-Gesture heraus ("Satz erledigt"/Preset-Button) —
    // genau hier erlaubt die Autoplay-Policy das Entsperren des AudioContext.
    primeAudio()
    clearInterval(pauseIntervalRef.current)
    pauseStartedAtRef.current = Date.now()
    pauseTotalRef.current = duration
    setPauseTotal(duration)
    setPauseRemaining(duration)
    setPauseRunning(true)
    pauseIntervalRef.current = setInterval(tickPause, 1000)
  }

  function resetPauseTimer() {
    clearInterval(pauseIntervalRef.current)
    pauseIntervalRef.current = null
    pauseStartedAtRef.current = null
    pauseTotalRef.current = null
    setPauseRunning(false)
    setPauseRemaining(null)
    setPauseTotal(null)
  }

  const log = useLiveQuery(() => logId ? db.workoutLogs.get(logId) : null, [logId, refreshTick])
  // Cardio-Warmup-Status pro Einheit (logId) — einmal übersprungen/abgeschlossen bleibt es
  const cardioByLog = useLiveQuery(async () => (await db.appState.get('cardioByLog'))?.value ?? {}, [refreshTick])
  const cardioDone = logId ? !!cardioByLog?.[logId] : false
  async function markCardioDone() {
    if (!logId) return
    await db.appState.put({ key: 'cardioByLog', value: { ...(cardioByLog ?? {}), [logId]: true } })
  }
  const exercises = useLiveQuery(async () => {
    const all = await db.exercises.toArray()
    return all.reduce((acc, e) => { acc[e.id] = e; return acc }, {})
  })
  const completedLogs = useLiveQuery(async () => {
    const all = await db.workoutLogs.toArray()
    return all
      .filter(l => l.completed)
      .sort((a, b) => (b.week * 10 + b.day) - (a.week * 10 + a.day))
  })

  // "Letztes Mal"-Kontext: jüngster abgeschlossener Log-Eintrag je Übung
  const lastByExercise = useMemo(() => {
    if (!completedLogs) return {}
    const map = {}
    for (const l of completedLogs) {
      if (l.id === logId) continue
      for (const el of l.exercises) {
        if (!map[el.exerciseId] && el.setsCompleted !== null) {
          map[el.exerciseId] = { ...el, date: l.date }
        }
      }
    }
    return map
  }, [completedLogs, logId])

  const refresh = useCallback(() => setRefreshTick(t => t + 1), [])

  // Aufwärmsätze für alle Übungen berechnen sobald Daten verfügbar
  useEffect(() => {
    if (!log || !exercises) return
    const { barbellWeight, plateCounts } = barbellConfig
    const setsMap = {}
    const checkedMap = {}
    for (const exLog of log.exercises) {
      const exercise = exercises[exLog.exerciseId]
      if (!exercise) continue
      // Assistenzübungen brauchen kein separates Aufwärmen — direkt loslegen
      if (exercise.type === 'accessory') continue
      const barWeight = effectiveBarWeight(exercise, barbellWeight)
      setsMap[exLog.exerciseId] = calcWarmupSets(exLog.weight, barWeight, exercise.rounding ?? 2.5, plateCounts, exercise.equipment)
      // Bestehende Checkbox-States beibehalten
      checkedMap[exLog.exerciseId] = warmupCheckedMap[exLog.exerciseId] ?? Array(WARMUP_COUNT).fill(false)
    }
    setWarmupSetsMap(setsMap)
    setWarmupCheckedMap(prev => {
      const next = { ...prev }
      for (const id of Object.keys(checkedMap)) {
        if (!next[id]) next[id] = checkedMap[id]
      }
      return next
    })
  }, [log?.id, exercises, barbellConfig])

  // Sobald der erste Arbeitssatz einer Übung eingetragen ist, gelten die
  // Aufwärmsätze als erledigt — egal ob über Satzführung oder Stepper.
  useEffect(() => {
    if (!log) return
    setWarmupCheckedMap(prev => {
      let changed = false
      const next = { ...prev }
      for (const exLog of log.exercises) {
        if ((exLog.setsCompleted ?? 0) < 1) continue
        const cur = next[exLog.exerciseId]
        if (!cur || cur.some(v => !v)) {
          next[exLog.exerciseId] = Array(WARMUP_COUNT).fill(true)
          changed = true
        }
      }
      return changed ? next : prev
    })
  }, [log])

  // Erste unerledigte Übung als aktiv setzen
  useEffect(() => {
    if (log && !activeCardId) {
      const first = log.exercises.find(e => !e.manuallyClosed && (e.setsCompleted === null || e.rirOnLastSet === null))
      setActiveCardId((first ?? log.exercises[0])?.exerciseId ?? null)
    }
  }, [log])

  const filledCount = log?.exercises?.filter(
    e => e.manuallyClosed || (e.setsCompleted !== null && e.rirOnLastSet !== null)
  ).length ?? 0
  const totalCount = log?.exercises?.length ?? 0
  const allDone    = totalCount > 0 && filledCount === totalCount

  // Globaler Workout-Timer — berechnet aus Timestamp, korrekt nach Hintergrund-Rückkehr.
  // Steht, solange alles erledigt ist; wird eine Übung wieder geöffnet, läuft er weiter.
  useEffect(() => {
    if (!logId || allDone) return

    function tick() {
      if (!startRef.current) return
      const livePausedMs = pausedStartedRef.current ? Math.max(0, Date.now() - pausedStartedRef.current) : 0
      const elapsedMs = Date.now() - startRef.current - pausedTotalRef.current - livePausedMs
      setElapsedSecs(Math.max(0, Math.floor(elapsedMs / 1000)))
    }

    timerIntervalRef.current = setInterval(tick, 1000)

    function onVisibility() {
      if (document.visibilityState === 'visible') tick()
    }
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      clearInterval(timerIntervalRef.current)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [logId, allDone])

  // Alle Übungen fertig → Ende festhalten (eine laufende Pause wird eingerechnet, nicht
  // als Trainingszeit gezählt). Wird danach wieder eine Übung geöffnet, endedAt zurücknehmen —
  // sonst endet die Dauer beim ersten „alles fertig", obwohl weitertrainiert wird.
  useEffect(() => {
    if (!logId) return
    if (allDone && !allDoneRef.current) {
      allDoneRef.current = true
      const timing = closeTiming({ pausedAt: pausedStartedRef.current, totalPausedMs: pausedTotalRef.current })
      pausedTotalRef.current = timing.totalPausedMs
      pausedStartedRef.current = null
      setIsWorkoutPaused(false)
      if (startRef.current) {
        setElapsedSecs(Math.max(0, Math.floor((timing.endedAt - startRef.current - timing.totalPausedMs) / 1000)))
      }
      db.workoutLogs.update(logId, timing)
    } else if (!allDone && allDoneRef.current) {
      allDoneRef.current = false
      db.workoutLogs.update(logId, { endedAt: null })
    }
  }, [allDone, logId])

  const currentSet = useMemo(
    () => computeCurrentSet(activeCardId, log, exercises, warmupCheckedMap, warmupSetsMap, barbellConfig),
    [activeCardId, log, exercises, warmupCheckedMap, warmupSetsMap, barbellConfig]
  )

  // Dashboard auto-aufklappen wenn RIR-Eingabe ansteht oder alles fertig ist
  useEffect(() => {
    if (currentSet === null && barMinimized) setBarMinimized(false)
  }, [currentSet])

  function handleWarmupCheck(exerciseId, idx) {
    setWarmupCheckedMap(prev => ({
      ...prev,
      [exerciseId]: (prev[exerciseId] ?? Array(WARMUP_COUNT).fill(false)).map((v, j) => j === idx ? !v : v)
    }))
  }

  async function handleSatzErledigt() {
    if (!currentSet || !activeCardId || !logId) return
    if (currentSet.isWarmup) {
      handleWarmupCheck(activeCardId, currentSet.warmupIdx)
    } else {
      const logData = await db.workoutLogs.get(logId)
      const exLog = logData.exercises.find(e => e.exerciseId === activeCardId)
      if (!exLog) return
      const newCount = (exLog.setsCompleted ?? 0) + 1
      const updated = logData.exercises.map(e =>
        e.exerciseId === activeCardId ? { ...e, setsCompleted: newCount } : e
      )
      await db.workoutLogs.update(logId, { exercises: updated })
      refresh()

      if (pauseEnabled) {
        const exerciseType = exercises?.[activeCardId]?.type ?? 'main'
        startPauseTimer(pauseDurations[exerciseType] ?? 180)
      }
    }
  }

  function handleSkipWarmup() {
    if (!currentSet?.isWarmup || !activeCardId) return
    handleWarmupCheck(activeCardId, currentSet.warmupIdx)
  }

  /** "Bin schon warm" — markiert ALLE Aufwärmsätze der aktiven Übung auf einen Schlag als erledigt. */
  function handleSkipAllWarmup() {
    if (!currentSet?.isWarmup || !activeCardId) return
    setWarmupCheckedMap(prev => ({
      ...prev,
      [activeCardId]: Array(WARMUP_COUNT).fill(true)
    }))
  }

  function handleUpdate() {
    refresh()
  }

  async function handleConfirmRIR() {
    if (!logId) return
    const freshLog = await db.workoutLogs.get(logId)
    if (!freshLog) return
    const nextEx = freshLog.exercises.find(
      e => e.exerciseId !== activeCardId &&
           !e.manuallyClosed &&
           (e.setsCompleted === null || e.rirOnLastSet === null)
    )
    if (nextEx) setActiveCardId(nextEx.exerciseId)
  }

  function formatElapsed(s) {
    const h = Math.floor(s / 3600)
    const m = Math.floor((s % 3600) / 60)
    const sec = s % 60
    if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
    return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
  }

  async function handleComplete() {
    if (!logId || completing) return
    setCompleting(true)
    try {
      const freq = (await db.appState.get('frequency'))?.value ?? 3
      await completeWorkout(logId, freq)
      setDone(true)
    } catch (e) { console.error(e) }
    finally { setCompleting(false) }
  }

  async function handleSkip() {
    const freq = (await db.appState.get('frequency'))?.value ?? 3
    await skipWorkout(week, day, freq)
    setSkipped(true)
    setTimeout(() => onNavigate('dashboard'), 1500)
  }

  async function handleForceComplete() {
    if (!logId || completing) return
    setCompleting(true)
    try {
      const freq = (await db.appState.get('frequency'))?.value ?? 3
      await forceCompleteWorkout(logId, freq)
      setDone(true)
    } catch (e) { console.error(e) }
    finally { setCompleting(false) }
  }

  async function handleAbortWorkout() {
    if (!logId || completing) return
    setCompleting(true)
    try {
      clearInterval(timerIntervalRef.current)
      clearInterval(pauseIntervalRef.current)
      setPauseRunning(false)
      setPauseRemaining(null)
      setPauseTotal(null)

      const activeLog = await db.workoutLogs.get(logId)
      if (activeLog && !activeLog.completed) {
        await db.workoutLogs.delete(logId)
      }

      setAborted(true)
      setTimeout(() => onNavigate('dashboard'), 1200)
    } catch (e) { console.error(e) }
    finally { setCompleting(false) }
  }

  async function handlePauseAndLeave() {
    if (!logId || completing) return
    setCompleting(true)
    try {
      clearInterval(pauseIntervalRef.current)
      setPauseRunning(false)
      setPauseRemaining(null)
      setPauseTotal(null)
      const now = Date.now()
      pausedStartedRef.current = now
      setIsWorkoutPaused(true)
      await db.workoutLogs.update(logId, {
        pausedAt: now,
        totalPausedMs: pausedTotalRef.current
      })
      setLeavingForLater(true)
      setTimeout(() => onNavigate('dashboard'), 900)
    } catch (e) { console.error(e) }
    finally { setCompleting(false) }
  }

  async function handlePauseWorkout() {
    if (!logId || completing || isWorkoutPaused) return
    setCompleting(true)
    try {
      const now = Date.now()
      pausedStartedRef.current = now
      setIsWorkoutPaused(true)
      await db.workoutLogs.update(logId, {
        pausedAt: now,
        totalPausedMs: pausedTotalRef.current
      })
    } catch (e) { console.error(e) }
    finally { setCompleting(false) }
  }

  async function handleResumeWorkout() {
    if (!logId || completing || !isWorkoutPaused) return
    setCompleting(true)
    try {
      const now = Date.now()
      const pausedDelta = pausedStartedRef.current ? Math.max(0, now - pausedStartedRef.current) : 0
      const nextPausedMs = pausedTotalRef.current + pausedDelta
      pausedTotalRef.current = nextPausedMs
      pausedStartedRef.current = null
      setIsWorkoutPaused(false)
      await db.workoutLogs.update(logId, {
        pausedAt: null,
        totalPausedMs: nextPausedMs
      })
    } catch (e) { console.error(e) }
    finally { setCompleting(false) }
  }

  if (done && logId) {
    return <WorkoutSummary logId={logId} onDone={() => onNavigate('dashboard')} />
  }
  if (skipped) {
    return (
      <div className="screen items-center justify-center">
        <div className="text-center px-8">
          <div className="text-slate-400 mb-4 flex justify-center"><IconSkip size={48} /></div>
          <h2 className="text-2xl font-bold text-white mb-2">Training übersprungen</h2>
          <p className="text-slate-400">Weiter zum nächsten Tag.</p>
        </div>
      </div>
    )
  }
  if (aborted) {
    return (
      <div className="screen items-center justify-center">
        <div className="text-center px-8">
          <div className="text-red-400 mb-4 flex justify-center"><IconStop size={48} /></div>
          <h2 className="text-2xl font-bold text-white mb-2">Training beendet</h2>
          <p className="text-slate-400">Die aktive Einheit wurde verworfen.</p>
        </div>
      </div>
    )
  }
  if (leavingForLater) {
    return (
      <div className="screen items-center justify-center">
        <div className="text-center px-8">
          <div className="text-orange-300 mb-4 flex justify-center"><IconPause size={48} /></div>
          <h2 className="text-2xl font-bold text-white mb-2">Training pausiert</h2>
          <p className="text-slate-400">Du kannst die Einheit später fortsetzen.</p>
        </div>
      </div>
    )
  }
  if (noActiveLog) {
    return (
      <div className="screen items-center justify-center">
        <div className="text-center px-8">
          <div className="text-slate-400 mb-3 flex justify-center"><IconInfo size={40} /></div>
          <h2 className="text-xl font-bold text-white mb-2">Kein aktives Training</h2>
          <p className="text-slate-400">Du wirst zum Dashboard weitergeleitet.</p>
        </div>
      </div>
    )
  }

  return (
    <div className="screen">
      <div className="px-4 pt-4 pb-2 flex justify-between items-start">
        <div>
          <h1 className="text-xl font-bold text-white">Woche {week} — {dayName(day, log?.program)}</h1>
          <p className="text-xs text-slate-500">{filledCount}/{totalCount} Übungen eingetragen</p>
          {log?.deload && (
            <p className="text-xs text-sky-300">Deload-Woche · −10 % Gewicht · TM eingefroren</p>
          )}
          {prevDuration !== null && (
            <p className="text-xs text-slate-600">Letzte Zeit: {formatElapsed(prevDuration)}</p>
          )}
        </div>
        <div className="flex items-center gap-2">
          {elapsedSecs > 0 && (
            <span className="text-sm font-mono text-primary">{formatElapsed(elapsedSecs)}</span>
          )}
          <div className="relative">
            <button
              onClick={() => setShowMenu(m => !m)}
              className="p-2 rounded-xl bg-surface-3 text-slate-300 active:scale-95 transition-all"
              title="Menü"
            >
              <IconDots size={16} />
            </button>
            {showMenu && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setShowMenu(false)} />
                <div className="absolute right-0 top-11 z-50 w-56 bg-surface-2 border border-white/10 rounded-xl shadow-xl overflow-hidden">
                  <MenuItem
                    icon={isWorkoutPaused ? <IconPlay size={14} /> : <IconPause size={14} />}
                    label={isWorkoutPaused ? 'Fortsetzen' : 'Pausieren'}
                    onClick={() => { setShowMenu(false); isWorkoutPaused ? handleResumeWorkout() : handlePauseWorkout() }}
                  />
                  <MenuItem
                    icon={<IconPause size={14} />}
                    label="Später fortsetzen"
                    onClick={() => { setShowMenu(false); handlePauseAndLeave() }}
                  />
                  {!allDone && (
                    <MenuItem
                      icon={<IconCheck size={14} />}
                      label="Als erledigt abhaken"
                      onClick={() => { setShowMenu(false); setShowForceConfirm(true) }}
                    />
                  )}
                  <MenuItem
                    icon={<IconSkip size={14} />}
                    label="Tag überspringen"
                    onClick={() => { setShowMenu(false); setShowSkipConfirm(true) }}
                  />
                  <MenuItem
                    icon={<IconTrash size={14} />}
                    label="Training verwerfen"
                    danger
                    onClick={() => { setShowMenu(false); setShowAbortConfirm(true) }}
                  />
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {isWorkoutPaused && (
        <div className="mx-4 mb-2 px-3 py-2 rounded-xl bg-orange-900/30 border border-orange-700/30 flex items-center justify-between">
          <span className="text-xs text-orange-200">Workout pausiert</span>
          <button
            onClick={handleResumeWorkout}
            disabled={completing}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-green-700 text-white text-xs font-semibold active:scale-95 transition-all"
          >
            <IconPlay size={11} /> Fortsetzen
          </button>
        </div>
      )}

      {showForceConfirm && (
        <div className="mx-4 mb-2 card border border-amber-800/50">
          <p className="text-sm text-amber-300 mb-3">
            Einheit als erledigt markieren? Nicht ausgefüllte Übungen werden für die Autoregulation übersprungen.
          </p>
          <div className="flex gap-2">
            <button className="flex-1 py-2 rounded-xl bg-surface-3 text-slate-300 text-sm"
              onClick={() => setShowForceConfirm(false)}>Abbrechen</button>
            <button className="flex-1 py-2 rounded-xl bg-amber-700 text-white text-sm font-semibold"
              onClick={handleForceComplete} disabled={completing}>
              {completing ? '...' : 'Abhaken'}
            </button>
          </div>
        </div>
      )}

      {showSkipConfirm && (
        <div className="mx-4 mb-2 card border border-red-900/50">
          <p className="text-sm text-slate-300 mb-3">
            Tag überspringen? Woche/Tag rückt vor – ohne TM-Anpassung.
          </p>
          <div className="flex gap-2">
            <button className="flex-1 py-2 rounded-xl bg-surface-3 text-slate-300 text-sm"
              onClick={() => setShowSkipConfirm(false)}>Abbrechen</button>
            <button className="flex-1 py-2 rounded-xl bg-red-800 text-white text-sm font-semibold"
              onClick={handleSkip}>Überspringen</button>
          </div>
        </div>
      )}

      {showAbortConfirm && (
        <div className="mx-4 mb-2 card border border-red-900/50">
          <p className="text-sm text-slate-300 mb-3">
            Training endgültig verwerfen? Alle Eingaben dieser Einheit gehen verloren.
          </p>
          <div className="flex gap-2">
            <button className="flex-1 py-2 rounded-xl bg-surface-3 text-slate-300 text-sm"
              onClick={() => setShowAbortConfirm(false)}>Abbrechen</button>
            <button className="flex-1 py-2 rounded-xl bg-red-800 text-white text-sm font-semibold"
              onClick={handleAbortWorkout} disabled={completing}>
              {completing ? '...' : 'Verwerfen'}
            </button>
          </div>
        </div>
      )}

      {log && (
        <div className="px-4 mb-2">
          <div className="h-1 bg-surface-3 rounded-full overflow-hidden">
            <div className="h-full bg-primary rounded-full transition-all duration-500"
              style={{ width: `${totalCount ? (filledCount / totalCount * 100) : 0}%` }} />
          </div>
        </div>
      )}

      {/* Festes Satz-Dashboard */}
      {log && exercises && (
        <SetDashboard
          currentSet={currentSet}
          allDone={allDone}
          completing={completing}
          isMinimized={barMinimized}
          onToggle={() => setBarMinimized(p => !p)}
          onSetDone={handleSatzErledigt}
          onSkip={handleSkipWarmup}
          onSkipAllWarmup={handleSkipAllWarmup}
          onComplete={handleComplete}
          pauseRemaining={pauseRemaining}
          pauseTotal={pauseTotal}
          pauseRunning={pauseRunning}
          onPauseStart={startPauseTimer}
          onPauseReset={resetPauseTimer}
          pausePresets={pausePresets(pauseDurations)}
          soundEnabled={pauseSound}
          barbellWeight={barbellConfig.barbellWeight}
        />
      )}

      <div className={`screen-content ${isWorkoutPaused ? 'opacity-70' : ''}`}>
        {log && exercises ? (
          <>
            <CardioWarmup initialDone={cardioDone} onDone={markCardioDone} />
            {log.exercises.map(exLog => (
              <WorkoutCard
                key={exLog.exerciseId}
                exerciseLog={exLog}
                exercise={exercises[exLog.exerciseId]}
                logId={logId}
                onUpdate={handleUpdate}
                onConfirmRIR={handleConfirmRIR}
                isActive={activeCardId === exLog.exerciseId}
                onActivate={() => setActiveCardId(exLog.exerciseId)}
                warmupChecked={warmupCheckedMap[exLog.exerciseId]}
                onWarmupCheck={(idx) => handleWarmupCheck(exLog.exerciseId, idx)}
                warmupSets={warmupSetsMap[exLog.exerciseId]}
                barbellWeight={barbellConfig.barbellWeight}
                plateCounts={barbellConfig.plateCounts}
                lastTime={lastByExercise[exLog.exerciseId]}
                deloadActive={!!log.deload}
              />
            ))}

            {allDone && (
              <button className="btn-primary bg-green-600 hover:bg-green-700 mt-2 mb-4"
                onClick={handleComplete} disabled={completing}>
                {completing ? 'Wird gespeichert...' : 'Einheit abschließen'}
              </button>
            )}
          </>
        ) : (
          <div className="flex items-center justify-center h-40">
            <div className="text-slate-500">Lade Training...</div>
          </div>
        )}
      </div>
    </div>
  )
}
