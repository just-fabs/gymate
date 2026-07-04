import React from 'react'
import { IconHome, IconBarbell, IconChart, IconSettings } from './Icons'

const tabs = [
  { id: 'dashboard',     label: 'Start',         Icon: IconHome },
  { id: 'workout',       label: 'Training',      Icon: IconBarbell },
  { id: 'fortschritt',   label: 'Fortschritt',   Icon: IconChart },
  { id: 'einstellungen', label: 'Einstellungen', Icon: IconSettings },
]

export default function BottomNav({ active, onChange }) {
  return (
    <nav className="fixed bottom-0 left-0 right-0 bg-surface-2 border-t border-white/5
                    flex items-center justify-around safe-bottom z-50 h-16">
      {tabs.map(({ id, label, Icon }) => (
        <button
          key={id}
          onClick={() => onChange(id)}
          className={`flex flex-col items-center gap-1 px-2 py-1 rounded-xl transition-all
            ${active === id
              ? 'text-primary'
              : 'text-slate-500 active:text-slate-300'
            }`}
        >
          <Icon size={20} />
          <span className="text-[10px] font-medium leading-none">{label}</span>
        </button>
      ))}
    </nav>
  )
}
