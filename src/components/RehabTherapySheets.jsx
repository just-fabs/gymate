import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Sheet, Point, Segment } from './RehabSheetBase'
import { IconSwap, IconLock, IconClock, IconAlert, IconChevronLeft, IconChevronRight, IconCheck } from './Icons'
import { activeStates, frozenIdsFor } from '../logic/rehab'
import { buildPlan, durationLabel, normalizePrefs } from '../logic/rehabBlock'
import {
  therapyRows, listFooter, listLead, activateDefaults, activateButton, sideOptions, phaseButtons, phaseName,
  labelOf, shortOf, bodyAcc, previewPlanChange, lockedLine, endView, pauseLine, OPEN_SESSION_LINE, SAVE_ERROR,
} from '../logic/rehabTherapyUi'

/** Marke je Zustand — nie nur Farbe: Haken / Strich / leerer Ring (RT-5). */
function Mark({ kind, locked }) {
  if (kind === 'active') {
    return <span aria-hidden="true" className="w-6 h-6 rounded-full sel flex items-center justify-center flex-shrink-0"><IconCheck size={14} strokeWidth={3} /></span>
  }
  if (kind === 'paused' && !locked) {
    return <span aria-hidden="true" className="w-6 h-6 rounded-full border-2 border-muted flex items-center justify-center flex-shrink-0"><span className="w-2.5 h-0.5 bg-muted rounded" /></span>
  }
  return <span aria-hidden="true" className={`w-6 h-6 rounded-full border-2 flex-shrink-0 ${locked ? 'border-control' : 'border-muted'}`} />
}

/** Liste „Therapie“ (RT-3 bis RT-6, 03/05/13). */
export function TherapyList({ map, hasOpenSession, onPick, onOpenPhase, onClose }) {
  const rows = therapyRows(map, { hasOpenSession })
  const footer = listFooter(map, { hasOpenSession })
  return (
    <Sheet label="Therapie" onClose={onClose}>
      <h2 className="text-xl font-semibold text-white">Therapie</h2>
      <p className="text-sm text-muted mt-1 mb-4">{listLead(map)}</p>
      {hasOpenSession && (
        <div className="flex gap-3 items-start bg-surface rounded-2xl px-4 py-3 mb-3 border border-edge" data-testid="reha-open-note">
          <span className="text-muted mt-0.5"><IconLock size={16} /></span>
          <p className="text-[13px] text-muted leading-snug">{OPEN_SESSION_LINE}</p>
        </div>
      )}
      <ul role="list" className="bg-surface rounded-2xl overflow-hidden border border-edge">
        {rows.map((r, i) => {
          const blocked = r.locked != null
          return (
            <li key={r.id} className={i > 0 ? 'border-t border-rule' : ''}>
              <button
                type="button" aria-disabled={blocked} aria-label={r.aria} data-testid={`reha-row-${r.id}`}
                onClick={() => { if (blocked) return; r.kind === 'active' ? onOpenPhase(r.id) : onPick(r.id) }}
                className={`w-full min-h-[60px] px-4 py-2 flex items-center gap-3 text-left ${blocked ? 'cursor-not-allowed' : 'active:bg-raised'}`}
              >
                <Mark kind={r.kind} locked={blocked} />
                <span className="min-w-0 flex-1">
                  <span className={`block text-base font-medium leading-tight ${blocked ? 'text-faint' : 'text-white'}`}>{r.label}</span>
                  {r.status && <span className="block text-xs text-faint mt-0.5">{r.status}</span>}
                </span>
                {!blocked && <span className="text-faint flex-shrink-0" aria-hidden="true"><IconChevronRight size={18} /></span>}
              </button>
            </li>
          )
        })}
      </ul>
      {footer && <p className="text-xs text-faint leading-snug mt-3">{footer}</p>}
      <button type="button" className="w-full min-h-[48px] mt-2 text-sm font-medium text-muted" onClick={onClose}>Schließen</button>
    </Sheet>
  )
}

