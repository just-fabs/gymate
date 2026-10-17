import React from 'react'
import { PROGRAMS, PROGRAM_SHORT_LABELS } from '../logic/program'

export default function ProgramSwitch({ program, onChange, disabled }) {
  return (
    <div className={`flex gap-1 bg-surface-3 rounded-xl p-1 ${disabled ? 'opacity-50' : ''}`}>
      {PROGRAMS.map(p => (
        <button
          key={p}
          onClick={() => onChange(p)}
          disabled={disabled || p === program}
          className={`flex-1 px-3 py-2 rounded-lg text-xs font-semibold transition-all
            ${p === program ? 'bg-primary text-white' : 'text-slate-400'}`}
        >
          {PROGRAM_SHORT_LABELS[p] ?? p}
        </button>
      ))}
    </div>
  )
}
