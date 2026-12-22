import React from 'react'
import { Sheet } from './RehabSheetBase'
import { IconLock } from './Icons'

/** „Heute angepasst“ (UX 07): Gesperrt · Angepasst · Hinweise, je Übung mit Grund. Knopf „Schließen“ (Rahmen, nicht weiß). */
export default function RehabAdjustedSheet({ view, onClose }) {
  return (
    <Sheet label="Heute angepasst" onClose={onClose}>
      <h2 className="text-xl font-semibold text-white">Heute angepasst</h2>
      <p className="text-sm text-muted mt-1 mb-4">{view.lead}</p>
      {view.locked.length > 0 && (
        <section aria-label="Gesperrt" className="mb-4">
          <h3 className="text-sm font-semibold text-white mb-1">Gesperrt</h3>
          <ul className="bg-surface rounded-2xl overflow-hidden border border-edge">
            {view.locked.map(l => (
              <li key={l.id} className="min-h-[56px] px-4 py-2 flex items-center gap-3 border-t first:border-t-0 border-rule">
                <span className="text-muted flex-shrink-0"><IconLock size={16} /></span>
                <span className="min-w-0">
                  <span className="block text-[15px] font-medium text-white leading-tight">{l.name}</span>
                  <span className="block text-xs text-faint mt-0.5">{l.reason}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {view.adjusted.length > 0 && (
        <section aria-label="Angepasst" className="mb-4">
          <h3 className="text-sm font-semibold text-white mb-1">Angepasst</h3>
          <ul className="bg-surface rounded-2xl overflow-hidden border border-edge">
            {view.adjusted.map(a => (
              <li key={a.id} className="min-h-[56px] px-4 py-2 border-t first:border-t-0 border-rule">
                <span className="block text-[15px] font-medium text-white leading-tight">{a.name}{a.instead && <span className="text-muted font-normal"> · statt {a.instead}</span>}</span>
                {a.note && <span className="block text-[13px] text-muted mt-0.5 leading-snug">{a.note}</span>}
                {a.reason && <span className="block text-xs text-faint mt-0.5">{a.reason}</span>}
                {a.under && <span className="block text-xs text-faint mt-0.5">{a.under}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {view.hints.length > 0 && (
        <section aria-label="Hinweise" className="mb-4">
          <h3 className="text-sm font-semibold text-white mb-1">Hinweise</h3>
          <ul className="space-y-1.5">
            {view.hints.map(h => <li key={h} className="text-[13px] text-muted leading-snug">{h}</li>)}
          </ul>
        </section>
      )}
      <button type="button" onClick={onClose} className="w-full min-h-[48px] rounded-ctl border border-control text-white text-sm font-semibold">Schließen</button>
    </Sheet>
  )
}
