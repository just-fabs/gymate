import React from 'react'
import { IconBarbell } from './Icons'
import { TABS } from './BottomNav'

const today = () => new Date().toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })

/**
 * Seitenkopf: Logo, Wortmarke und Datum links, Hauptknopf rechts; darunter ein Satz zur Lage
 * und (ab 897 px) die Reiter. Mit `title` ersetzt der Seitentitel am Handy die Wortmarke.
 */
export default function PageHeader({ active, onNavigate, title, summary, action }) {
  return (
    <header className="mb-5">
      <div className={`items-center justify-between gap-4 ${title ? 'hidden wide:flex' : 'flex'}`}>
        <div className="flex items-center gap-3 min-w-0">
          <span className="w-11 h-11 rounded-xl border border-primary/50 text-primary flex items-center justify-center flex-shrink-0
                           shadow-[0_0_10px_rgba(52,211,153,.55)]" aria-hidden="true">
            <IconBarbell size={24} />
          </span>
          <div className="min-w-0">
            <div className="text-[30px] leading-8 font-light tracking-[.04em] text-white">
              Gy<span className="font-bold text-primary">mate</span>
            </div>
            <div className="text-xs text-faint num">{today()}</div>
          </div>
        </div>
        {action && <div className="hidden wide:block w-60 flex-shrink-0">{action}</div>}
      </div>
      {title && <h1 className="text-white wide:mt-4">{title}</h1>}
      {summary && <p className={`text-base text-muted num ${title ? 'mt-1' : 'mt-4'}`} data-testid="page-summary">{summary}</p>}
      <nav aria-label="Hauptnavigation" className="hidden wide:flex gap-3 mt-5">
        {TABS.map(({ id, label, Icon }) => (
          <button
            key={id}
            onClick={() => onNavigate(id)}
            aria-current={active === id ? 'page' : undefined}
            className={`flex-1 min-h-[48px] flex items-center justify-center gap-2 rounded-ctl border text-sm font-medium transition-colors
              ${active === id ? 'tab-active' : 'border-edge bg-surface text-muted hover:border-control hover:text-white'}`}
          >
            <Icon size={18} /> {label}
          </button>
        ))}
      </nav>
    </header>
  )
}
