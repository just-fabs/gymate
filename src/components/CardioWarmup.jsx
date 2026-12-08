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
      <div className="card border-l-4  opacity-80 flex items-center gap-3">
        <span className="flex-shrink-0 w-9 h-9 rounded-full flex items-center justify-center bg-raised text-muted"><IconRun size={16} /></span>
        <div className="flex-1 min-w-0">
          <div className="font-semibold text-white text-sm">Cardio Warmup</div>
          <div className="text-xs text-muted">Abgeschlossen · wird für diese Einheit nicht erneut angezeigt</div>
        </div>
        <span className="text-xs px-2 py-0.5 rounded-full font-semibold bg-raised text-positive">✓ erledigt</span>
      </div>
    )
  }

  return (
    <div className="card border-l-4 ">
      <div className="flex items-start justify-between mb-3">
        <div>
          <h3 className="font-semibold text-white text-base flex items-center gap-2"><IconRun size={17} /> Cardio Warmup</h3>
          <span className="text-xs text-muted">5 Minuten vor dem Training</span>
        </div>
        <button
          onClick={skip}
          className="min-h-[48px] text-faint hover:text-muted text-xs px-3 rounded-lg bg-raised active:scale-95 transition-all"
        >
          Überspringen
        </button>
      </div>

      <div className="text-center py-3">
        <div className="text-5xl font-semibold text-white num">
          {String(mins).padStart(2, '0')}:{String(secs).padStart(2, '0')}
        </div>
        <div className="text-xs text-faint mt-1">verbleibend</div>
      </div>

      <div className="h-1.5 bg-raised rounded-full overflow-hidden mb-3">
        <div
          className="h-full bg-white rounded-full transition-all duration-1000"
          style={{ width: `${progress * 100}%` }}
        />
      </div>

      <button
        onClick={() => setRunning(r => !r)}
        className={`w-full h-12 rounded-full font-semibold active:scale-[.98] transition-all
                    flex items-center justify-center gap-2
          ${running ? 'bg-raised text-muted' : 'bg-white text-black'}`}
      >
        {running
          ? <><IconPause size={13} /> Pause</>
          : <><IconPlay size={13} /> {secondsLeft === DURATION ? 'Starten' : 'Weiter'}</>}
      </button>
    </div>
  )
}
