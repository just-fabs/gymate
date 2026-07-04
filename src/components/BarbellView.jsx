import React from 'react'
import { platesToList, PLATE_COLORS } from '../logic/plateCalculator'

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
export default function BarbellView({ plates, barbellWeight, perSide, possible, remainder, className = 'bg-surface-2' }) {
  const plateList = platesToList(plates)
  return (
    <div className={`mt-2 rounded-xl p-2 ${className}`}>
      <div className="flex items-center justify-between mb-1">
        <span className="text-xs text-slate-400">je Seite {perSide} kg</span>
        {!possible && <span className="text-xs text-orange-400">{remainder} kg offen</span>}
      </div>
      <div className="flex items-center justify-center gap-0.5 overflow-x-auto py-1">
        {[...plateList].reverse().map((size, i) => {
          const c = PLATE_COLORS[size]
          return (
            <div key={`l-${i}`} className="rounded-sm flex items-center justify-center flex-shrink-0"
              style={{ backgroundColor: c.bg, color: c.text, width: plateWidth(size), height: plateHeight(size),
                       fontSize: size <= 2.5 ? '7px' : '9px', fontWeight: 'bold' }}>
              {size}
            </div>
          )
        })}
        <div className="rounded-sm bg-slate-500 flex-shrink-0 flex items-center justify-center"
          style={{ width: 36, height: 12, fontSize: '8px', color: '#e2e8f0' }}>
          {barbellWeight}kg
        </div>
        {plateList.map((size, i) => {
          const c = PLATE_COLORS[size]
          return (
            <div key={`r-${i}`} className="rounded-sm flex items-center justify-center flex-shrink-0"
              style={{ backgroundColor: c.bg, color: c.text, width: plateWidth(size), height: plateHeight(size),
                       fontSize: size <= 2.5 ? '7px' : '9px', fontWeight: 'bold' }}>
              {size}
            </div>
          )
        })}
      </div>
      {plates.length > 0 && (
        <div className="flex flex-wrap gap-1 mt-1 justify-center">
          {plates.map(({ size, count }) => {
            const c = PLATE_COLORS[size]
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
        <div className="text-center text-xs text-slate-500">Nur Stange</div>
      )}
    </div>
  )
}
