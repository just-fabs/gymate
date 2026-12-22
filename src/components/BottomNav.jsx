import React from 'react'
import { IconHome, IconBarbell, IconChart, IconSettings } from './Icons'

export const TABS = [
  { id: 'dashboard',     label: 'Start',         Icon: IconHome },
  { id: 'workout',       label: 'Training',      Icon: IconBarbell },
  { id: 'fortschritt',   label: 'Fortschritt',   Icon: IconChart },
  { id: 'einstellungen', label: 'Einstellungen', Icon: IconSettings },
]

/** Handy: Reiter unten in Daumennähe. Ab 897 px stehen sie oben (PageHeader). */
export default function BottomNav({ active, onChange }) {
  return (
    <nav aria-label="Hauptnavigation" className="wide:hidden fixed bottom-0 left-0 right-0 z-50 bg-ground border-t border-edge safe-bottom">
      <div className="flex gap-1 p-2 max-w-lg mx-auto">
        {TABS.map(({ id, label, Icon }) => (
          <button
            key={id}
            onClick={() => onChange(id)}
            aria-current={active === id ? 'page' : undefined}
            className={`flex-auto min-h-[52px] flex flex-col items-center justify-center gap-1 rounded-ctl border transition-colors
              ${active === id ? 'tab-active' : 'border-transparent text-faint'}`}
          >
            <Icon size={18} />
            <span className="text-[12px] font-medium leading-none">{label}</span>
          </button>
        ))}
      </div>
    </nav>
  )
}
