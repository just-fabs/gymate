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
      <div className="bg-ground border-b border-rule">
        <button
          onClick={onToggle}
          className="w-full flex items-center justify-between px-4 py-1.5 text-faint hover:text-muted transition-colors"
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
    <div className="bg-ground border-b border-rule">
      <div className="px-4 py-2.5">
        <div className="flex items-start justify-between">
          <div className="flex-1 min-w-0 mr-2">
            {currentSet ? (
              <>
                <div className="text-base font-medium text-white truncate leading-tight">{currentSet.exerciseName}</div>
                <div className="text-sm text-muted num mt-0.5">
                  {currentSet.setLabel}{currentSet.reps ? ` · ${currentSet.reps} Wdh.` : ' · freie Wdh.'}
                </div>
                <div className="text-[40px] leading-[44px] font-semibold text-primary num mt-1" style={{ letterSpacing: '-0.02em' }}>
                  {formatWeight(currentSet, currentSet.weight)}
                </div>
              </>
            ) : allDone ? (
              <div className="text-sm font-semibold text-positive leading-snug">Alle Übungen eingetragen</div>
            ) : (
              <div className="text-sm text-muted leading-snug">Sätze erledigt – RIR eintragen ↓</div>
            )}
          </div>
          <button
            onClick={onToggle}
            className="text-faint hover:text-muted transition-colors mt-0.5 flex-shrink-0"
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
            className="bg-surface"
          />
        )}

        {showDumbbell && (
          <DumbbellView weightPerHand={currentSet.weight / 2} className="bg-surface" />
        )}

        {currentSet && (
          <div className="flex gap-2 mt-2">
            <button
              onClick={onSetDone}
              className="flex-1 h-12 rounded-full bg-white text-black text-base font-semibold active:scale-[.98] transition-transform flex items-center justify-center gap-1.5"
            >
              <IconCheck size={15} /> Satz erledigt
            </button>
            {currentSet.isWarmup && (
              <button
                onClick={onSkip}
                className="w-12 h-12 flex items-center justify-center rounded-full bg-raised text-muted active:scale-95 transition-transform"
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
            className="w-full mt-1.5 py-1 text-xs text-faint hover:text-muted text-center transition-colors"
          >
            Schon aufgewärmt? Alle Aufwärmsätze dieser Übung überspringen
          </button>
        )}

        {allDone && !currentSet && (
          <button
            onClick={onComplete}
            disabled={completing}
            className="w-full mt-2 h-12 rounded-full bg-white text-black text-base font-semibold active:scale-[.98] transition-transform flex items-center justify-center gap-1.5"
          >
            <IconCheck size={15} /> {completing ? 'Wird gespeichert...' : 'Einheit abschließen'}
          </button>
        )}

        {/* Kompakter Pausentimer */}
        {pauseActive ? (
          <div className={`mt-2 flex items-center gap-3 rounded-2xl px-4 py-3 transition-all bg-raised
            ${pauseDone ? '' : ''}`}>
            {pauseDone ? (
              <span className="text-positive text-xs font-semibold flex-1 animate-pulse">Pause vorbei – los!</span>
            ) : (
              <>
                <div className="flex-1 h-1.5 bg-[#3a3735] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-white rounded-full transition-all duration-1000"
                    style={{ width: `${(pauseRemaining / pauseTotal) * 100}%` }}
                  />
                </div>
                <span className="text-2xl font-semibold text-white min-w-[3rem] text-right tabular-nums">
                  {pauseRemaining}s
                </span>
              </>
            )}
            <button
              onClick={onPauseReset}
              className="text-faint hover:text-muted active:scale-90 transition-all ml-1"
            >
              <IconX size={12} />
            </button>
          </div>
        ) : !allDone && (
          <div className="mt-2 flex items-center gap-2">
            <span className="text-xs text-faint">Pause</span>
            {pausePresets.map(s => (
              <button
                key={s}
                onClick={() => onPauseStart(s)}
                className="h-9 px-4 rounded-full bg-raised text-white text-sm font-medium active:scale-90 transition-all hover:text-white"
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
