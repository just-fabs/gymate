import React from 'react'
import { platesToList } from '../logic/plateCalculator'

// Graustufen-Rampe (hell -> dunkel nach Gewicht), keine Farbscheiben
export const PLATE_GREYS = {
  25:   { bg: '#e8e6e3', text: '#0e0d0c' },
  20:   { bg: '#d4d1cd', text: '#0e0d0c' },
  15:   { bg: '#bdbab6', text: '#0e0d0c' },
  10:   { bg: '#a8a5a0', text: '#0e0d0c' },
  5:    { bg: '#9a9792', text: '#0e0d0c' },
  2.5:  { bg: '#8a8783', text: '#0e0d0c' },
  1.25: { bg: '#7a7773', text: '#0e0d0c' },
}

function plateHeight(size) {
  if (size >= 20) return 52; if (size >= 15) return 44; if (size >= 10) return 36
  if (size >= 5) return 28;  if (size >= 2.5) return 22; return 18
}
function plateWidth(size) {
  if (size >= 20) return 14; if (size >= 10) return 12; if (size >= 5) return 10; return 8
}

/**
 * Visualisierung der Langhantel mit Scheibenbelegung pro Seite.
 * Wird in WorkoutCard (Detail) und SetDashboard (Satzführung) verwendet.
 */
export default function BarbellView({ plates, barbellWeight, perSide, possible, remainder, className = 'bg-surface' }) {
  const plateList = platesToList(plates)
  return (
    <div className={`mt-2 rounded-xl p-2 ${className}`}>
      <div className="flex items-center justify-between mb-1">
        <span className="text-xs text-faint">je Seite {perSide} kg</span>
        {!possible && <span className="text-xs text-muted">{remainder} kg offen</span>}
      </div>
      <div className="flex items-center justify-center gap-0.5 overflow-x-auto py-1">
        {[...plateList].reverse().map((size, i) => {
          const c = PLATE_GREYS[size]
          return (
            <div key={`l-${i}`} className="rounded-sm flex items-center justify-center flex-shrink-0"
              style={{ backgroundColor: c.bg, color: c.text, width: plateWidth(size), height: plateHeight(size),
                       fontSize: '11px', fontWeight: 600 }}>
              {size}
            </div>
          )
        })}
        <div className="rounded-sm flex-shrink-0 flex items-center justify-center"
          style={{ width: 40, height: 14, fontSize: '11px', backgroundColor: '#4a4744', color: '#e8e6e3' }}>
          {barbellWeight}kg
        </div>
        {plateList.map((size, i) => {
          const c = PLATE_GREYS[size]
          return (
            <div key={`r-${i}`} className="rounded-sm flex items-center justify-center flex-shrink-0"
              style={{ backgroundColor: c.bg, color: c.text, width: plateWidth(size), height: plateHeight(size),
                       fontSize: '11px', fontWeight: 600 }}>
              {size}
            </div>
          )
        })}
      </div>
      {plates.length > 0 && (
        <div className="flex flex-wrap gap-1 mt-1 justify-center">
          {plates.map(({ size, count }) => {
            const c = PLATE_GREYS[size]
            return (
              <span key={size} className="text-xs px-1.5 py-0.5 rounded-full font-semibold"
                style={{ backgroundColor: c.bg + '25', color: c.bg === '#e2e8f0' ? '#94a3b8' : c.bg,
                         border: `1px solid ${c.bg}40` }}>
                {count}× {size}
              </span>
            )
          })}
        </div>
      )}
      {plates.length === 0 && (
        <div className="text-center text-xs text-faint">Nur Stange</div>
      )}
    </div>
  )
}
