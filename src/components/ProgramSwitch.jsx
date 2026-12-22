import React from 'react'
import { PROGRAMS, PROGRAM_SHORT_LABELS } from '../logic/program'

export default function ProgramSwitch({ program, onChange, disabled }) {
  return (
    <div className={`flex gap-1 bg-surface border border-edge rounded-xl p-1 ${disabled ? 'opacity-50' : ''}`}>
      {PROGRAMS.map(p => (
        <button
          key={p}
          onClick={() => onChange(p)}
          disabled={disabled || p === program}
          className={`flex-1 px-3 py-2 rounded-ctl text-sm min-h-[44px] font-semibold transition-colors
            ${p === program ? 'sel' : 'text-faint'}`}
        >
          {PROGRAM_SHORT_LABELS[p] ?? p}
        </button>
      ))}
    </div>
  )
}
