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
    <nav className="fixed bottom-0 left-0 right-0 bg-ground border-t border-rule
                    flex items-center justify-around safe-bottom z-50 h-16">
      {tabs.map(({ id, label, Icon }) => (
        <button
          key={id}
          onClick={() => onChange(id)}
          className={`flex flex-col items-center justify-center gap-1 px-2 min-h-[48px] min-w-[48px] rounded-xl transition-all
            ${active === id
              ? 'text-white'
              : 'text-[#bbbbbb] active:text-white'
            }`}
        >
          <Icon size={20} strokeWidth={1.5} />
          <span className="text-xs font-medium leading-none">{label}</span>
        </button>
      ))}
    </nav>
  )
}
