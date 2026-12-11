import React, { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/database'
import { IconCheck, IconChevronLeft, IconChevronRight } from './Icons'
import { EndRehabSheet } from './RehabSwitch'
import { EndTherapySheet } from './RehabTherapySheets'
import { WarnSheet } from './RehabSheets'
import {
  setCriterion, setRehabSide, phaseCriteria, clearLoadReduction, readTherapies, activeStates, endTherapy, hasOpenWorkout, maxPhaseOf,
} from '../logic/rehab'
import { snapshotRehab, queueToast } from '../logic/rehabUndo'
import { labelOf, sideOptions, protoOf, phaseBulletsOf, comingBackNames, warnItems, OPEN_SESSION_LINE, SAVE_ERROR } from '../logic/rehabTherapyUi'
import { reductionRows } from '../logic/rehabCheckUi'
import {
  PHASE_INFO, phaseNameOf, phaseHeader, phaseActions, criteriaHeading, undoToast, switchPhase, undoSwitch, endRehab, UNDO_MS,
} from '../logic/rehabPhaseUi'

/** Haken-Kreis 44 px: offen = leerer Ring, erledigt = orange gefüllt mit schwarzem Haken (UX Komponenten). */
export function CheckCircle({ checked }) {
  return checked ? (
    <span className="w-11 h-11 rounded-full bg-primary text-black flex items-center justify-center flex-shrink-0" aria-hidden="true">
      <IconCheck size={22} strokeWidth={3} />
    </span>
  ) : (
    <span className="w-11 h-11 rounded-full border-[3px] border-ring flex-shrink-0" aria-hidden="true" />
  )
}

function PhaseBar({ phase, rehab }) {
  const nums = Array.from({ length: maxPhaseOf(rehab) }, (_, i) => i + 1)
  return (
    <div className="mt-5">
      <div className="flex gap-2" aria-hidden="true">
        {nums.map(n => (
          <span key={n} className={`h-[7px] flex-1 rounded-full ${n === phase ? 'bg-white' : n < phase ? 'bg-muted' : 'bg-control'}`} />
        ))}
      </div>
      <div className="flex gap-2 mt-2">
        {nums.map(n => (
          <span key={n} className={`flex-1 text-[11px] leading-tight ${n === phase ? 'text-white font-semibold' : n < phase ? 'text-muted' : 'text-faint'}`}>
            {n} · {phaseNameOf(rehab, n)}
          </span>
        ))}
      </div>
    </div>
  )
}

/**
 * Phasen-Screen (UX 15/16) als reine Ansicht — Zustand und Aktionen kommen von außen,
 * damit alle Zustände ohne DB renderbar/testbar sind.
 */
export function PhaseView({
  rehab, now = Date.now(), toast = null, sideOpen = false, endOpen = false, reductions = [], onClearReduction,
  bullets = null, locked = false, warnOpen = false, onWarn, onCloseWarn, others = [], comingBack = [], endError = null,
  onBack, onToggleCriterion, onForward, onBackPhase, onUndo, onToggleSide, onSetSide, onEnd, onCloseEnd, onConfirmEnd,
}) {
  const head = phaseHeader(rehab, now)
  const phase = head.phase
  const list = phaseCriteria(rehab)
  const { forward, back } = phaseActions(rehab)
  const nextPhase = phase + 1
  const label = labelOf(rehab.protocol)
  const sideOpt = sideOptions(rehab.protocol)
  const solo = others.length === 0
  const bizepsEnd = solo && !protoOf(rehab.protocol)?.phase4Weeks && phase >= maxPhaseOf(rehab) && (rehab.protocol ?? 'biceps_lhb') === 'biceps_lhb'
  const lockedBtn = 'bg-active text-muted border border-control cursor-not-allowed'

  return (
    <div className="screen">
      <div className="screen-content">
        <button type="button" onClick={onBack} className="min-h-[48px] -ml-2 pl-1 pr-3 flex items-center gap-1 text-base text-white">
          <IconChevronLeft size={20} /> <span className="sr-only">Zurück · </span>{label}
        </button>

        <h1 className="text-white mt-1">{head.title}</h1>
        {head.since && <p className="text-muted text-sm mt-1 num">{head.since}</p>}
        <PhaseBar phase={phase} rehab={rehab} />

        <ul className="mt-5 space-y-2.5 text-sm text-muted leading-snug">
          {(bullets ?? PHASE_INFO[phase]?.bullets ?? []).map(b => (
            <li key={b} className="flex gap-3"><span className="w-1.5 h-1.5 rounded-full bg-control mt-[7px] flex-shrink-0" aria-hidden="true" />{b}</li>
          ))}
        </ul>

        {list.length > 0 && (
          <div className="bg-surface rounded-2xl mt-5 overflow-hidden" role="group" aria-label={criteriaHeading(rehab)}>
            <h2 className="text-base font-semibold text-white px-4 pt-4 pb-1">{criteriaHeading(rehab)}</h2>
            {list.map((c, i) => (
              <button
                key={c.id} type="button" role="checkbox" aria-checked={c.checked}
                onClick={() => onToggleCriterion?.(c.id, !c.checked)}
                className={`w-full min-h-[64px] px-4 py-2 flex items-center justify-between gap-3 text-left active:bg-raised
                  ${i > 0 ? 'border-t border-rule' : ''}`}
              >
                <span className="text-[15px] text-white leading-snug">{c.text}</span>
                <CheckCircle checked={c.checked} />
              </button>
            ))}
          </div>
        )}

        {reductions.length > 0 && (
          <div className="bg-surface rounded-2xl mt-4 overflow-hidden" role="group" aria-label="Aktive Rückstufungen" data-testid="reha-reductions">
            <h2 className="text-base font-semibold text-white px-4 pt-4 pb-1">Leichter bis auf Weiteres</h2>
            {reductions.map(r => (
              <div key={r.id} className="min-h-[56px] px-4 py-2 flex items-center justify-between gap-3 border-t border-rule first:border-t-0">
                <span className="text-[15px] text-white leading-snug">{r.name} · Last −{r.pct} %</span>
                <button type="button" onClick={() => onClearReduction?.(r.id)} className="min-h-[48px] px-5 rounded-full border border-control text-white text-sm font-semibold flex-shrink-0 active:scale-[.98] transition-transform" data-testid="reha-reduction-clear">Aufheben</button>
              </div>
            ))}
          </div>
        )}

        {forward.kind === 'advance' ? (
          <button
            type="button" aria-disabled={forward.locked || locked}
            onClick={() => { if (!forward.locked && !locked) onForward?.(forward.to) }}
            className={`mt-4 w-full min-h-[56px] rounded-full text-base font-semibold px-4 text-center
              ${forward.locked || locked ? lockedBtn : 'bg-white text-black active:scale-[.98] transition-transform'}`}
          >
            {forward.label}
          </button>
        ) : (
          <button type="button" aria-disabled={forward.locked || locked} onClick={() => { if (!forward.locked && !locked) onEnd?.() }}
            className={`mt-4 w-full min-h-[56px] rounded-full text-base font-semibold px-4 ${forward.locked || locked ? lockedBtn : 'bg-white text-black active:scale-[.98] transition-transform'}`}>
            {forward.label}
          </button>
        )}
        {locked && <p className="text-xs text-faint text-center mt-3" data-testid="reha-open-line">{OPEN_SESSION_LINE}</p>}
        {forward.kind === 'advance' && (
          <p className="text-xs text-faint text-center mt-3">Die App wechselt nie von selbst. Du entscheidest.</p>
        )}

        {back && (
          <button type="button" aria-disabled={locked} onClick={() => { if (!locked) onBackPhase?.(back.to) }} className={`w-full min-h-[48px] mt-1 text-sm font-medium ${locked ? 'text-faint' : 'text-muted'}`}>
            {back.label}
          </button>
        )}

        {/* Betroffene Seite: eigene Zeile, ganze Fläche antippbar (UX Soll 3); nur Therapien mit Seite */}
        {sideOpt.options.length > 0 && (
        <div className="bg-surface rounded-2xl mt-4 overflow-hidden" data-testid="reha-side-card">
          <button
            type="button" aria-expanded={sideOpen} aria-disabled={locked} onClick={() => { if (!locked) onToggleSide?.() }} data-testid="reha-side-row"
            className="w-full min-h-[56px] px-4 flex items-center justify-between gap-3 text-left active:bg-raised"
          >
            <span className="text-base text-white">Betroffene Seite</span>
            <span className="flex items-center gap-1 text-muted flex-shrink-0">
              <span className="text-base">{{ left: 'links', right: 'rechts', both: 'beide' }[rehab.side] ?? 'rechts'}</span>
              <IconChevronRight size={18} />
            </span>
          </button>
          {sideOpen && !locked && (
            <div role="group" aria-label="Betroffene Seite" className="px-4 pb-3 flex gap-2">
              {sideOpt.options.map(([val, lab]) => (
                <button
                  key={val} type="button" aria-pressed={(rehab.side ?? 'right') === val}
                  onClick={() => onSetSide?.(val)}
                  className={`flex-1 min-h-[48px] rounded-full text-sm font-semibold ${(rehab.side ?? 'right') === val ? 'bg-white text-black' : 'border border-control text-muted'}`}
                >
                  {lab}
                </button>
              ))}
            </div>
          )}
        </div>
        )}

        <div className="mt-4 flex flex-col items-center">
          <button type="button" onClick={onWarn} className="min-h-[44px] px-4 text-sm font-medium text-white underline underline-offset-2">Warnzeichen kennen</button>
          {forward.kind === 'advance' && (
            <button type="button" aria-disabled={locked} onClick={() => { if (!locked) onEnd?.() }} data-testid="reha-end-link"
              className={`min-h-[44px] px-4 text-sm font-medium ${locked ? 'text-faint' : 'text-negative'}`}>
              {label} beenden
            </button>
          )}
          {forward.kind !== 'advance' && forward.locked && (
            <button type="button" aria-disabled={locked} onClick={() => { if (!locked) onEnd?.() }} data-testid="reha-end-link"
              className={`min-h-[44px] px-4 text-sm font-medium ${locked ? 'text-faint' : 'text-negative'}`}>
              {label} beenden
            </button>
          )}
        </div>
      </div>

      {toast && (
        <div role="status" className="fixed left-0 right-0 bottom-[84px] z-50 px-4 max-w-lg mx-auto">
          <div className="bg-raised rounded-full min-h-[48px] pl-5 pr-2 flex items-center justify-between gap-3">
            <span className="text-sm text-white">{toast.text}</span>
            <button type="button" onClick={onUndo} className="min-h-[48px] px-4 text-sm font-semibold text-white underline underline-offset-2">Rückgängig</button>
          </div>
        </div>
      )}

      {endOpen && (bizepsEnd
        ? <EndRehabSheet rehab={rehab} title="Bizepssehne beenden?" onClose={onCloseEnd} onConfirm={onConfirmEnd} />
        : <EndTherapySheet state={rehab} others={others} comingBack={comingBack} error={endError} onClose={onCloseEnd} onConfirm={() => onConfirmEnd('therapy')} now={now} />)}
      {warnOpen && <WarnSheet items={warnItems([rehab])} onClose={onCloseWarn} />}
    </div>
  )
}

/** Container: liest den Reha-Stand der Therapie live, führt Aktionen aus, hält Toast-Uhr und Dialog-Zustand. */
export default function RehabPhase({ onBack, protocol = null }) {
  const map = useLiveQuery(async () => await readTherapies(), [])
  const exercises = useLiveQuery(() => db.exercises.toArray(), []) ?? []
  const names = useMemo(() => Object.fromEntries(exercises.map(e => [e.id, e.name])), [exercises])
  const hasOpen = useLiveQuery(() => hasOpenWorkout(), [], false)
  const actives = activeStates(map)
  const rehab = actives.find(r => r.protocol === protocol) ?? actives[0] ?? null
  const [now, setNow] = useState(() => Date.now())
  const [sideOpen, setSideOpen] = useState(false)
  const [endOpen, setEndOpen] = useState(false)
  const [warnOpen, setWarnOpen] = useState(false)
  const [endError, setEndError] = useState(null)

  const toast = rehab?.active ? undoToast(rehab, now) : null
  // Toast läuft nach 8 s von selbst ab (Uhr tickt nur solange er sichtbar ist)
  useEffect(() => {
    if (!rehab?.lastChange) return
    const left = UNDO_MS - (Date.now() - rehab.lastChange.at)
    if (left <= 0) return
    setNow(Date.now())
    const t = setTimeout(() => setNow(Date.now()), left + 50)
    return () => clearTimeout(t)
  }, [rehab?.lastChange?.at])

  if (map === undefined) return <div className="screen"><div className="screen-content" aria-busy="true" /></div>
  if (!rehab) {
    return (
      <div className="screen"><div className="screen-content">
        <button type="button" onClick={onBack} className="min-h-[48px] -ml-2 pl-1 pr-3 flex items-center gap-1 text-base text-white"><IconChevronLeft size={20} /> Zurück</button>
        <h1 className="text-white mt-1">Reha-Modus ist aus</h1>
        <p className="text-muted text-sm mt-2">Phasen gibt es nur bei eingeschaltetem Reha-Modus. Du findest den Schalter oben auf der Startseite.</p>
      </div></div>
    )
  }

  const id = rehab.protocol
  const others = actives.filter(r => r.protocol !== id)
  const comingBack = comingBackNames(rehab, others, exercises, now)
  const run = fn => async (...a) => { try { await fn(...a) } catch (err) { console.error('Reha-Phase:', err) } }
  return (
    <PhaseView
      rehab={rehab} now={now} toast={toast} sideOpen={sideOpen} endOpen={endOpen} warnOpen={warnOpen}
      locked={hasOpen} others={others} comingBack={comingBack} endError={endError}
      bullets={id === 'biceps_lhb' ? null : phaseBulletsOf(rehab, exercises, now)}
      reductions={reductionRows(rehab, names)} onClearReduction={run(x => clearLoadReduction(x, id))}
      onBack={onBack}
      onToggleCriterion={run((c, v) => setCriterion(c, v, null, id))}
      onForward={run(to => switchPhase(to, { protocol: id }))}
      onBackPhase={run(to => switchPhase(to, { protocol: id }))}
      onUndo={run(() => undoSwitch(id))}
      onToggleSide={() => setSideOpen(o => !o)}
      onSetSide={run(async s => { await setRehabSide(s, id); setSideOpen(false) })}
      onEnd={() => { setEndError(null); setEndOpen(true) }}
      onCloseEnd={() => setEndOpen(false)}
      onWarn={() => setWarnOpen(true)} onCloseWarn={() => setWarnOpen(false)}
      onConfirmEnd={async keep => {
        try {
          const snap = await snapshotRehab()
          if (keep === 'therapy') await endTherapy(id)
          else await endRehab({ keepMaintenance: keep })
          queueToast(`${labelOf(id)} beendet`, snap)
          setEndOpen(false)
          onBack?.()
        } catch (err) {
          console.error('Reha-Phase:', err)
          setEndError(err?.message === OPEN_SESSION_LINE ? OPEN_SESSION_LINE : SAVE_ERROR)
        }
      }}
    />
  )
}