/** Aktivieren (RT-9 bis RT-13, 04/14). */
export function ActivateView({ id, map, exercises, onBack, onClose, onStart, error }) {
  const actives = activeStates(map)
  const other = actives[0] ?? null
  const def = useMemo(() => activateDefaults(id, map), [id, map])
  const [side, setSide] = useState(def.side)
  const [phase, setPhase] = useState(def.phase)
  const [mode, setMode] = useState('add')
  const [busy, setBusy] = useState(false)
  const sideOpt = sideOptions(id)
  const btn = activateButton({ id, side, mode, otherId: other?.protocol })
  const preview = useMemo(() => previewPlanChange(id, phase, exercises), [id, phase, exercises])
  const minutes = useMemo(() => {
    try { return durationLabel(buildPlan({ active: true, protocol: id, phase, side: side ?? 'right', phaseStartedAt: Date.now(), startedAt: Date.now() }, normalizePrefs(null), null)) } catch { return null }
  }, [id, phase, side])
  const hasTm = frozenIdsFor(id).size > 0 && !map?.[id]
  const safeRef = useRef(null)
  useEffect(() => { safeRef.current?.focus() }, [])

  async function start() {
    if (busy || btn.disabled) return
    setBusy(true)
    try { await onStart({ id, side, phase, replace: mode === 'replace' && other ? other.protocol : null }) } finally { setBusy(false) }
  }

  const list = (names) => names.length ? names.join(', ') : 'nichts'
  return (
    <Sheet label={`${labelOf(id)} starten`} onClose={onClose}>
      <div className="flex items-center -mt-1 mb-1">
        <button type="button" onClick={onBack} aria-label="Zurück zur Liste" className="min-w-[44px] min-h-[44px] -ml-3 flex items-center justify-center text-white"><IconChevronLeft size={22} /></button>
        <span className="text-[13px] text-muted">Therapie</span>
      </div>
      <h2 className="text-xl font-semibold text-white">{labelOf(id)}</h2>
      <p className="text-sm text-muted mt-1 mb-4">Plan und täglicher Block werden für {bodyAcc(id)} angepasst.</p>

      {other && (
        <div className="mb-4">
          <div id="reha-mode-label" className="text-sm text-muted mb-1.5">{shortOf(other.protocol)} läuft schon</div>
          <Segment labelId="reha-mode-label" value={mode} onChange={setMode}
            options={[['add', 'Zusätzlich'], ['replace', `Statt ${shortOf(other.protocol)}`]]} />
        </div>
      )}

      {sideOpt.options.length > 0 && (
        <div className="mb-4">
          <div className="flex items-baseline justify-between mb-1.5">
            <span id="reha-side-label" className="text-sm text-muted">Betroffene Seite</span>
            {sideOpt.required && <span className="text-xs text-faint">Pflicht</span>}
          </div>
          <Segment labelId="reha-side-label" value={side} onChange={setSide} options={sideOpt.options} />
        </div>
      )}

      <div className="mb-4">
        <span id="reha-phase-label" className="block text-sm text-muted mb-1.5">Start mit Phase</span>
        <Segment labelId="reha-phase-label" value={phase} onChange={setPhase}
          options={phaseButtons(id).map(n => [n, String(n), `Phase ${n}, ${phaseName(id, n)}`])} />
        <div className="text-[13px] text-white mt-2" data-testid="reha-phase-name">Phase {phase} · {phaseName(id, phase)}</div>
        {def.savedLine && <div className="text-xs text-faint mt-0.5">{def.savedLine}</div>}
      </div>

      <div className="space-y-4">
        <Point icon={<IconSwap size={18} />} title="Im Plan ab der nächsten Einheit">
          Gesperrt: {list(preview.blocked)}. Angepasst: {list(preview.adjusted)}.
        </Point>
        <Point icon={<IconClock size={18} />} title={mode === 'add' && other ? 'Täglich zusammen ca. 15 Min' : `Täglich ${minutes ?? 'ca. 10 Min'}`}>
          {mode === 'add' && other
            ? 'Was nicht hineinpasst, wird zur Wahl angeboten.'
            : 'Du wechselst die Phase selbst, wenn die Kriterien passen.'}
        </Point>
        {hasTm && (
          <Point icon={<IconLock size={18} />} title="Deine Training Max (TM) bleiben erhalten">
            Der TM gesperrter und leichterer Übungen wird eingefroren und kommt nach der Therapie zurück.
          </Point>
        )}
      </div>

      {error && <p role="alert" className="text-sm text-negative mt-4">{error}</p>}
      <button
        ref={safeRef} type="button" className="btn-primary !min-h-[48px] mt-5" aria-disabled={btn.disabled}
        onClick={start} disabled={busy || btn.disabled}
      >
        {btn.label}
      </button>
      <button type="button" className="w-full min-h-[44px] mt-1 text-sm font-medium text-muted" onClick={onClose}>Abbrechen</button>
    </Sheet>
  )
}

