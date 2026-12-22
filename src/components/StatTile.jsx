import React from 'react'

const TONES = {
  neutral: { border: 'border-edge',        icon: 'bg-primary/10 text-primary' },
  ok:      { border: 'border-primary/50',  icon: 'bg-primary/10 text-primary' },
  warn:    { border: 'border-warning/50',  icon: 'bg-warning/10 text-warning' },
  bad:     { border: 'border-negative/50', icon: 'bg-negative/10 text-negative' },
}

/** Kennzahl-Kachel: Symbol im getönten Quadrat, große Zahl, Beschriftung; Status färbt den Rahmen. */
export function StatTile({ Icon, value, unit, label, tone = 'neutral' }) {
  const t = TONES[tone]
  return (
    <div className={`bg-raised border rounded-[14px] p-3 wide:p-4 flex items-center gap-3 min-w-0 ${t.border}`}>
      <span className={`w-9 h-9 rounded-ctl flex items-center justify-center flex-shrink-0 ${t.icon}`} aria-hidden="true">
        <Icon size={18} />
      </span>
      <div className="min-w-0">
        <div className="value-lg whitespace-nowrap">
          {value}{unit && <span className="text-xs font-normal text-faint ml-1">{unit}</span>}
        </div>
        <div className="text-xs text-faint leading-tight">{label}</div>
      </div>
    </div>
  )
}

export function StatGrid({ children }) {
  return <div className="grid grid-cols-2 wide:grid-cols-4 gap-3 wide:gap-5 mb-5">{children}</div>
}
