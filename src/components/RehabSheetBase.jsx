import React, { useEffect } from 'react'

/** Bottom-Sheet-Rahmen und kleine Bausteine der Reha-Sheets (Scrim, Escape = schließen ohne Änderung). */
export function Sheet({ label, onClose, children, role = 'dialog' }) {
  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="fixed inset-0 z-[60]">
      <div className="absolute inset-0 bg-black/60" onClick={onClose} aria-hidden="true" />
      <div
        role={role} aria-modal="true" aria-label={label}
        className="absolute bottom-0 left-0 right-0 max-w-lg mx-auto bg-sheet border-t border-x border-edge rounded-t-3xl
                   max-h-[92vh] overflow-y-auto px-5 pt-3 pb-6 safe-bottom"
      >
        <div className="w-10 h-1 bg-control rounded-full mx-auto mb-4" />
        {children}
      </div>
    </div>
  )
}

export function Point({ icon, title, children }) {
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

/** Segment-Auswahl (radiogroup), gewählt = grün getönt mit Rahmen. options = [[value, label, aria?]] */
export function Segment({ labelId, value, options, onChange, disabled = false }) {
  return (
    <div role="radiogroup" aria-labelledby={labelId} className="flex gap-1 bg-surface border border-edge rounded-xl p-1">
      {options.map(([val, label, aria]) => (
        <button
          key={val} type="button" role="radio" aria-checked={value === val} aria-label={aria}
          disabled={disabled} onClick={() => onChange(val)}
          className={`flex-1 min-h-[44px] px-2 rounded-ctl text-sm font-semibold
            ${value === val ? 'sel' : 'text-muted'}`}
        >
          {label}
        </button>
      ))}
    </div>
  )
}

/** Toast mit „Rückgängig“ (role=status), steht über der Navigation. */
export function UndoToast({ text, onUndo }) {
  if (!text) return null
  return (
    <div role="status" className="fixed left-0 right-0 bottom-[84px] z-[70] px-4 max-w-lg mx-auto">
      <div className="bg-sheet text-white border border-control rounded-ctl min-h-[48px] pl-5 pr-2 flex items-center justify-between gap-3">
        <span className="text-sm font-medium">{text}</span>
        {onUndo && <button type="button" onClick={onUndo} className="min-h-[48px] px-4 text-sm font-semibold underline underline-offset-2">Rückgängig</button>}
      </div>
    </div>
  )
}
