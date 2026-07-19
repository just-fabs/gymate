import React from 'react'
import { IconDumbbell } from './Icons'

/**
 * Zwei-Hantel-Visualisierung für Kurzhantel-Übungen (statt Langhantel + Scheiben).
 * Zeigt nur das Gewicht je Hantel — kein Stangengewicht-Abzug, da keine Langhantel im Spiel ist.
 */
export default function DumbbellView({ weightPerHand, className = 'bg-surface-2' }) {
  return (
    <div className={`mt-2 rounded-xl p-2 ${className}`}>
      <div className="flex items-center justify-between mb-1">
        <span className="text-xs text-slate-400">je Hantel {weightPerHand} kg</span>
      </div>
      <div className="flex items-center justify-center gap-8 py-2 text-indigo-300">
        <IconDumbbell size={32} />
        <IconDumbbell size={32} />
      </div>
    </div>
  )
}
