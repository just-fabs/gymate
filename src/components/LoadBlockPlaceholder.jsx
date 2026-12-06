import React from 'react'
import { IconChevronLeft } from './Icons'

/** Platzhalter, bis der Belastungsblock-Screen (C3) kommt. Die Zeile auf der Karte führt schon hierher. */
export default function LoadBlockPlaceholder({ onBack }) {
  return (
    <div className="screen">
      <div className="screen-content">
        <button type="button" onClick={onBack} className="min-h-[48px] -ml-2 pl-1 pr-3 flex items-center gap-1 text-base text-white">
          <IconChevronLeft size={20} /> Zurück
        </button>
        <h1 className="text-white mt-1">Belastungsblock</h1>
        <p className="text-muted text-sm mt-2">Dieser Screen kommt im nächsten Schritt. Bis dahin gibt es hier noch nichts zu tun.</p>
      </div>
    </div>
  )
}
