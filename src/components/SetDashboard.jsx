import React, { useEffect } from 'react'
import BarbellView from './BarbellView'
import DumbbellView from './DumbbellView'
import { IconCheck, IconSkip, IconChevronDown, IconChevronUp, IconX } from './Icons'
import { formatWeight } from '../logic/equipment'
import { beep } from '../logic/pause'

/**
 * Festes Satz-Dashboard im oberen Bereich des Workout-Screens.
 * Zeigt den aktuellen Satz inkl. Scheibenbelegung, den Erledigt-Button
 * und den kompakten Pausentimer. Die Übungsliste scrollt darunter.
 */
export default function SetDashboard({
  currentSet, allDone, completing,
  isMinimized, onToggle,
  onSetDone, onSkip, onSkipAllWarmup, onComplete,
  pauseRemaining, pauseTotal, pauseRunning, onPauseStart, onPauseReset, pausePresets,
  barbellWeight, soundEnabled = true,
}) {
  const pauseActive = pauseRunning || pauseRemaining === 0
  const pauseDone   = pauseRemaining === 0

  // Vibration + Ton wenn Pausentimer abgelaufen
  useEffect(() => {
    if (pauseRemaining !== 0) return
    if (navigator.vibrate) navigator.vibrate([200, 100, 200, 100, 400])
    if (soundEnabled) beep()
  }, [pauseRemaining === 0])

  if (isMinimized) {
    return (
      <div className="bg-surface-2 border-b border-white/10">
        <button
          onClick={onToggle}
          className="w-full flex items-center justify-between px-4 py-1.5 text-slate-500 hover:text-slate-300 transition-colors"
        >
          <span className="text-xs">
            {currentSet ? `${currentSet.exerciseName} · ${currentSet.setLabel}` : 'Satzführung'}
          </span>
          <IconChevronDown size={14} />
        </button>
      </div>
    )
  }

  const dumbbell = currentSet?.equipment === 'dumbbell'
  const showBarbell =
    !dumbbell &&
    currentSet?.plates &&
    currentSet.type !== 'accessory' &&
    currentSet.plates.perSide >= 0
  const showDumbbell = dumbbell && currentSet?.type !== 'accessory'

  return (
    <div className="bg-surface-2 border-b border-white/10 shadow-md">
      <div className="px-4 py-2.5">
        <div className="flex items-start justify-between">
          <div className="flex-1 min-w-0 mr-2">
            {currentSet ? (
              <>
                <div className="text-xs text-slate-400 truncate leading-tight">{currentSet.exerciseName}</div>
                <div className="text-base font-bold text-white leading-snug">
                  {currentSet.setLabel} · {formatWeight(currentSet, currentSet.weight)}
                  {currentSet.reps ? ` × ${currentSet.reps} Wdh.` : ' – freie Wdh.'}
                </div>
              </>
            ) : allDone ? (
              <div className="text-sm font-semibold text-green-400 leading-snug">Alle Übungen eingetragen</div>
            ) : (
              <div className="text-sm text-slate-400 leading-snug">Sätze erledigt – RIR eintragen ↓</div>
            )}
          </div>
          <button
            onClick={onToggle}
            className="text-slate-500 hover:text-slate-300 transition-colors mt-0.5 flex-shrink-0"
          >
            <IconChevronUp size={14} />
          </button>
        </div>

        {showBarbell && (
          <BarbellView
            plates={currentSet.plates.plates}
            barbellWeight={currentSet.barWeight ?? barbellWeight}
            perSide={currentSet.plates.perSide}
            possible={currentSet.plates.possible}
            remainder={currentSet.plates.remainder}
            className="bg-surface-3"
          />
        )}

        {showDumbbell && (
          <DumbbellView weightPerHand={currentSet.weight / 2} className="bg-surface-3" />
        )}

        {currentSet && (
          <div className="flex gap-2 mt-2">
            <button
              onClick={onSetDone}
              className="flex-1 py-2.5 rounded-xl bg-primary text-white text-sm font-semibold active:scale-95 transition-transform flex items-center justify-center gap-1.5"
            >
              <IconCheck size={15} /> Satz erledigt
            </button>
            {currentSet.isWarmup && (
              <button
                onClick={onSkip}
                className="py-2 px-4 rounded-xl bg-surface-3 text-slate-400 active:scale-95 transition-transform"
                title="Aufwärmsatz überspringen"
              >
                <IconSkip size={15} />
              </button>
            )}
          </div>
        )}

        {currentSet?.isWarmup && (
          <button
            onClick={onSkipAllWarmup}
            className="w-full mt-1.5 py-1 text-xs text-slate-500 hover:text-slate-300 text-center transition-colors"
          >
            Schon aufgewärmt? Alle Aufwärmsätze dieser Übung überspringen
          </button>
        )}

        {allDone && !currentSet && (
          <button
            onClick={onComplete}
            disabled={completing}
            className="w-full mt-2 py-2.5 rounded-xl bg-green-600 text-white text-sm font-semibold active:scale-95 transition-transform flex items-center justify-center gap-1.5"
          >
            <IconCheck size={15} /> {completing ? 'Wird gespeichert...' : 'Einheit abschließen'}
          </button>
        )}

        {/* Kompakter Pausentimer */}
        {pauseActive ? (
          <div className={`mt-2 flex items-center gap-2 rounded-xl px-3 py-1.5 transition-all
            ${pauseDone ? 'bg-green-900/30' : 'bg-surface-3/50'}`}>
            {pauseDone ? (
              <span className="text-green-400 text-xs font-bold flex-1 animate-pulse">Pause vorbei – los!</span>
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
              className="text-slate-600 hover:text-slate-400 active:scale-90 transition-all ml-1"
            >
              <IconX size={12} />
            </button>
          </div>
        ) : !allDone && (
          <div className="mt-2 flex items-center gap-2">
            <span className="text-xs text-slate-600">Pause</span>
            {pausePresets.map(s => (
              <button
                key={s}
                onClick={() => onPauseStart(s)}
                className="px-2.5 py-1 rounded-lg bg-surface-3 text-slate-400 text-xs font-semibold active:scale-90 transition-all hover:text-white"
              >
                {s}s
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
