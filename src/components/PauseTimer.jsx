import React, { useEffect } from 'react'

/**
 * Kontrollierter Pausentimer.
 * Eigener State lebt in Workout.jsx (lifted up).
 * Props: remaining (null = inaktiv, 0 = fertig), total, running, onStart(secs), onReset, presets
 */
export default function PauseTimer({ remaining, total, running, onStart, onReset, presets }) {
  // Vibration wenn Timer abgelaufen
  useEffect(() => {
    if (remaining === 0 && navigator.vibrate) {
      navigator.vibrate([200, 100, 200, 100, 400])
    }
  }, [remaining === 0])

  const isDone    = remaining === 0
  const isActive  = running || isDone
  const progress  = (total > 0 && remaining !== null) ? remaining / total : 1

  return (
    <div className={`mx-4 mb-3 rounded-2xl px-4 py-3 transition-all
      ${isActive
        ? isDone
          ? 'bg-green-900/40 border border-green-500/40'
          : 'bg-indigo-900/30 border border-primary/30'
        : 'bg-surface-2 border border-white/5'}`}>

      <div className="flex items-center justify-between gap-3">
        {/* Manuelle Preset-Buttons */}
        <div className="flex gap-2">
          {presets.map(s => (
            <button
              key={s}
              onClick={() => onStart(s)}
              className={`px-3 py-1.5 rounded-xl text-sm font-bold transition-all active:scale-90
                ${total === s && isActive
                  ? 'bg-primary text-white shadow-lg'
                  : 'bg-surface-3 text-slate-400 hover:text-white'}`}
            >
              {s}s
            </button>
          ))}
        </div>

        {/* Anzeige */}
        {isActive ? (
          <div className="flex items-center gap-3 flex-1 justify-end">
            {isDone ? (
              <span className="text-green-400 font-bold text-sm animate-pulse">✓ Los geht's!</span>
            ) : (
              <>
                <div className="flex-1 h-2 bg-surface-3 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-primary rounded-full transition-all duration-1000"
                    style={{ width: `${progress * 100}%` }}
                  />
                </div>
                <span className="text-white font-bold text-lg w-10 text-right tabular-nums">
                  {remaining}s
                </span>
              </>
            )}
            <button
              onClick={onReset}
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