/** Ausschalten: alle aktiven Therapien pausieren (E-7, 4.5). */
export function DisableTherapiesSheet({ actives, onClose, onConfirm, error }) {
  const [busy, setBusy] = useState(false)
  const safeRef = useRef(null)
  useEffect(() => { safeRef.current?.focus() }, [])
  const maxPhase = Math.max(...actives.map(s => s.phase ?? 1))
  async function confirm() {
    if (busy) return
    setBusy(true)
    try { await onConfirm() } finally { setBusy(false) }
  }
  return (
    <Sheet label="Reha-Modus ausschalten" onClose={onClose} role="alertdialog">
      <h2 className="text-xl font-semibold text-white">Reha-Modus ausschalten?</h2>
      <p className="text-sm text-muted mt-1 mb-4">Dein normaler Ganzkörperplan kommt zurück.</p>
      <div className="space-y-4">
        <Point icon={<IconSwap size={18} />} title="Plan ab der nächsten Einheit wieder normal">
          Gesperrte und angepasste Übungen starten wieder mit deinen gespeicherten TM von vor der Reha.
        </Point>
        <Point icon={<IconAlert size={18} />} title={pauseLine(actives)}>
          Ihre Phasen bleiben gespeichert. Einschalten führt dich zurück.
        </Point>
      </div>
      {error && <p role="alert" className="text-sm text-negative mt-4">{error}</p>}
      <button ref={safeRef} className="btn-primary !min-h-[48px] mt-5" onClick={onClose}>Reha-Modus anlassen</button>
      <button className="w-full min-h-[44px] mt-1 text-sm font-medium text-negative" onClick={confirm} disabled={busy}>Ausschalten</button>
    </Sheet>
  )
}

/** Eine Therapie beenden / abschließen (RT-15, RT-16, 11). Escape/Scrim = Weiter behandeln. */
export function EndTherapySheet({ state, others, comingBack, onClose, onConfirm, error, now = Date.now() }) {
  const v = endView({ state, others, comingBack, now })
  const [busy, setBusy] = useState(false)
  const safeRef = useRef(null)
  useEffect(() => { safeRef.current?.focus() }, [])
  async function confirm() {
    if (busy) return
    setBusy(true)
    try { await onConfirm() } finally { setBusy(false) }
  }
  return (
    <Sheet label={v.title} onClose={onClose} role="alertdialog">
      <h2 className="text-xl font-semibold text-white">{v.title}</h2>
      <p className="text-sm text-muted mt-1 mb-4">{v.lead}</p>
      <div className="space-y-4">
        <Point icon={<IconSwap size={18} />} title={v.backTitle}>{v.backText}</Point>
        {v.open && <Point icon={<IconAlert size={18} />} title={v.open.title}>{v.open.text}</Point>}
      </div>
      {error && <p role="alert" className="text-sm text-negative mt-4">{error}</p>}
      <button ref={safeRef} className="btn-primary !min-h-[48px] mt-5" onClick={onClose}>Weiter behandeln</button>
      <button className="w-full min-h-[44px] mt-1 text-sm font-medium text-negative" onClick={confirm} disabled={busy}>{v.confirm}</button>
    </Sheet>
  )
}

export { SAVE_ERROR }
