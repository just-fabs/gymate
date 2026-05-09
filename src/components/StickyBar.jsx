import React from 'react'

export default function StickyBar({
  currentSet, isMinimized, onToggle, onSetDone, onSkip,
  pauseRemaining, pauseTotal, pauseRunning, onPauseReset,
}) {
  const pauseActive = pauseRunning || pauseRemaining === 0
  const pauseDone   = pauseRemaining === 0

  if (isMinimized) {
    return (
      <div className="bg-surface-2 border-b border-white/10">
        <button
          onClick={onToggle}
          className="w-full flex items-center justify-between px-4 py-1.5 text-slate-500 hover:text-slate-300 transition-colors"
        >
          <span className="text-xs">Satzführung</span>
          <span className="text-xs">▼</span>
        </button>
      </div>
    )
  }

  return (
    <div className="bg-surface-2 border-b border-white/10 shadow-md">
      <div className="px-4 py-2.5">
        <div className="flex items-start justify-between mb-2">
          <div className="flex-1 min-w-0 mr-2">
            {currentSet ? (
              <>
                <div className="text-xs text-slate-400 truncate leading-tight">{currentSet.exerciseName}</div>
                <div className="text-sm font-bold text-white leading-snug">
                  {currentSet.setLabel} · {currentSet.weight} kg
                  {currentSet.reps ? ` × ${currentSet.reps} Wdh.` : ' – freie Wdh.'}
                </div>
              </>
            ) : (
              <div className="text-sm text-slate-400 leading-snug">Sätze erledigt – RIR eintragen ↓</div>
            )}
          </div>
          <button
            onClick={onToggle}
            className="text-slate-500 hover:text-slate-300 transition-colors text-xs mt-0.5 flex-shrink-0"
          >
            ▲
          </button>
        </div>

        {currentSet && (
          <div className="flex gap-2">
            <button
              onClick={onSetDone}
              className="flex-1 py-2 rounded-xl bg-primary text-white text-sm font-semibold active:scale-95 transition-transform"
            >
              ✓ Satz erledigt
            </button>
            {currentSet.isWarmup && (
              <button
                onClick={onSkip}
                className="py-2 px-4 rounded-xl bg-surface-3 text-slate-400 text-sm active:scale-95 transition-transform"
                title="Aufwärmsatz überspringen"
              >
                ⏭
              </button>
            )}
          </div>
        )}

        {/* Kompakter Pausentimer */}
        {pauseActive && (
          <div className={`mt-2 flex items-center gap-2 rounded-xl px-3 py-1.5 transition-all
            ${pauseDone ? 'bg-green-900/30' : 'bg-indigo-900/20'}`}>
            {pauseDone ? (
              <span className="text-green-400 text-xs font-bold flex-1 animate-pulse">✓ Pause vorbei – Los!</span>
            ) : (
              <>
                <div className="flex-1 h-1.5 bg-surface-3 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-primary/70 rounded-full transition-all duration-1000"
                    style={{ width: `${(pauseRemaining / pauseTotal) * 100}%` }}
                  />
                </div>
                <span className="text-xs font-mono font-bold text-white w-8 text-right tabular-nums">
                  {pauseRemaining}s
                </span>
              </>
            )}
            <button
              onClick={onPauseReset}
              className="text-slate-600 hover:text-slate-400 text-xs active:scale-90 transition-all ml-1"
            >
              ✕
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
