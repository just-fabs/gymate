import React from 'react'

const BASE   = { fill: '#334155', stroke: '#1E293B' }
const SOFT   = { fill: '#3B4A63', stroke: '#1E293B' }
const PRIMARY   = { fill: '#34d399', stroke: '#064e3b' }
const SECONDARY = { fill: '#1c7f78', stroke: '#064e3b' }

/**
 * Stilisierte Anatomiefigur (Vorder- + Rückansicht).
 * primary/secondary: Arrays von Muskel-Regionen (siehe exerciseGuides.js),
 * primär = rot, sekundär = bernstein.
 */
export default function AnatomyFigure({ primary = [], secondary = [] }) {
  function tone(...regions) {
    if (regions.some(r => primary.includes(r))) return PRIMARY
    if (regions.some(r => secondary.includes(r))) return SECONDARY
    return null
  }
  const c = (soft, ...regions) => tone(...regions) ?? (soft ? SOFT : BASE)

  return (
    <div className="flex gap-3 justify-center">
      {/* Vorderansicht */}
      <svg viewBox="0 0 140 230" className="w-[110px] flex-shrink-0" role="img" aria-label="Vorderansicht der Zielmuskulatur">
        <g strokeWidth="1.5">
          <circle cx="70" cy="19" r="12" {...BASE} />
          <rect x="64" y="31" width="12" height="7" {...BASE} />
          <path d="M52 38 L64 34 H76 L88 38 L82 44 H58 Z" {...c(false, 'traps')} />
          <path d="M45 40 Q70 36 95 40 L96 50 H44 Z" {...c(false, 'chest', 'shoulders_front')} />
          <ellipse cx="57" cy="59" rx="13" ry="9.5" {...c(false, 'chest')} />
          <ellipse cx="83" cy="59" rx="13" ry="9.5" {...c(false, 'chest')} />
          <path d="M44 52 Q39 70 44 90 L51 92 Q46 70 49 54 Z" {...c(true, 'lats')} />
          <path d="M96 52 Q101 70 96 90 L89 92 Q94 70 91 54 Z" {...c(true, 'lats')} />
          <ellipse cx="35" cy="51" rx="9" ry="11" {...c(false, 'shoulders_side', 'shoulders_front')} />
          <ellipse cx="105" cy="51" rx="9" ry="11" {...c(false, 'shoulders_side', 'shoulders_front')} />
          <path d="M28 61 Q26 76 30 92 L41 92 Q43 76 41 61 Z" {...c(false, 'biceps')} />
          <path d="M112 61 Q114 76 110 92 L99 92 Q97 76 99 61 Z" {...c(false, 'biceps')} />
          <path d="M27 95 Q25 108 28 122 L37 122 Q39 108 37 95 Z" {...c(false, 'forearms')} />
          <path d="M113 95 Q115 108 112 122 L103 122 Q101 108 103 95 Z" {...c(false, 'forearms')} />
          <circle cx="32" cy="128" r="4.5" {...BASE} />
          <circle cx="108" cy="128" r="4.5" {...BASE} />
          <rect x="56" y="68" width="12" height="9" rx="3" {...c(false, 'abs')} />
          <rect x="72" y="68" width="12" height="9" rx="3" {...c(false, 'abs')} />
          <rect x="57" y="79" width="11" height="8" rx="3" {...c(false, 'abs')} />
          <rect x="72" y="79" width="11" height="8" rx="3" {...c(false, 'abs')} />
          <rect x="57" y="89" width="11" height="8" rx="3" {...c(false, 'abs')} />
          <rect x="72" y="89" width="11" height="8" rx="3" {...c(false, 'abs')} />
          <path d="M50 70 Q48 84 51 97 L55 97 Q53 84 54 71 Z" {...c(true, 'obliques')} />
          <path d="M90 70 Q92 84 89 97 L85 97 Q87 84 86 71 Z" {...c(true, 'obliques')} />
          <path d="M48 100 H92 L86 118 L70 123 L54 118 Z" {...BASE} />
          <path d="M50 120 Q46 145 51 165 L59 166 Q61 142 58 122 Z" {...c(false, 'quads')} />
          <path d="M90 120 Q94 145 89 165 L81 166 Q79 142 82 122 Z" {...c(false, 'quads')} />
          <path d="M61 125 Q64 145 62 164 L66 164 Q68 145 66 127 Z" {...c(false, 'quads')} />
          <path d="M79 125 Q76 145 78 164 L74 164 Q72 145 74 127 Z" {...c(false, 'quads')} />
          <circle cx="56" cy="170" r="5" fill="#2F3B52" stroke="#1E293B" />
          <circle cx="84" cy="170" r="5" fill="#2F3B52" stroke="#1E293B" />
          <path d="M50 176 Q46 196 52 212 L62 212 Q65 194 61 176 Z" {...c(false, 'calves')} />
          <path d="M90 176 Q94 196 88 212 L78 212 Q75 194 79 176 Z" {...c(false, 'calves')} />
          <ellipse cx="55.5" cy="188" rx="4" ry="9" {...c(true, 'calves')} />
          <ellipse cx="84.5" cy="188" rx="4" ry="9" {...c(true, 'calves')} />
        </g>
      </svg>

      {/* Rückansicht */}
      <svg viewBox="0 0 140 230" className="w-[110px] flex-shrink-0" role="img" aria-label="Rückansicht der Zielmuskulatur">
        <g strokeWidth="1.5">
          <circle cx="70" cy="19" r="12" {...BASE} />
          <path d="M56 34 L70 30 L84 34 L78 62 L70 66 L62 62 Z" {...c(true, 'traps')} />
          <path d="M46 38 Q70 33 94 38 L90 48 H50 Z" {...c(false, 'traps', 'rear_delts')} />
          <path d="M45 48 Q40 62 46 90 L60 94 Q56 66 56 48 Z" {...c(false, 'lats')} />
          <path d="M95 48 Q100 62 94 90 L80 94 Q84 66 84 48 Z" {...c(false, 'lats')} />
          <path d="M60 68 L70 72 L80 68 L78 96 L70 100 L62 96 Z" {...c(true, 'lower_back')} />
          <ellipse cx="35" cy="51" rx="9" ry="11" {...c(false, 'rear_delts', 'shoulders_side')} />
          <ellipse cx="105" cy="51" rx="9" ry="11" {...c(false, 'rear_delts', 'shoulders_side')} />
          <path d="M28 61 Q26 76 30 92 L41 92 Q43 76 41 61 Z" {...c(false, 'triceps')} />
          <path d="M112 61 Q114 76 110 92 L99 92 Q97 76 99 61 Z" {...c(false, 'triceps')} />
          <path d="M27 95 Q25 108 28 122 L37 122 Q39 108 37 95 Z" {...c(false, 'forearms')} />
          <path d="M113 95 Q115 108 112 122 L103 122 Q101 108 103 95 Z" {...c(false, 'forearms')} />
          <path d="M50 100 Q48 112 52 120 L66 122 Q68 110 66 101 Z" {...c(false, 'glutes')} />
          <path d="M90 100 Q92 112 88 120 L74 122 Q72 110 74 101 Z" {...c(false, 'glutes')} />
          <path d="M49 122 Q45 145 50 166 L60 167 Q62 142 59 123 Z" {...c(false, 'hamstrings')} />
          <path d="M91 122 Q95 145 90 166 L80 167 Q78 142 81 123 Z" {...c(false, 'hamstrings')} />
          <path d="M62 124 Q64 145 63 165 L69 165 Q70 145 68 125 Z" {...c(false, 'hamstrings')} />
          <path d="M78 124 Q76 145 77 165 L71 165 Q70 145 72 125 Z" {...c(false, 'hamstrings')} />
          <path d="M50 176 Q46 196 52 212 L62 212 Q65 194 61 176 Z" {...c(false, 'calves')} />
          <path d="M90 176 Q94 196 88 212 L78 212 Q75 194 79 176 Z" {...c(false, 'calves')} />
          <ellipse cx="56" cy="188" rx="4.5" ry="10" {...c(true, 'calves')} />
          <ellipse cx="84" cy="188" rx="4.5" ry="10" {...c(true, 'calves')} />
        </g>
      </svg>
    </div>
  )
}
