import React from 'react'
import { IconX, IconPlay, IconPause, IconSkip, IconChevronLeft, IconCheck, IconAlert } from './Icons'
import { WeekDots, SeriesBlock } from './RehabTodayCard'
import { doseLabel, sideLabel } from '../logic/rehabBlock'

/** Reine Darstellung des Reha-Players (UX-Spec B4). Zustand und Zeit liegen im Container. */

export const fmt = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

const ghostBtn = 'h-16 min-h-[64px] shrink-0 rounded-full border border-control text-white text-[13px] font-medium flex flex-col items-center justify-center gap-0.5 active:scale-[.98] transition-transform'
const whiteBtn = 'h-16 min-h-[64px] shrink-0 rounded-full bg-white text-black text-base font-semibold flex items-center justify-center gap-2 active:scale-[.98] transition-transform'

// ─── Bausteine ─────────────────────────────────────────────────────────────

export function Segments({ plan, state }) {
  // Segment je Übung: weiß = fertig/übersprungen, hell = aktuell, grau = offen
  return (
    <div className="flex gap-1" role="img" aria-label="Fortschritt der Übungen">
      {plan.map((ex, i) => {
        const done = state.skipped[i] || state.segs.every((s, k) => !(s.ex === i && s.kind === 'work') || state.done[k])
        const cur = state.segs[state.idx].ex === i
        return <span key={ex.key} className={`h-1 flex-1 rounded-full ${done ? 'bg-white' : cur ? 'bg-[#8f8c88]' : 'bg-control'}`} />
      })}
    </div>
  )
}

