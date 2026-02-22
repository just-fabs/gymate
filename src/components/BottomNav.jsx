import React from 'react'

const tabs = [
  { id: 'dashboard', label: 'Home', icon: '🏠' },
  { id: 'workout',   label: 'Training', icon: '🏋️' },
  { id: 'verlauf',   label: 'Verlauf', icon: '📅' },
  { id: 'fortschritt', label: 'Fortschritt', icon: '📈' },
  { id: 'einstellungen', label: 'Settings', icon: '⚙️' },
]

export default function BottomNav({ active, onChange }) {
  return (
    <nav className="fixed bottom-0 left-0 right-0 bg-surface-2 border-t border-white/5
                    flex items-center justify-around safe-bottom z-50 h-16">
      {tabs.map(tab => (
        <button
          key={tab.id}
          onClick={() => onChange(tab.id)}
          className={`flex flex-col items-center gap-0.5 px-2 py-1 rounded-xl transition-all
            ${active === tab.id
              ? 'text-primary'
              : 'text-slate-500 active:text-slate-300'
            }`}
        >
          <span className="text-xl">{tab.icon}</span>
          <span className="text-[10px] font-medium leading-none">{tab.label}</span>
        </button>
      ))}
    </nav>
  )
}
