import React from 'react'
import { platesToList } from '../logic/plateCalculator'

// Schiefer-Rampe (hell -> dunkel nach Gewicht), keine Farbscheiben
export const PLATE_GREYS = {
  25:   { bg: '#e2e8f0', text: '#05070f' },
  20:   { bg: '#cbd5e1', text: '#05070f' },
  15:   { bg: '#b4c0d0', text: '#05070f' },
  10:   { bg: '#a9b5c6', text: '#05070f' },
  5:    { bg: '#97a5b8', text: '#05070f' },
  2.5:  { bg: '#8b98ab', text: '#05070f' },
  1.25: { bg: '#7c8aa0', text: '#05070f' },
}

function plateHeight(size) {
  if (size >= 20) return 52; if (size >= 15) return 44; if (size >= 10) return 36
  if (size >= 5) return 28;  if (size >= 2.5) return 22; return 18
}
function plateWidth(size) {
  if (size >= 10) return 20; if (size >= 5) return 16; return 9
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
                       fontSize: '12px', fontWeight: 600 }}>
              {size >= 5 ? size : ''}
            </div>
          )
        })}
        <div className="rounded-sm flex-shrink-0 flex items-center justify-center"
          style={{ width: 48, height: 18, fontSize: '12px', backgroundColor: '#334155', color: '#f1f5f9' }}>
          {barbellWeight}kg
        </div>
        {plateList.map((size, i) => {
          const c = PLATE_GREYS[size]
          return (
            <div key={`r-${i}`} className="rounded-sm flex items-center justify-center flex-shrink-0"
              style={{ backgroundColor: c.bg, color: c.text, width: plateWidth(size), height: plateHeight(size),
                       fontSize: '12px', fontWeight: 600 }}>
              {size >= 5 ? size : ''}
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
                style={{ backgroundColor: c.bg + '25', color: c.bg,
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
