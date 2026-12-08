import React, { useEffect, useRef, useState } from 'react'
import { enableRehab, disableRehab, getProtocol, rehabSwitchState } from '../logic/rehab'
import { endRehab, endDialogInfo, erhaltSummary } from '../logic/rehabPhaseUi'
import { IconSwap, IconLock, IconClock, IconAlert } from './Icons'

/**
 * Schalter-Zeile ganz oben auf dem Dashboard (E1) + Bottom-Sheets zum Ein-/Ausschalten.
 * Zustände (bar-states.png): aus · an · gesperrt (Programm ≠ gk) · gesperrt (Einheit offen).
 * Gesperrt = aria-disabled, kein Dialog, Grund steht als sichtbarer Text.
 */
export default function RehabSwitch({ program, rehab, activeLog, ready, maintenance = null, embedded = false }) {
  const [sheet, setSheet] = useState(null) // 'on' | 'off' | null
  // S4: Ausschalten geht immer (auch bei program ≠ gk, z. B. nach Import) — nie eine Sackgasse.
  const { on, lock } = rehabSwitchState({ ready, program, rehab, hasActiveLog: !!activeLog })

  const sub = {
    program: 'Gibt es im Ganzkörperplan',
    session: 'Umschalten erst nach Abschluss oder Verwerfen der Einheit',
  }[lock] ?? (on
    ? `An · ${getProtocol(rehab)?.shortLabel ?? 'Reha'}, ${rehab.side === 'left' ? 'linke' : 'rechte'} Schulter`
    : (erhaltSummary(maintenance) ?? 'Aus · Plan für die Bizepssehne'))

  function toggle() {
    if (lock) return
    setSheet(on ? 'off' : 'on')
  }

  return (
    <>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-disabled={lock != null}
        aria-label="Reha-Modus"
        onClick={toggle}
        className={`w-full min-h-[56px] px-4 py-2 flex items-center justify-between gap-3 text-left
          ${embedded ? '' : 'mb-4 bg-surface rounded-2xl'}
          ${lock ? 'opacity-40 cursor-not-allowed' : 'active:opacity-80'}`}
      >
        <span className="min-w-0">
          <span className="block text-base font-medium text-white leading-tight">Reha-Modus</span>
          <span className="block text-xs text-faint mt-0.5 flex items-center gap-1">
            {lock && lock !== 'loading' && <IconLock size={12} />}{sub}
          </span>
        </span>
        <span
          aria-hidden="true"
          className={`flex-shrink-0 w-12 h-7 rounded-full p-0.5 transition-colors motion-reduce:transition-none
            ${on ? 'bg-white' : lock ? 'bg-active' : 'bg-control'}`}
        >
          <span className={`block w-6 h-6 rounded-full transition-transform motion-reduce:transition-none
            ${on ? 'translate-x-5 bg-black' : 'translate-x-0 bg-[#b4b4b4]'}`} />
        </span>
      </button>

      {sheet === 'on' && (
        <EnableSheet
          rehab={rehab}
          onClose={() => setSheet(null)}
          onConfirm={async side => { await enableRehab({ side }); setSheet(null) }}
        />
      )}
      {sheet === 'off' && on && (rehab.phase ?? 1) >= 3 && (
        <EndRehabSheet
          rehab={rehab}
          onClose={() => setSheet(null)}
          onConfirm={async keep => { await endRehab({ keepMaintenance: keep }); setSheet(null) }}
        />
      )}
      {sheet === 'off' && !(on && (rehab.phase ?? 1) >= 3) && (
        <DisableSheet
          rehab={rehab}
          onClose={() => setSheet(null)}
          onConfirm={async () => { await disableRehab(); setSheet(null) }}
        />
      )}
    </>
  )
}

export function Sheet({ label, onClose, children }) {
  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="fixed inset-0 z-[60]">
      <div className="absolute inset-0 bg-black/60" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog" aria-modal="true" aria-label={label}
        className="absolute bottom-0 left-0 right-0 max-w-lg mx-auto bg-raised rounded-t-3xl
                   max-h-[92vh] overflow-y-auto px-5 pt-3 pb-6 safe-bottom"
      >
        <div className="w-10 h-1 bg-control rounded-full mx-auto mb-4" />
        {children}
      </div>
    </div>
  )
}

function Point({ icon, title, children }) {
  return (
    <div className="flex gap-3 items-start">
      <span className="text-muted flex-shrink-0 mt-0.5">{icon}</span>
      <div>
        <div className="text-sm font-semibold text-white">{title}</div>
        <div className="text-[13px] text-muted leading-snug mt-0.5">{children}</div>
      </div>
    </div>
  )
}

