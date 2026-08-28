import React, { useState, useEffect, useRef } from 'react'
import { IconCheck, IconRun, IconPlay, IconPause } from './Icons'

const DURATION = 5 * 60

export default function CardioWarmup({ initialDone = false, onDone }) {
  const [secondsLeft, setSecondsLeft] = useState(DURATION)
  const [running, setRunning] = useState(false)
  const [done, setDone] = useState(initialDone)
  const startedAtRef   = useRef(null) // wall-clock timestamp when current segment started
  const accumulatedRef = useRef(0)    // total elapsed seconds across all previous segments

  useEffect(() => {
    if (!running) return

    startedAtRef.current = Date.now()

    function tick() {
      const elapsed = accumulatedRef.current + Math.floor((Date.now() - startedAtRef.current) / 1000)
      const left = Math.max(0, DURATION - elapsed)
      setSecondsLeft(left)
      if (left <= 0) {
        setRunning(false)
        finishDone()
      }
    }

    const id = setInterval(tick, 1000)

    function onVisibility() {
      if (document.visibilityState === 'visible') tick()
    }
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', onVisibility)
      if (startedAtRef.current) {
        accumulatedRef.current += Math.floor((Date.now() - startedAtRef.current) / 1000)
        startedAtRef.current = null
      }
    }
  }, [running])

  function finishDone() {
    setDone(true)
    onDone?.()
  }

  function skip() {
    setRunning(false)
    finishDone()
  }

  const mins = Math.floor(secondsLeft / 60)
  const secs = secondsLeft % 60
  const progress = (DURATION - secondsLeft) / DURATION

  if (done) {
    return (
      <div className="card border-l-4 border-l-orange-500 opacity-80 flex items-center gap-3">
        <span className="flex-shrink-0 w-9 h-9 rounded-full flex items-center justify-center bg-orange-900/40 text-orange-300"><IconRun size={16} /></span>
        <div className="flex-1 min-w-0">
          <div className="font-semibold text-white text-sm">Cardio Warmup</div>
          <div className="text-xs text-slate-400">Abgeschlossen · wird für diese Einheit nicht erneut angezeigt</div>
        </div>
        <span className="text-[11px] px-2 py-0.5 rounded-full font-semibold bg-green-900/30 text-green-400">✓ erledigt</span>
      </div>
    )
  }

  return (
    <div className="card border-l-4 border-l-amber-500">
      <div className="flex items-start justify-between mb-3">
        <div>
          <h3 className="font-bold text-white text-base flex items-center gap-2"><IconRun size={17} /> Cardio Warmup</h3>
          <span className="text-xs text-amber-400">5 Minuten vor dem Training</span>
        </div>
        <button
          onClick={skip}
          className="text-slate-500 hover:text-slate-300 text-xs px-2 py-1 rounded-lg bg-surface-3 active:scale-95 transition-all"
        >
          Überspringen
        </button>
      </div>

      <div className="text-center py-3">
        <div className="text-5xl font-bold text-white font-mono tracking-widest">
          {String(mins).padStart(2, '0')}:{String(secs).padStart(2, '0')}
        </div>
        <div className="text-xs text-slate-500 mt-1">verbleibend</div>
      </div>

      <div className="h-1.5 bg-surface-3 rounded-full overflow-hidden mb-3">
        <div
          className="h-full bg-amber-500 rounded-full transition-all duration-1000"
          style={{ width: `${progress * 100}%` }}
        />
      </div>

      <button
        onClick={() => setRunning(r => !r)}
        className={`w-full py-3 rounded-xl font-semibold text-white active:scale-95 transition-all
                    flex items-center justify-center gap-2
          ${running ? 'bg-surface-3 text-slate-300' : 'bg-amber-600'}`}
      >
        {running
          ? <><IconPause size={13} /> Pause</>
          : <><IconPlay size={13} /> {secondsLeft === DURATION ? 'Starten' : 'Weiter'}</>}
      </button>
    </div>
  )
}
