import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react'
import { db, calcWeight } from '../db/database'
import { useLiveQuery } from 'dexie-react-hooks'
import WorkoutCard from '../components/WorkoutCard'
import CardioWarmup from '../components/CardioWarmup'
import PauseTimer from '../components/PauseTimer'
import StickyBar from '../components/StickyBar'
import { completeWorkout, skipWorkout, forceCompleteWorkout, findActiveLog } from '../logic/autoregulation'
import { calcWarmupSets } from '../logic/warmup'

const DAY_NAMES = { 1: 'Tag A', 2: 'Tag B', 3: 'Tag C' }
const WARMUP_COUNT = 5
const MUSCLE_GROUP_LABELS = {
  triceps: 'Trizeps',
  biceps: 'Bizeps',
  rear_delts_upper_back: 'Hintere Schulter / oberer Ruecken',
  core: 'Core',
  side_delts: 'Seitliche Schulter',
}

function computeCurrentSet(activeCardId, log, exercises, warmupCheckedMap, warmupSetsMap) {
  if (!activeCardId || !log || !exercises) return null
  const exLog = log.exercises.find(e => e.exerciseId === activeCardId)
  const exercise = exercises[activeCardId]
  if (!exLog || !exercise || exLog.manuallyClosed) return null

  const checked = warmupCheckedMap[activeCardId] ?? Array(WARMUP_COUNT).fill(false)
  const warmupSets = warmupSetsMap[activeCardId] ?? null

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
      }
    }
  }

  // Arbeitssätze
  const setsCompleted = exLog.setsCompleted ?? 0
  if (setsCompleted < exercise.setGoal) {
    return {
      exerciseName: exercise.name,
      setLabel: `Satz ${setsCompleted + 1}/${exercise.setGoal}`,
      weight: exLog.weight,
      reps: exercise.repsPerSet,
      isWarmup: false,
    }
  }

  return null // Alle Sätze erledigt, RIR noch ausstehend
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
  const [pauseDurations, setPauseDurations]     = useState({ main: 180, variation: 150, accessory: 90 })
  const [leavingForLater, setLeavingForLater]   = useState(false)
  const [isWorkoutPaused, setIsWorkoutPaused]   = useState(false)
  const startRef                                = useRef(null)
  const pausedTotalRef                          = useRef(0)
  const pausedStartedRef                        = useRef(null)
  const timerIntervalRef                        = useRef(null)
  const pauseIntervalRef                        = useRef(null)
  const allDoneRef                              = useRef(false)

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
      if (pe) setPauseEnabled(pe.value)
      if (pd) setPauseDurations(pd.value)

      // Letzte Dauer für diesen Tag laden
      const allLogs = await db.workoutLogs.toArray()
      const prev = allLogs
        .filter(l => l.day === currentDay && l.completed && l.startedAt && l.endedAt && l.id !== log.id)
        .sort((a, b) => b.startedAt - a.startedAt)[0]
      if (prev) {
        const pauseMs = prev.totalPausedMs ?? 0
        setPrevDuration(Math.max(0, Math.floor((prev.endedAt - prev.startedAt - pauseMs) / 1000)))
      }
    }
    init()
  }, [])

  // Pause-Countdown
  useEffect(() => {
    if (!pauseRunning) return
    pauseIntervalRef.current = setInterval(() => {
      setPauseRemaining(r => {
        if (r <= 1) {
          clearInterval(pauseIntervalRef.current)
          setPauseRunning(false)
          return 0
        }
        return r - 1
      })
    }, 1000)
    return () => clearInterval(pauseIntervalRef.current)
  }, [pauseRunning])

  function startPauseTimer(duration) {
    clearInterval(pauseIntervalRef.current)
    setPauseTotal(duration)
    setPauseRemaining(duration)
    setPauseRunning(true)
  }

  function resetPauseTimer() {
    clearInterval(pauseIntervalRef.current)
    setPauseRunning(false)
    setPauseRemaining(null)
    setPauseTotal(null)
  }

  // Globaler Workout-Timer
  useEffect(() => {
    if (!logId) return
    timerIntervalRef.current = setInterval(() => {
      if (!startRef.current) return
      const livePausedMs = pausedStartedRef.current ? Math.max(0, Date.now() - pausedStartedRef.current) : 0
      const elapsedMs = Date.now() - startRef.current - pausedTotalRef.current - livePausedMs
      setElapsedSecs(Math.max(0, Math.floor(elapsedMs / 1000)))
    }, 1000)
    return () => clearInterval(timerIntervalRef.current)
  }, [logId])

  const log = useLiveQuery(() => logId ? db.workoutLogs.get(logId) : null, [logId, refreshTick])
  const exercises = useLiveQuery(async () => {
    const all = await db.exercises.toArray()
    return all.reduce((acc, e) => { acc[e.id] = e; return acc }, {})
  })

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
      setsMap[exLog.exerciseId] = calcWarmupSets(exLog.weight, barbellWeight, exercise.rounding ?? 2.5, plateCounts)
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

  // Timer stoppen wenn alle Übungen abgeschlossen
  useEffect(() => {
    if (!allDone || allDoneRef.current || !logId) return
    allDoneRef.current = true
    clearInterval(timerIntervalRef.current)
    const now = Date.now()
    if (startRef.current) {
      const elapsedMs = now - startRef.current - pausedTotalRef.current
      setElapsedSecs(Math.max(0, Math.floor(elapsedMs / 1000)))
    }
    db.workoutLogs.update(logId, { endedAt: now, pausedAt: null, totalPausedMs: pausedTotalRef.current })
  }, [allDone, logId])

  const currentSet = useMemo(
    () => computeCurrentSet(activeCardId, log, exercises, warmupCheckedMap, warmupSetsMap),
    [activeCardId, log, exercises, warmupCheckedMap, warmupSetsMap]
  )
  const accessoryOptions = useMemo(() => {
    if (!exercises) return []
    return Object.values(exercises)
      .filter(e => e.type === 'accessory')
      .sort((a, b) => a.name.localeCompare(b.name))
  }, [exercises])
  const accessorySlotIds = useMemo(() => {
    if (!log || !exercises) return []
    return log.exercises
      .filter(exLog => exercises[exLog.exerciseId]?.type === 'accessory')
      .map(exLog => exLog.exerciseId)
  }, [log, exercises])
  const accessoryGroupBySlot = useMemo(() => {
    if (!exercises || accessorySlotIds.length === 0) return []
    return accessorySlotIds.map(id => exercises[id]?.muscleGroup ?? null)
  }, [accessorySlotIds, exercises])

  // StickyBar auto-aufklappen wenn alle Sätze erledigt aber RIR fehlt
  useEffect(() => {
    if (currentSet === null && barMinimized && !allDone) setBarMinimized(false)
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

  async function handleAccessorySwap(slotIdx, nextExerciseId) {
    if (!logId || !exercises || !nextExerciseId) return
    const currentAccessoryId = accessorySlotIds[slotIdx]
    if (!currentAccessoryId || currentAccessoryId === nextExerciseId) return
    if (accessorySlotIds.some((id, idx) => idx !== slotIdx && id === nextExerciseId)) return

    const selectedExercise = exercises[nextExerciseId]
    if (!selectedExercise) return

    const logData = await db.workoutLogs.get(logId)
    if (!logData) return
    let accessorySeen = -1
    const updated = logData.exercises.map(exLog => {
      const ex = exercises[exLog.exerciseId]
      if (ex?.type !== 'accessory') return exLog
      accessorySeen += 1
      if (accessorySeen !== slotIdx) return exLog
      return {
        exerciseId: selectedExercise.id,
        weight: calcWeight(selectedExercise.trainingMax, selectedExercise.intensity, selectedExercise.rounding),
        repsPerSet: selectedExercise.repsPerSet,
        setGoal: selectedExercise.setGoal,
        setsCompleted: null,
        rirOnLastSet: null,
        lastSetRIRTarget: selectedExercise.lastSetRIRTarget,
        notes: '',
        manuallyClosed: false,
      }
    })

    await db.workoutLogs.update(logId, { exercises: updated })
    setWarmupCheckedMap(prev => {
      const next = { ...prev }
      delete next[currentAccessoryId]
      next[nextExerciseId] = Array(WARMUP_COUNT).fill(false)
      return next
    })
    setWarmupSetsMap(prev => {
      const next = { ...prev }
      delete next[currentAccessoryId]
      return next
    })
    if (activeCardId === currentAccessoryId) setActiveCardId(nextExerciseId)
    refresh()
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
      setTimeout(() => onNavigate('dashboard'), 2000)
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
      setTimeout(() => onNavigate('dashboard'), 2000)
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

  if (done) {
    return (
      <div className="screen items-center justify-center">
        <div className="text-center px-8">
          <div className="text-6xl mb-4">🎉</div>
          <h2 className="text-2xl font-bold text-white mb-2">Einheit abgeschlossen!</h2>
          <p className="text-slate-400">Training Maxes wurden angepasst.</p>
        </div>
      </div>
    )
  }
  if (skipped) {
    return (
      <div className="screen items-center justify-center">
        <div className="text-center px-8">
          <div className="text-6xl mb-4">⏭</div>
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
          <div className="text-6xl mb-4">🛑</div>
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
          <div className="text-6xl mb-4">⏸</div>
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
          <div className="text-5xl mb-3">ℹ️</div>
          <h2 className="text-xl font-bold text-white mb-2">Kein aktives Training</h2>
          <p className="text-slate-400">Du wirst zum Dashboard weitergeleitet.</p>
        </div>
      </div>
    )
  }

  return (
    <div className="screen">
      <div className="px-4 pt-4 pb-2 flex justify-between items-center">
        <div>
          <h1 className="text-xl font-bold text-white">Woche {week} — {DAY_NAMES[day]}</h1>
          <p className="text-xs text-slate-500">{filledCount}/{totalCount} Übungen eingetragen</p>
        </div>
        <div className="flex flex-col items-end gap-0.5">
          <div className="text-xs text-slate-500">{log?.date}</div>
          {elapsedSecs > 0 && (
            <div className="text-sm font-mono text-primary">⏱ {formatElapsed(elapsedSecs)}</div>
          )}
          {prevDuration !== null && (
            <div className="text-xs text-slate-600">Letzte Zeit: {formatElapsed(prevDuration)}</div>
          )}
          <button
            onClick={isWorkoutPaused ? handleResumeWorkout : handlePauseWorkout}
            disabled={completing}
            className={`mt-1 px-2 py-1 rounded-lg text-xs font-semibold transition-all
              ${isWorkoutPaused ? 'bg-green-700 text-white' : 'bg-surface-3 text-slate-300'}`}
          >
            {isWorkoutPaused ? '▶ Resume' : '⏸ Pause'}
          </button>
        </div>
      </div>

      {isWorkoutPaused && (
        <div className="mx-4 mb-2 px-3 py-2 rounded-xl bg-indigo-900/30 border border-indigo-700/30 text-xs text-indigo-200">
          Workout pausiert. Mit Resume im Header weitermachen.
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

      {!isWorkoutPaused && log && exercises && accessorySlotIds.length > 0 && (
        <div className="mx-4 mb-3 card">
          <div className="text-xs uppercase tracking-wider text-slate-500 mb-2">Assistenzübungen wechseln</div>
          <div className="space-y-2">
            {accessorySlotIds.map((selectedId, idx) => {
              const targetGroup = accessoryGroupBySlot[idx]
              const groupLabel = MUSCLE_GROUP_LABELS[targetGroup] ?? 'Assistenz'
              return (
                <div key={`workout-accessory-slot-${idx}`}>
                  <div className="text-xs text-slate-500 mb-1">
                    Slot {idx + 1}: {groupLabel} (Austausch)
                  </div>
                  <select
                    value={selectedId}
                    onChange={e => handleAccessorySwap(idx, e.target.value)}
                    className="w-full bg-surface-2 text-white px-3 py-2 rounded-lg border border-white/10 text-sm outline-none focus:border-primary/50"
                  >
                    {accessoryOptions
                      .filter(option => !targetGroup || option.muscleGroup === targetGroup)
                      .map(option => {
                        const chosenElsewhere = accessorySlotIds.some((id, idIdx) => idIdx !== idx && id === option.id)
                        const isCurrent = selectedId === option.id
                        return (
                          <option key={option.id} value={option.id} disabled={chosenElsewhere && !isCurrent}>
                            {option.name}
                          </option>
                        )
                      })}
                  </select>
                </div>
              )
            })}
          </div>
        </div>
      )}

      <PauseTimer
        remaining={pauseRemaining}
        total={pauseTotal}
        running={pauseRunning}
        onStart={startPauseTimer}
        onReset={resetPauseTimer}
        presets={[pauseDurations.main, pauseDurations.variation, pauseDurations.accessory]}
      />

      {/* Fixierte Satzführungs-Leiste */}
      {log && exercises && (
        <StickyBar
          currentSet={currentSet}
          isMinimized={barMinimized}
          onToggle={() => setBarMinimized(p => !p)}
          onSetDone={handleSatzErledigt}
          onSkip={handleSkipWarmup}
          pauseRemaining={pauseRemaining}
          pauseTotal={pauseTotal}
          pauseRunning={pauseRunning}
          onPauseReset={resetPauseTimer}
        />
      )}

      <div className={`screen-content ${isWorkoutPaused ? 'opacity-70 pointer-events-none select-none' : ''}`}>
        {log && exercises ? (
          <>
            <CardioWarmup />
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
              />
            ))}

            <div className="mt-2 space-y-2 pb-4">
              {allDone && (
                <button className="btn-primary bg-green-600 hover:bg-green-700"
                  onClick={handleComplete} disabled={completing}>
                  {completing ? 'Wird gespeichert...' : '✓ Einheit abschließen'}
                </button>
              )}

              {!allDone && (
                !showForceConfirm ? (
                  <button className="btn-secondary w-full py-3 text-center"
                    onClick={() => setShowForceConfirm(true)}>
                    ☑ Als erledigt abhaken
                  </button>
                ) : (
                  <div className="card border border-amber-800/50">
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
                )
              )}

              {!showSkipConfirm ? (
                <button className="w-full py-2 text-slate-500 text-sm hover:text-slate-300 transition-colors"
                  onClick={() => setShowSkipConfirm(true)}>
                  ⏭ Training überspringen
                </button>
              ) : (
                <div className="card border border-red-900/50">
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

              {!showAbortConfirm ? (
                <button className="w-full py-2 text-slate-600 text-sm hover:text-red-400 transition-colors"
                  onClick={() => setShowAbortConfirm(true)}>
                  🛑 Training beenden
                </button>
              ) : (
                <div className="card border border-red-900/50">
                  <p className="text-sm text-slate-300 mb-3">
                    Was möchtest du tun? Du kannst das Training pausieren oder endgültig verwerfen.
                  </p>
                  <div className="space-y-2">
                    <button className="w-full py-2 rounded-xl bg-indigo-700 text-white text-sm font-semibold"
                      onClick={handlePauseAndLeave} disabled={completing}>
                      {completing ? '...' : '⏸ Später fortsetzen'}
                    </button>
                    <button className="w-full py-2 rounded-xl bg-red-800 text-white text-sm font-semibold"
                      onClick={handleAbortWorkout} disabled={completing}>
                      {completing ? '...' : '🗑 Endgültig verwerfen'}
                    </button>
                    <button className="w-full py-2 rounded-xl bg-surface-3 text-slate-300 text-sm"
                      onClick={() => setShowAbortConfirm(false)}>Abbrechen</button>
                  </div>
                </div>
              )}
            </div>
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