function EnableSheet({ rehab, onClose, onConfirm }) {
  const [side, setSide] = useState(rehab?.side ?? 'right')
  const [busy, setBusy] = useState(false)
  const phase = rehab?.phase ?? 1
  const safeRef = useRef(null)
  useEffect(() => { safeRef.current?.focus() }, [])

  async function confirm() {
    if (busy) return
    setBusy(true)
    try { await onConfirm(side) } finally { setBusy(false) }
  }

  return (
    <Sheet label="Reha-Modus einschalten" onClose={onClose}>
      <h2 className="text-xl font-semibold text-white">Reha-Modus einschalten?</h2>
      <p className="text-sm text-muted mt-1 mb-4">Dein Ganzkörperplan wird für die Bizepssehne angepasst.</p>
      <div className="space-y-4">
        <Point icon={<IconSwap size={18} />} title="Plan wird getauscht">
          Dips, Klimmzüge, Schulterdrücken und Curls entfallen. Bankdrücken, Schrägbank und
          Pull-downs pausieren in Phase 1. Dafür: Bodendrücken, Landmine-Rudern, gestreckter Latzug.
        </Point>
        <Point icon={<IconLock size={18} />} title="Deine Training Max (TM) bleiben erhalten">
          Der TM der ersetzten Übungen wird eingefroren und kommt nach der Reha zurück.
          Alle anderen steigen normal weiter.
        </Point>
        <Point icon={<IconClock size={18} />} title={rehab?.phase ? `Weiter mit Phase ${phase}` : 'Start: Phase 1, heute'}>
          Du wechselst die Phase selbst, wenn die Kriterien passen. Dazu kommt täglich ein kurzer Reha-Block.
        </Point>
      </div>

      <div className="mt-5 flex items-center justify-between gap-3">
        <span id="reha-side-label" className="text-sm text-muted">Betroffene Seite</span>
        <div role="group" aria-labelledby="reha-side-label" className="flex gap-1 bg-surface rounded-full p-1">
          {[['left', 'Links'], ['right', 'Rechts']].map(([val, label]) => (
            <button
              key={val}
              type="button"
              aria-pressed={side === val}
              onClick={() => setSide(val)}
              className={`min-h-[44px] px-5 rounded-full text-sm font-semibold
                ${side === val ? 'bg-white text-black' : 'text-muted'}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <button ref={safeRef} className="btn-primary mt-5" onClick={confirm} disabled={busy}>
        Reha-Modus starten
      </button>
      <button className="w-full min-h-[44px] mt-1 text-sm font-medium text-muted" onClick={onClose}>
        Abbrechen
      </button>
    </Sheet>
  )
}

function DisableSheet({ rehab, onClose, onConfirm }) {
  const [busy, setBusy] = useState(false)
  const safeRef = useRef(null)
  useEffect(() => { safeRef.current?.focus() }, [])
  const phase = rehab?.phase ?? 1

  async function confirm() {
    if (busy) return
    setBusy(true)
    try { await onConfirm() } finally { setBusy(false) }
  }

  return (
    <Sheet label="Reha-Modus ausschalten" onClose={onClose}>
      <h2 className="text-xl font-semibold text-white">Reha-Modus ausschalten?</h2>
      <p className="text-sm text-muted mt-1 mb-4">Dein normaler Ganzkörperplan kommt zurück.</p>
      <div className="space-y-4">
        <Point icon={<IconSwap size={18} />} title="Plan ab der nächsten Einheit wieder normal">
          Bankdrücken, Schrägbank, Dips und Co. starten wieder mit deinen gespeicherten TM von vor der Reha.
        </Point>
        {phase < 3 && (
          <Point icon={<IconAlert size={18} />} title={`Phase ${phase} ist noch nicht abgeschlossen`}>
            Wenn die Schulter noch zieht, ist das zu früh. Dein Phasenstand bleibt gespeichert.
          </Point>
        )}
      </div>
      <button ref={safeRef} className="btn-primary mt-5" onClick={onClose}>
        Reha-Modus anlassen
      </button>
      <button
        className="w-full min-h-[44px] mt-1 text-sm font-medium text-negative"
        onClick={confirm} disabled={busy}
      >
        Ausschalten
      </button>
    </Sheet>
  )
}

/**
 * Phase 3: „Reha beenden?“ statt Ausschalt-Dialog (E9 (4), UX Offene Frage 4).
 * Wahl „Erhaltungsblock weiter vor dem Training“ ist standardmäßig AN (empfohlen bis Reha-Start + 3 Monate).
 */
export function EndRehabSheet({ rehab, onClose, onConfirm }) {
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
      <h2 className="text-xl font-semibold text-white">Reha beenden?</h2>
      <p className="text-sm text-muted mt-1 mb-4">Dein normaler Ganzkörperplan kommt zurück. Der Phasenstand bleibt gespeichert.</p>
      <button
        type="button" role="switch" aria-checked={keep} onClick={() => setKeep(k => !k)}
        className="w-full min-h-[64px] px-4 py-2 flex items-center justify-between gap-3 text-left bg-surface rounded-2xl"
      >
        <span className="min-w-0">
          <span className="block text-base font-medium text-white leading-tight">Erhaltungsblock weiter vor dem Training</span>
          <span className="block text-xs text-faint mt-0.5">
            {keep ? `Reha-Erhalt${info.untilLabel ? ` · empfohlen bis ${info.untilLabel}` : ''}` : 'Aus · kein Erhaltungsblock mehr'}
          </span>
        </span>
        <span aria-hidden="true" className={`flex-shrink-0 w-12 h-7 rounded-full p-0.5 ${keep ? 'bg-white' : 'bg-control'}`}>
          <span className={`block w-6 h-6 rounded-full ${keep ? 'translate-x-5 bg-black' : 'translate-x-0 bg-[#b4b4b4]'}`} />
        </span>
      </button>
      <button ref={safeRef} className="btn-primary mt-5" onClick={confirm} disabled={busy}>Reha beenden</button>
      <button className="w-full min-h-[48px] mt-1 text-sm font-medium text-muted" onClick={onClose}>Abbrechen</button>
    </Sheet>
  )
}
