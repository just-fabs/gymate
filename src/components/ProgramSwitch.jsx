import React from 'react'
import { PROGRAMS, PROGRAM_SHORT_LABELS } from '../logic/program'

export default function ProgramSwitch({ program, onChange, disabled }) {
  return (
    <div className={`flex gap-1 bg-surface rounded-full p-1 ${disabled ? 'opacity-50' : ''}`}>
      {PROGRAMS.map(p => (
        <button
          key={p}
          onClick={() => onChange(p)}
          disabled={disabled || p === program}
          className={`flex-1 px-3 py-2 rounded-full text-sm font-medium font-semibold transition-all
            ${p === program ? 'bg-white text-black' : 'text-[#bbbbbb]'}`}
        >
          {PROGRAM_SHORT_LABELS[p] ?? p}
        </button>
      ))}
    </div>
  )
}