export function SetDots({ total, current, done }) {
  if (total <= 1) return <div className="h-7" />
  return (
    <div className="flex gap-2 h-7 items-center" role="img" aria-label={`Satz ${current + 1} von ${total}, ${done} erledigt`}>
      {Array.from({ length: total }, (_, i) => {
        const isDone = i < done
        return (
          <span key={i} className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold num
            ${isDone ? 'bg-primary text-black' : i === current ? 'border-2 border-white text-white' : 'border-2 border-control text-faint'}`}>
            {isDone ? <IconCheck size={13} strokeWidth={3} /> : i + 1}
          </span>
        )
      })}
    </div>
  )
}

function Bar({ value }) {
  return (
    <div className="w-3/4 h-1.5 rounded-full bg-control overflow-hidden" role="presentation">
      <div className="h-full bg-white rounded-full" style={{ width: `${Math.round((value ?? 0) * 100)}%` }} />
    </div>
  )
}

function Stepper({ ex, onHold }) {
  const [lo, hi] = ex.holdRange ?? [5, 60]
  const set = d => onHold(ex.holdKey, Math.min(hi, Math.max(lo, ex.holdS + d)))
  return (
    <div className="flex items-center gap-3" onClick={e => e.stopPropagation()}>
      <button type="button" aria-label="5 Sekunden weniger" className="w-11 h-11 rounded-full bg-active text-xl font-medium flex items-center justify-center disabled:opacity-30"
        disabled={ex.holdS <= lo} onClick={() => set(-5)}>−</button>
      <div className="text-center min-w-[72px]" role="group" aria-label="Haltezeit">
        <div className="text-2xl font-semibold num leading-none">{ex.holdS} s</div>
        <div className="text-[11px] text-faint mt-1">Haltezeit</div>
      </div>
      <button type="button" aria-label="5 Sekunden mehr" className="w-11 h-11 rounded-full bg-active text-xl font-medium flex items-center justify-center disabled:opacity-30"
        disabled={ex.holdS >= hi} onClick={() => set(5)}>+</button>
    </div>
  )
}

// ─── Fläche je Phase ───────────────────────────────────────────────────────

function Label({ children }) { return <div className="text-sm text-muted mb-1">{children}</div> }
const Big = ({ size = 128, dim, children }) => (
  <div role="timer" aria-live="off" className={`font-semibold num leading-none tracking-tight ${dim ? 'text-[#8f8c88]' : 'text-white'}`}
    style={{ fontSize: size }}>{children}</div>
)

export function Surface({ v, state, flash, msg, reduced, onHold, onExtend, onTempo, prevName, resumeText, showTapHint }) {
  const ex = v.ex
  const under = v.phase === 'paused' ? v.under : v.phase
  const dim = v.phase === 'paused'
  const seg = state.segs[state.idx]

  let body = null
  if (under === 'lead') {
    body = (
      <>
        <Label>Gleich geht’s los</Label>
        <Big size={160} dim={dim}>{v.leadCount ?? v.remainingS}</Big>
        <div className="text-sm text-muted mt-3">
          Dann {ex.mode === 'hold' ? `${ex.holdS} s halten` : ex.repHoldS ? `${ex.reps} Wiederholungen` : `${ex.reps} Wiederholungen im Takt`}
        </div>
      </>
    )
  } else if (under === 'work' && ex.mode === 'hold') {
    body = (
      <>
        <Label>Halten</Label>
        <Big dim={dim}>{fmt(v.remainingS)}</Big>
        <div className="text-sm text-muted mt-2 mb-4">von {v.totalS} s</div>
        <Bar value={v.progress} />
      </>
    )
  } else if (under === 'work' && ex.repHoldS) {
    body = (
      <>
        <Label>{v.repPhase === 'release' ? 'Lösen' : 'Halten'}</Label>
        <Big dim={dim}>{v.repRemainingS}</Big>
        <div className="text-base text-white font-medium mt-3 num">Wdh {v.rep} von {v.repsTotal}</div>
        <RepDots total={v.repsTotal} current={v.rep} />
      </>
    )
  } else if (under === 'work') {
    body = (
      <>
        <Label>Wiederholung</Label>
        <Big dim={dim}>{v.rep}</Big>
        <div className="text-sm text-muted mt-2 num">
          von {v.repsTotal} · {v.manual ? 'Tipp zählt +1' : `Ton alle ${ex.tempoS} s`}
        </div>
        <RepDots total={v.repsTotal} current={v.manual ? v.repsDone : v.rep} />
        <button type="button" onClick={e => { e.stopPropagation(); onTempo() }}
          className="mt-4 min-h-[44px] px-4 rounded-full border border-control text-[13px] text-white">
          {ex.tempoS ? `Takt ${ex.tempoS} s · ändern` : 'Selbst zählen · ändern'}
        </button>
      </>
    )
  } else if (under === 'rest') {
    body = (
      <>
        <Label>Pause</Label>
        <Big dim={dim}>{fmt(v.remainingS)}</Big>
        <div className="text-sm text-muted mt-3">Dann Satz {v.setIdx + 2}</div>
      </>
    )
  } else if (under === 'switch') {
    body = (
      <>
        <Label>Übungswechsel</Label>
        <Big size={96} dim={dim}>{fmt(v.remainingS)}</Big>
        <div className="text-sm text-muted mt-2">Dann startet {ex.sets > 1 || ex.sideLabels ? 'Satz 1' : 'die Übung'}</div>
        {ex.mode === 'hold' && !dim && (
          <div className="mt-5 flex flex-col items-center gap-4">
            <Stepper ex={ex} onHold={onHold} />
            <button type="button" onClick={e => { e.stopPropagation(); onExtend() }}
              className="min-h-[44px] px-5 rounded-full border border-control text-sm font-medium text-white">+15 s Zeit</button>
          </div>
        )}
        {ex.mode !== 'hold' && !dim && (
          <button type="button" onClick={e => { e.stopPropagation(); onExtend() }}
            className="mt-5 min-h-[44px] px-5 rounded-full border border-control text-sm font-medium text-white">+15 s Zeit</button>
        )}
        {prevName && <div className="text-xs text-faint mt-5">Davor: {prevName} ✓</div>}
      </>
    )
  }

  const paused = v.phase === 'paused'
  return (
    <div className="relative flex-1 min-h-0 bg-raised rounded-[20px] flex flex-col items-center justify-center text-center px-4 py-3 overflow-hidden">
      {paused ? (
        <>
          <div className="text-sm text-muted mb-1">Pausiert</div>
          {v.resumeStartS != null && under !== 'intro' && (
            // Die gedimmte Zahl ist die Zeit, mit der „Weiter“ wirklich startet (Satzanfang), nicht die Restzeit
            <Big size={128} dim>{fmt(v.resumeStartS)}</Big>
          )}
          <div className="text-base font-medium text-white mt-3">{resumeText}</div>
          <p className="text-[13px] text-muted mt-2 max-w-[260px] leading-snug">
            {v.pausedReason === 'background'
              ? 'Du warst kurz in einer anderen App. Mit „Weiter“ gibt es 3 Sekunden Vorlauf.'
              : v.pausedReason === 'jump'
                ? 'Die Zeit lief nicht durch (Uhr oder App unterbrochen). Mit „Weiter“ gibt es 3 Sekunden Vorlauf.'
              : v.pausedReason === 'restart'
                ? 'Die App wurde neu gestartet. Mit „Weiter“ gibt es 3 Sekunden Vorlauf.'
                : 'Pausiert. Mit „Weiter“ gibt es 3 Sekunden Vorlauf.'}
          </p>
          <div className="text-xs text-faint mt-4">Gespeichert · Stand bleibt bis morgen früh</div>
        </>
      ) : body}
      {!paused && showTapHint && seg.kind !== 'switch' && !(v.manual) && (
        <div className="absolute bottom-3 text-xs text-faint">Tipp irgendwo hier: Pause</div>
      )}
      {flash && !reduced && <div className="absolute inset-0 bg-white/90 pointer-events-none" aria-hidden="true" />}
      {msg && (
        <div className={`absolute top-3 text-sm font-semibold ${flash && !reduced ? 'text-black' : 'text-white'}`} role="status">Satz geschafft</div>
      )}
    </div>
  )
}

function RepDots({ total, current }) {
  return (
    <div className="flex gap-1.5 mt-4" role="img" aria-label={`${current} von ${total}`}>
      {Array.from({ length: total }, (_, i) => (
        <span key={i} className={`w-2.5 h-2.5 rounded-full ${i < current ? 'bg-white' : 'bg-control'}`} />
      ))}
    </div>
  )
}

// ─── Intro (erstes Mal je Übung) ───────────────────────────────────────────

export function IntroSurface({ info }) {
  return (
    <div className="flex-1 min-h-0 overflow-y-auto space-y-3">
      <div className="bg-raised rounded-[20px] px-4 py-3">
        <div className="text-sm font-semibold text-white mb-1">So geht’s</div>
        <p className="text-[14px] text-muted leading-snug">{info.how}</p>
      </div>
      <div className="bg-raised rounded-[20px] px-4 py-3">
        <div className="text-sm font-semibold text-white mb-1">Typischer Fehler</div>
        <p className="text-[14px] text-muted leading-snug">{info.mistake}</p>
      </div>
      <p className="text-xs text-faint px-1">
        Anleitung mit Bildern: {info.linkLabel} (öffnet im Browser, braucht Netz). Dieser Text erscheint nur beim ersten Mal.
      </p>
    </div>
  )
}

// ─── Hauptansicht ──────────────────────────────────────────────────────────

export function RunView({
  rehab, plan, state, v, nextText, remainingMin, flash, msg, reduced, soundOff, onEnableSound, showTapHint, resumeText, prevName,
  onClose, onGuide, onSurfaceTap, onBack, onToggle, onSkip, onStart, onHold, onExtend, onTempo, info,
  wakeHint, onDismissWakeHint,
}) {
  const paused = v.phase === 'paused'
  const intro = v.phase === 'intro'
  const total = plan.length
  // Pausiert: Kopfzeile, Satzpunkte und Fläche zeigen den Satz, an dem „Weiter“ fortsetzt (E13-9)
  const hExIdx = paused ? v.resumeExIdx : v.exIdx
  const hSet = paused ? v.resumeSetIdx : v.setIdx
  const ex = paused ? plan[hExIdx] : v.ex
  const hDone = paused ? v.resumeDoneSets : v.doneSets
  const sub = ex.sideLabels
    ? `${ex.sideLabels[hSet]} · Satz ${hSet + 1} von ${ex.sets}`
    : ex.sets > 1 ? `Satz ${Math.min(hSet + 1, ex.sets)} von ${ex.sets} · ${sideLabel(rehab)}` : sideLabel(rehab)
  return (
    <div className="h-full flex flex-col px-4 pt-3 pb-4 gap-3 safe-bottom">
      <div className="flex items-center justify-between -mx-2 shrink-0">
        <button type="button" aria-label="Block beenden" onClick={onClose} className="w-12 h-12 min-h-[48px] min-w-[48px] shrink-0 flex items-center justify-center text-white"><IconX size={22} /></button>
        <div className="text-sm text-muted num">Übung {hExIdx + 1} von {total}</div>
        <button type="button" onClick={onGuide} className="min-w-[88px] h-12 min-h-[48px] shrink-0 px-2 text-sm font-medium text-white text-right">Anleitung</button>
      </div>
      <Segments plan={plan} state={state} />
      <div>
        <h1 className="text-white">{ex.name}</h1>
        <div className="text-sm text-muted mt-0.5 num">{sub}</div>
      </div>
      <SetDots total={ex.sets} current={hSet} done={hDone} />
      {!intro && <p className="text-[14px] leading-5 text-muted line-clamp-3">{info.hint}</p>}
      {wakeHint && (
        <div className="flex items-center gap-3 bg-raised rounded-2xl px-4 py-2 shrink-0" role="status">
          <p className="flex-1 text-[13px] text-muted leading-snug">Dein Gerät hält den Bildschirm nicht von selbst an. Stelle die Anzeigedauer in den Handy-Einstellungen länger. Dieser Hinweis kommt nur einmal.</p>
          <button type="button" onClick={onDismissWakeHint} className="min-h-[48px] px-2 text-sm font-medium text-white">OK</button>
        </div>
      )}
      {soundOff && (
        <button type="button" onClick={onEnableSound} className="self-start min-h-[36px] px-3 rounded-full bg-raised text-[13px] text-white">
          Ton aus. Tippe, um ihn zu starten
        </button>
      )}
      {intro ? <IntroSurface info={info} /> : (
        <div className="flex-1 min-h-0 flex flex-col" onClick={onSurfaceTap} role="button" tabIndex={-1} aria-label={paused ? 'Weiter' : 'Pause'}>
          <Surface v={v} state={state} flash={flash} msg={msg} reduced={reduced} onHold={onHold} onExtend={onExtend} onTempo={onTempo}
            prevName={prevName} resumeText={resumeText} showTapHint={showTapHint} />
        </div>
      )}
      <div className="flex justify-between items-baseline text-xs text-faint num">
        <span>{nextText}</span>
        <span>{remainingMin}</span>
      </div>
      <div className="grid grid-cols-[104px_1fr_104px] gap-3 shrink-0">
        <button type="button" onClick={onBack} className={ghostBtn} aria-label="Zurück"><IconChevronLeft size={20} />Zurück</button>
        {intro ? (
          <button type="button" onClick={onStart} className={whiteBtn}>Los</button>
        ) : (
          <button type="button" onClick={onToggle} className={whiteBtn} aria-label={paused ? 'Weiter' : 'Pause'}>
            {paused ? <><IconPlay size={20} />Weiter</> : <><IconPause size={20} />Pause</>}
          </button>
        )}
        <button type="button" onClick={onSkip} className={ghostBtn} aria-label="Überspringen"><IconSkip size={20} />Überspringen</button>
      </div>
    </div>
  )
}

// ─── Bereit (Shortcut) ─────────────────────────────────────────────────────

export function ReadyView({ plan, durationText, seriesCount, phase, chips, wakeMissing, wakeSupported = true, onGo, onSoundTest, onClose }) {
  return (
    <div className="h-full flex flex-col px-4 pt-3 pb-4 gap-4 overflow-y-auto safe-bottom">
      <div className="flex items-center -mx-2">
        <button type="button" aria-label="Schließen" onClick={onClose} className="w-12 h-12 flex items-center justify-center text-white"><IconX size={22} /></button>
      </div>
      <div>
        <h1 className="text-white">Kurzblock</h1>
        <div className="text-sm text-muted mt-0.5">
          Phase {phase} · {plan.length} Übungen · {durationText}{seriesCount > 0 ? ` · Serie ${seriesCount} ${seriesCount === 1 ? 'Tag' : 'Tage'}` : ''}
        </div>
      </div>
      <div className="bg-surface rounded-2xl px-4 py-1">
        {plan.map(e => (
          <div key={e.key} className="flex justify-between items-center min-h-[48px] border-t border-rule first:border-t-0 gap-3">
            <span className="text-sm font-medium text-white">{e.name}</span>
            <span className="text-sm text-muted num whitespace-nowrap">{doseLabel(e)}</span>
          </div>
        ))}
      </div>
      {chips}
      <p className="text-[14px] text-muted leading-snug">
        Handy gut sichtbar hinstellen. {wakeSupported ? 'Der Bildschirm bleibt an, ' : ''}Ton und Vibration sagen dir, wann es weitergeht. Die Sätze laufen von selbst.
      </p>
      {wakeMissing && (
        <p className="text-[13px] text-muted leading-snug bg-surface rounded-2xl px-4 py-3">
          Dein Gerät hält den Bildschirm nicht von selbst an. Stelle die Anzeigedauer in den Handy-Einstellungen länger.
        </p>
      )}
      <div className="mt-auto">
        <button type="button" onClick={onGo} className={`${whiteBtn} w-full`}>Los</button>
        <button type="button" onClick={onSoundTest} className="w-full min-h-[48px] mt-1 text-sm font-medium text-muted">Ton testen</button>
      </div>
    </div>
  )
}

// ─── Schmerz und Ergebnis ──────────────────────────────────────────────────

export function PainView({ title, summary, error, onPick, onWarn, current = null, heading = 'Wie stark war der Schmerz?', label = 'Kurzblock' }) {
  return (
    <div className="h-full flex flex-col px-4 pt-4 pb-4 gap-3 overflow-y-auto safe-bottom">
      <div className="text-center text-sm text-muted font-medium pt-1">{label}</div>
      <div>
        <h1 className="text-white">{title}</h1>
        <div className="text-sm text-muted mt-0.5 num">{summary}</div>
      </div>
      <div className="mt-3">
        <div className="text-lg font-semibold text-white">{heading}</div>
        <p className="text-[14px] text-muted mt-1 leading-snug">0 = kein Schmerz, 10 = stärkster Schmerz. Der höchste Wert beim Üben.</p>
      </div>
      <div className="grid grid-cols-6 gap-2 mt-2 shrink-0" role="group" aria-label="Schmerz von 0 bis 10">
        {Array.from({ length: 11 }, (_, i) => (
          <button key={i} type="button" onClick={() => onPick(i)} aria-pressed={current === i}
            className={`h-14 min-h-[56px] rounded-2xl border text-xl font-medium num active:scale-95 transition-transform
              ${current === i ? 'bg-white text-black border-white' : 'border-control text-white'}`}>{i}</button>
        ))}
      </div>
      {error && <p className="text-[13px] text-negative" role="alert">{error}</p>}
      <p className="text-xs text-faint mt-1">Ein Tipp speichert den Wert und schließt den Block ab.</p>
      <button type="button" onClick={onWarn} className="mt-auto min-h-[48px] text-sm font-medium text-muted underline underline-offset-4">Warnzeichen kennen</button>
    </div>
  )
}

export function ResultView({
  log, minutes, exercisesText, painLimit, dots, count, showZero, suggestion, undoLeft, onChangePain, onDone, onWarn,
  onApplySuggestion, onDeclineSuggestion, partial,
}) {
  const pain = log.painDuring
  const high = Number.isFinite(pain) && pain > painLimit
  return (
    <div className="h-full flex flex-col px-4 pt-4 pb-4 gap-3 overflow-y-auto safe-bottom">
      <div className="flex items-center gap-3 pt-2">
        {partial
          ? <span className="w-9 h-9 rounded-full border-2 border-primary flex-shrink-0" />
          : <span className="w-9 h-9 rounded-full bg-primary text-black flex items-center justify-center flex-shrink-0"><IconCheck size={20} strokeWidth={3} /></span>}
        <div>
          <h1 className="text-white">{partial ? 'Teilweise gespeichert' : 'Heute erledigt'}</h1>
          <div className="text-sm text-muted num">{hhmm(log.finishedAt)} · {exercisesText} · {minutes} Min</div>
        </div>
      </div>

      <div className="bg-surface rounded-2xl px-4 py-3 flex items-center justify-between">
        <div>
          <div className="text-xs text-faint">Schmerz beim Üben</div>
          {Number.isFinite(pain) ? (
            <div className="mt-0.5"><span className="text-[40px] leading-none font-semibold text-primary num">{pain}</span>
              <span className="text-sm text-muted ml-2">von 10 · {high ? 'über' : 'unter'} der Grenze von {painLimit}</span></div>
          ) : <div className="text-sm text-muted mt-1">Nicht angegeben</div>}
        </div>
        {undoLeft > 0 && (
          <button type="button" onClick={onChangePain} className="min-h-[44px] px-4 rounded-full bg-raised text-sm font-semibold text-white">Ändern · {undoLeft} s</button>
        )}
      </div>

      {high && (
        <div className="bg-raised rounded-2xl px-4 py-3">
          <div className="text-sm font-semibold text-white flex items-center gap-2"><IconAlert size={16} /> Gut, dass du es notiert hast.</div>
          <p className="text-[13px] text-muted mt-1 leading-snug">
            Heute nicht weiter steigern und morgen ruhig angehen. Wenn die Schulter nach dem Training schlechter ist,
            melde das bei der Morgenabfrage. Mehr dazu unter „Warnzeichen kennen“.
          </p>
        </div>
      )}

      {suggestion && (
        <div className="bg-surface rounded-2xl px-4 py-3" data-testid="reha-suggestion">
          <div className="text-sm font-semibold text-white">Rotation auf {suggestion.to} s steigern?</div>
          <p className="text-[13px] text-muted mt-1 leading-snug">
            {suggestion.days} Tage in Folge mit komplettem Kern und Schmerz höchstens 3. Jetzt {suggestion.from} s, vorgeschlagen {suggestion.to} s
            (höchstens 30 s).
          </p>
          <div className="flex gap-2 mt-3">
            <button type="button" onClick={onApplySuggestion} className="flex-1 h-11 rounded-full bg-raised text-white text-sm font-semibold">Übernehmen</button>
            <button type="button" onClick={onDeclineSuggestion} className="h-11 px-4 rounded-full text-muted text-sm font-medium">Nicht jetzt</button>
          </div>
        </div>
      )}

      <div className="bg-surface rounded-2xl px-4 py-3 flex items-end justify-between gap-3">
        <WeekDots dots={dots} />
        <SeriesBlock count={count} showZero={showZero} />
      </div>

      <div className="mt-auto">
        <button type="button" onClick={onDone} className={`${whiteBtn} w-full`}>Fertig</button>
        <div className="flex justify-between">
          <button type="button" onClick={onChangePain} className="min-h-[48px] text-sm font-medium text-muted">Schmerzwert ändern</button>
          <button type="button" onClick={onWarn} className="min-h-[48px] text-sm font-medium text-muted">Warnzeichen kennen</button>
        </div>
      </div>
    </div>
  )
}

function hhmm(ts) {
  const d = new Date(ts)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}
