import React, { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/database'
import {
  startTherapy, pauseAllTherapies, endTherapy, readTherapies, activeStates, rehabSwitchState, hasOpenWorkout,
} from '../logic/rehab'
import { endRehab, endDialogInfo, erhaltSummary } from '../logic/rehabPhaseUi'
import { snapshotRehab, restoreRehab, takeToast, UNDO_MS } from '../logic/rehabUndo'
import { fieldView, offSubline, startToast, SAVE_ERROR, OPEN_SESSION_LINE } from '../logic/rehabTherapyUi'
import { Sheet, Point, UndoToast } from './RehabSheetBase'
import { TherapyList, ActivateView, DisableTherapiesSheet } from './RehabTherapySheets'
import { IconLock, IconChevronDown } from './Icons'

export { Sheet, Point }

/**
 * Schalter-Zeile ganz oben auf dem Dashboard. Bei „an“: links Feld mit Pfeil (öffnet die Liste der Therapien),
 * rechts der Schalter (öffnet „ausschalten“). Bei „aus“ öffnet Zeile oder Schalter die Liste (Therapie wählen).
 * Zeile bleibt 56 px hoch. Gesperrt = aria-disabled, Grund steht als sichtbarer Text.
 */
export default function RehabSwitch({ program, rehab, activeLog, ready, maintenance = null, embedded = false, onNavigate = null }) {
  const [sheet, setSheet] = useState(null) // null | 'list' | { activate: id } | 'off' | 'endmaint'
  const [error, setError] = useState(null)
  const [toast, setToast] = useState(null) // { text, snap }
  const timer = useRef(null)
  const map = useLiveQuery(async () => await readTherapies(), [])
  const exercises = useLiveQuery(() => db.exercises.toArray(), []) ?? []
  // K4: dieselbe Prüfung wie die Aktionen (`assertNoOpenWorkout`): jede offene Einheit, auch eine alte anderer Plätze
  const anyOpen = useLiveQuery(() => hasOpenWorkout(), [], false)
  const hasOpenSession = !!activeLog || anyOpen === true
  const { on, lock } = rehabSwitchState({ ready, program, rehab, hasActiveLog: hasOpenSession })
  const actives = activeStates(map)

  useEffect(() => {
    const queued = takeToast() // z. B. „… beendet“ vom Phasen-Screen
    if (queued) { setToast(queued); timer.current = setTimeout(() => setToast(null), UNDO_MS) }
    return () => clearTimeout(timer.current)
  }, [])
  function showToast(text, snap) {
    clearTimeout(timer.current)
    setToast({ text, snap })
    timer.current = setTimeout(() => setToast(null), UNDO_MS)
  }
  async function undo() {
    const t = toast
    clearTimeout(timer.current)
    setToast(null)
    try { await restoreRehab(t?.snap) } catch (err) { console.error('Reha rückgängig:', err) }
  }

  const sub = {
    program: 'Gibt es im Ganzkörperplan',
    session: 'Einheit läuft · nur ansehen',
  }[lock] ?? (on ? null : (erhaltSummary(maintenance) ?? offSubline(map)))
  const field = on && actives.length ? fieldView(actives) : null
  const loading = lock === 'loading'

  // Tipp aufs Feld/Zeile: Liste (bei laufender Einheit nur ansehen); Schalter bei „an“: ausschalten
  const openList = () => { if (lock === 'program' || loading) return; setError(null); setSheet('list') }
  function toggle() {
    if (lock === 'program' || loading) return
    if (hasOpenSession) { if (!on) setSheet('list'); return }
    setError(null)
    if (!on) { setSheet('list'); return }
    const solo = actives.length === 1 ? actives[0] : null
    setSheet(solo && solo.protocol === 'biceps_lhb' && (solo.phase ?? 1) >= 3 ? 'endmaint' : 'off')
  }

  const rowCls = `w-full min-h-[56px] px-4 py-1 flex items-center justify-between gap-3 ${embedded ? '' : 'mb-4 bg-surface rounded-2xl border border-edge'}`
  const switchCls = `flex-shrink-0 w-12 h-7 rounded-full p-0.5 transition-colors motion-reduce:transition-none ${on ? 'bg-positive' : lock ? 'bg-active' : 'bg-control'}`

  async function onStart({ id, side, phase, replace }) {
    setError(null)
    try {
      const snap = await snapshotRehab()
      await startTherapy({ protocol: id, side, phase, replace })
      setSheet(null)
      showToast(startToast({ id, phase, replacedId: replace }), snap)
    } catch (err) {
      setError(err?.message === OPEN_SESSION_LINE ? OPEN_SESSION_LINE : SAVE_ERROR)
    }
  }
  async function onPauseAll() {
    setError(null)
    try {
      const snap = await snapshotRehab()
      await pauseAllTherapies()
      setSheet(null)
      showToast('Reha-Modus aus · Therapien pausiert', snap)
    } catch (err) { setError(err?.message === OPEN_SESSION_LINE ? OPEN_SESSION_LINE : SAVE_ERROR) }
  }

  return (
    <>
      <div className={`${rowCls} ${lock === 'program' ? 'opacity-40' : ''}`} data-testid="reha-switch-row">
        {loading ? (
          <span className="flex-1 h-12 rounded-xl bg-raised" aria-busy="true" aria-label="Reha-Modus lädt" />
        ) : field ? (
          <button
            type="button" aria-haspopup="dialog" aria-label={field.aria} onClick={openList} data-testid="reha-field"
            className={`min-w-0 flex-1 min-h-[48px] rounded-xl bg-raised pl-3 pr-2.5 py-[5px] flex items-center justify-between gap-2 text-left active:opacity-80 ${hasOpenSession ? '' : ''}`}
          >
            <span className="min-w-0">
              <span className="block text-xs text-faint leading-tight flex items-center gap-1">
                {hasOpenSession && <IconLock size={12} />}{hasOpenSession ? 'Einheit läuft · nur ansehen' : field.kicker}
              </span>
              <span className={`block text-[15px] font-medium leading-5 ${hasOpenSession ? 'text-muted' : 'text-white'}`}>{field.value}</span>
            </span>
            <span className="text-muted flex-shrink-0" aria-hidden="true"><IconChevronDown size={18} /></span>
          </button>
        ) : (
          <button
            type="button" onClick={openList} aria-disabled={lock != null} aria-haspopup={lock ? undefined : 'dialog'}
            className={`min-w-0 flex-1 min-h-[48px] text-left ${lock ? 'cursor-not-allowed' : 'active:opacity-80'}`}
          >
            <span className="block text-base font-medium text-white leading-tight">Reha-Modus</span>
            <span className="block text-xs text-faint mt-0.5 flex items-center gap-1">
              {lock && <IconLock size={12} />}{sub}
            </span>
          </button>
        )}
        <button
          type="button" role="switch" aria-checked={on} aria-label="Reha-Modus" aria-disabled={lock != null}
          onClick={toggle} data-testid="reha-switch"
          className={`min-w-[48px] min-h-[48px] flex items-center justify-center ${lock && lock !== 'session' ? 'cursor-not-allowed' : ''} ${hasOpenSession && on ? 'opacity-40' : ''}`}
        >
          <span aria-hidden="true" className={switchCls}>
            <span className={`block w-6 h-6 rounded-full transition-colors motion-reduce:transition-none ${on ? 'translate-x-5 bg-ground' : 'translate-x-0 bg-muted'}`} />
          </span>
        </button>
      </div>

      {sheet === 'list' && map && (
        <TherapyList
          map={map} hasOpenSession={hasOpenSession} onClose={() => setSheet(null)}
          onPick={id => { setError(null); setSheet({ activate: id }) }}
          onOpenPhase={id => { setSheet(null); onNavigate?.('phase', { protocol: id }) }}
        />
      )}
      {sheet && typeof sheet === 'object' && map && (
        <ActivateView
          id={sheet.activate} map={map} exercises={exercises} error={error}
          onBack={() => { setError(null); setSheet('list') }}
          onClose={() => setSheet(null)} onStart={onStart}
        />
      )}
      {sheet === 'off' && actives.length > 0 && (
        <DisableTherapiesSheet actives={actives} error={error} onClose={() => setSheet(null)} onConfirm={onPauseAll} />
      )}
      {sheet === 'endmaint' && actives.length > 0 && (
        <EndRehabSheet
          rehab={actives[0]} title="Bizepssehne beenden?"
          onClose={() => setSheet(null)}
          onConfirm={async keep => { const snap = await snapshotRehab(); await endRehab({ keepMaintenance: keep }); setSheet(null); showToast('Bizepssehne beendet', snap) }}
        />
      )}
      {/* Während ein Sheet offen ist, verdeckt der Toast sonst Zeilen und Hinweistext (rt-05) */}
      {!sheet && <UndoToast text={toast?.text} onUndo={toast ? undo : undefined} />}
    </>
  )
}

/**
 * Phase 3: „Reha beenden?“ statt Ausschalt-Dialog (E9 (4), UX Offene Frage 4).
 * Wahl „Erhaltungsblock weiter vor dem Training“ ist standardmäßig AN (empfohlen bis Reha-Start + 3 Monate).
 */
export function EndRehabSheet({ rehab, onClose, onConfirm, title = 'Reha beenden?' }) {
  const info = endDialogInfo(rehab)
  const [keep, setKeep] = useState(info.keepMaintenance)
  const [busy, setBusy] = useState(false)
  const safeRef = useRef(null)
  useEffect(() => { safeRef.current?.focus() }, [])

  async function confirm() {
    if (busy) return
    setBusy(true)
    try { await onConfirm(keep) } finally { setBusy(false) }
  }

  return (
    <Sheet label="Reha beenden" onClose={onClose}>
      <h2 className="text-xl font-semibold text-white">{title}</h2>
      <p className="text-sm text-muted mt-1 mb-4">Dein normaler Ganzkörperplan kommt zurück. Der Phasenstand bleibt gespeichert.</p>
      <button
        type="button" role="switch" aria-checked={keep} onClick={() => setKeep(k => !k)}
        className="w-full min-h-[64px] px-4 py-2 flex items-center justify-between gap-3 text-left bg-surface rounded-2xl border border-edge"
      >
        <span className="min-w-0">
          <span className="block text-base font-medium text-white leading-tight">Erhaltungsblock weiter vor dem Training</span>
          <span className="block text-xs text-faint mt-0.5">
            {keep ? `Reha-Erhalt${info.untilLabel ? ` · empfohlen bis ${info.untilLabel}` : ''}` : 'Aus · kein Erhaltungsblock mehr'}
          </span>
        </span>
        <span aria-hidden="true" className={`flex-shrink-0 w-12 h-7 rounded-full p-0.5 ${keep ? 'bg-positive' : 'bg-control'}`}>
          <span className={`block w-6 h-6 rounded-full ${keep ? 'translate-x-5 bg-ground' : 'translate-x-0 bg-muted'}`} />
        </span>
      </button>
      <button ref={safeRef} className="btn-primary mt-5" onClick={confirm} disabled={busy}>Reha beenden</button>
      <button className="w-full min-h-[48px] mt-1 text-sm font-medium text-muted" onClick={onClose}>Abbrechen</button>
    </Sheet>
  )
}
