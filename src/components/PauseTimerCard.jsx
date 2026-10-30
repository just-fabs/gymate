import React, { useEffect } from 'react'
import { beep } from '../logic/pause'

function clock(s) {
  const m = Math.floor(s / 60)
  return `${m}:${String(s % 60).padStart(2, '0')}`
}

/**
 * Pausentimer-Karte. Rein darstellend — Start/Reset/Anpassen kommen aus dem Workout-Screen
 * (Interval-Logik bleibt dort in startPauseTimer).
 */
export default function PauseTimerCard({
  pauseRemaining, pauseTotal, pauseRunning, presets, onStart, onReset, onAdjust, soundEnabled = true,
}) {
  const active = pauseRunning || pauseRemaining === 0
  const finished = pauseRemaining === 0

  // Vibration + Ton wenn Pausentimer abgelaufen
  useEffect(() => {
    if (pauseRemaining !== 0) return
    if (navigator.vibrate) navigator.vibrate([200, 100, 200, 100, 400])
    if (soundEnabled) beep()
  }, [pauseRemaining === 0])

  if (!active) {
    return (
      <div className="mt-3 flex items-center gap-2 flex-wrap">
        <span className="text-xs text-faint">Pause</span>
        {presets.map(s => (
          <button
            key={s}
            onClick={() => onStart(s)}
            className="h-11 px-4 rounded-full bg-raised text-white text-sm font-medium num active:scale-90 transition-all"
          >
            {clock(s)}
          </button>
        ))}
      </div>
    )
  }

  const pct = pauseTotal ? Math.max(0, Math.min(100, (pauseRemaining / pauseTotal) * 100)) : 0
  const pill = 'h-11 px-4 rounded-full bg-[#3a3735] text-white text-sm font-medium active:scale-95 transition-transform'
  return (
    <div className="bg-raised rounded-2xl px-4 py-3.5 mt-3" role="timer" aria-label="Pausentimer">
      <div className="flex justify-between items-baseline">
        {finished ? (
          <span className="text-2xl font-semibold text-positive animate-pulse">Los!</span>
        ) : (
          <b className="text-2xl font-semibold text-white num">{clock(pauseRemaining)}</b>
        )}
        <span className="text-sm text-muted num">{finished ? 'Pause vorbei' : `Pause, ${clock(pauseTotal)}`}</span>
      </div>
      <div className="h-1.5 bg-[#3a3735] rounded-full overflow-hidden mt-2.5">
        <div className="h-full bg-white rounded-full transition-all duration-1000" style={{ width: `${pct}%` }} />
      </div>
      <div className="flex gap-2 mt-3">
        <button className={pill} onClick={() => onAdjust(-15)} disabled={finished}>−15 s</button>
        <button className={pill} onClick={() => onAdjust(15)} disabled={finished}>+15 s</button>
        <button className={`${pill} flex-1`} onClick={onReset}>Überspringen</button>
      </div>
    </div>
  )
}
