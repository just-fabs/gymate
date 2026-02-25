import React, { useState, useEffect, useRef } from 'react'

const PRESETS = [30, 60, 90]

export default function PauseTimer() {
  const [selected, setSelected] = useState(60)   // vorgewählte Zeit
  const [remaining, setRemaining] = useState(null) // null = nicht aktiv
  const [running, setRunning] = useState(false)
  const intervalRef = useRef(null)

  // Countdown-Tick
  useEffect(() => {
    if (running && remaining > 0) {
      intervalRef.current = setInterval(() => {
        setRemaining(r => {
          if (r <= 1) {
            clearInterval(intervalRef.current)
            setRunning(false)
            // Vibration wenn fertig
            if (navigator.vibrate) navigator.vibrate([200, 100, 200, 100, 400])
            return 0
          }
          return r - 1
        })
      }, 1000)
    }
    return () => clearInterval(intervalRef.current)
  }, [running])

  function start(seconds) {
    clearInterval(intervalRef.current)
    setSelected(seconds)
    setRemaining(seconds)
    setRunning(true)
  }

  function reset() {
    clearInterval(intervalRef.current)
    setRunning(false)
    setRemaining(null)
  }

  const progress = remaining !== null ? (remaining / selected) : 1
  const isDone = remaining === 0
  const isActive = running || isDone

  return (
    <div className={`mx-4 mb-3 rounded-2xl px-4 py-3 transition-all
      ${isActive
        ? isDone
          ? 'bg-green-900/40 border border-green-500/40'
          : 'bg-indigo-900/30 border border-primary/30'
        : 'bg-surface-2 border border-white/5'}`}>

      <div className="flex items-center justify-between gap-3">
        {/* Preset-Buttons */}
        <div className="flex gap-2">
          {PRESETS.map(s => (
            <button
              key={s}
              onClick={() => start(s)}
              className={`px-3 py-1.5 rounded-xl text-sm font-bold transition-all active:scale-90
                ${selected === s && isActive
                  ? 'bg-primary text-white shadow-lg'
                  : 'bg-surface-3 text-slate-400 hover:text-white'}`}
            >
              {s}s
            </button>
          ))}
        </div>

        {/* Countdown-Anzeige */}
        {isActive ? (
          <div className="flex items-center gap-3 flex-1 justify-end">
            {isDone ? (
              <span className="text-green-400 font-bold text-sm animate-pulse">
                ✓ Los geht's!
              </span>
            ) : (
              <>
                {/* Fortschrittsbalken */}
                <div className="flex-1 h-2 bg-surface-3 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-primary rounded-full transition-all duration-1000"
                    style={{ width: `${progress * 100}%` }}
                  />
                </div>
                {/* Zeit */}
                <span className="text-white font-bold text-lg w-10 text-right tabular-nums">
                  {remaining}s
                </span>
              </>
            )}
            <button
              onClick={reset}
              className="text-slate-500 hover:text-slate-300 text-lg active:scale-90 transition-all"
            >
              ✕
            </button>
          </div>
        ) : (
          <span className="text-slate-500 text-xs">Pause starten</span>
        )}
      </div>
    </div>
  )
}
