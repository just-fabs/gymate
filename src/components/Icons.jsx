import React from 'react'

function Svg({ size = 16, className = '', filled = false, strokeWidth = 1.8, children }) {
  return (
    <svg
      width={size} height={size} viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke={filled ? 'none' : 'currentColor'}
      strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round"
      className={`inline-block flex-shrink-0 align-[-0.125em] ${className}`}
      aria-hidden="true"
    >
      {children}
    </svg>
  )
}

export const IconCheck = p => <Svg {...p}><path d="M20 6 9 17l-5-5" /></Svg>
export const IconCheckCircle = p => <Svg {...p}><circle cx="12" cy="12" r="10" /><path d="m9 12 2 2 4-4" /></Svg>
export const IconCircle = p => <Svg {...p}><circle cx="12" cy="12" r="10" /></Svg>
export const IconX = p => <Svg {...p}><path d="M18 6 6 18" /><path d="m6 6 12 12" /></Svg>
export const IconPlay = p => <Svg {...p} filled><path d="M6 4.5v15a.5.5 0 0 0 .75.43l13-7.5a.5.5 0 0 0 0-.86l-13-7.5A.5.5 0 0 0 6 4.5Z" /></Svg>
export const IconPause = p => <Svg {...p} filled><rect x="5" y="4" width="5" height="16" rx="1" /><rect x="14" y="4" width="5" height="16" rx="1" /></Svg>
export const IconStop = p => <Svg {...p} filled><rect x="5" y="5" width="14" height="14" rx="2" /></Svg>
export const IconSkip = p => <Svg {...p} filled><path d="M5 5.5v13a.5.5 0 0 0 .77.42l10-6.5a.5.5 0 0 0 0-.84l-10-6.5A.5.5 0 0 0 5 5.5Z" /><rect x="17" y="5" width="2.5" height="14" rx="1" /></Svg>
export const IconTrash = p => <Svg {...p}><path d="M3 6h18" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" /><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /></Svg>
export const IconDots = p => <Svg {...p} filled><circle cx="12" cy="5" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="12" cy="19" r="1.8" /></Svg>
export const IconChevronDown = p => <Svg {...p}><path d="m6 9 6 6 6-6" /></Svg>
export const IconChevronUp = p => <Svg {...p}><path d="m18 15-6-6-6 6" /></Svg>
export const IconChevronLeft = p => <Svg {...p}><path d="m15 18-6-6 6-6" /></Svg>
export const IconChevronRight = p => <Svg {...p}><path d="m9 18 6-6-6-6" /></Svg>
export const IconHome = p => <Svg {...p}><path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><path d="M9 22V12h6v10" /></Svg>
export const IconBarbell = p => <Svg {...p}><path d="M2 12h3" /><path d="M19 12h3" /><rect x="5" y="6.5" width="3" height="11" rx="1" /><rect x="16" y="6.5" width="3" height="11" rx="1" /><path d="M8 12h8" /></Svg>
export const IconDumbbell = p => <Svg {...p}><path d="M2 12h2" /><path d="M20 12h2" /><rect x="4" y="8" width="4" height="8" rx="1.5" /><rect x="16" y="8" width="4" height="8" rx="1.5" /><path d="M9 12h6" /></Svg>
export const IconChart = p => <Svg {...p}><path d="M3 3v16a2 2 0 0 0 2 2h16" /><path d="m19 9-5 5-4-4-3 3" /></Svg>
export const IconSettings = p => <Svg {...p}><path d="M21 4h-7" /><path d="M10 4H3" /><path d="M21 12h-9" /><path d="M8 12H3" /><path d="M21 20h-5" /><path d="M12 20H3" /><path d="M14 2v4" /><path d="M8 10v4" /><path d="M16 18v4" /></Svg>
export const IconTrophy = p => <Svg {...p}><path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" /><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" /><path d="M4 22h16" /><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" /><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" /><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" /></Svg>
export const IconStar = p => <Svg {...p} filled><path d="M12 2l3.09 6.26L22 9.27l-5 4.87L18.18 21 12 17.77 5.82 21 7 14.14l-5-4.87 6.91-1.01z" /></Svg>
export const IconTrendUp = p => <Svg {...p}><path d="m22 7-8.5 8.5-5-5L2 17" /><path d="M16 7h6v6" /></Svg>
export const IconTrendDown = p => <Svg {...p}><path d="m22 17-8.5-8.5-5 5L2 7" /><path d="M16 17h6v-6" /></Svg>
export const IconClock = p => <Svg {...p}><circle cx="12" cy="12" r="10" /><path d="M12 6v6l4 2" /></Svg>
export const IconSwap = p => <Svg {...p}><path d="m8 3-4 4 4 4" /><path d="M4 7h16" /><path d="m16 21 4-4-4-4" /><path d="M20 17H4" /></Svg>
export const IconEdit = p => <Svg {...p}><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" /></Svg>
export const IconFlame = p => <Svg {...p}><path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z" /></Svg>
export const IconCalendar = p => <Svg {...p}><rect x="3" y="4" width="18" height="18" rx="2" /><path d="M16 2v4" /><path d="M8 2v4" /><path d="M3 10h18" /></Svg>
export const IconList = p => <Svg {...p}><path d="M8 6h13" /><path d="M8 12h13" /><path d="M8 18h13" /><path d="M3 6h.01" /><path d="M3 12h.01" /><path d="M3 18h.01" /></Svg>
export const IconAlert = p => <Svg {...p}><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" /><path d="M12 9v4" /><path d="M12 17h.01" /></Svg>
export const IconInfo = p => <Svg {...p}><circle cx="12" cy="12" r="10" /><path d="M12 16v-4" /><path d="M12 8h.01" /></Svg>
export const IconRun = p => <Svg {...p}><circle cx="14" cy="4" r="2" /><path d="m10 22 2.5-5" /><path d="m17 22-3-6-4-3 1.5-6" /><path d="m7 12 2.5-5 4 1 3 3 3 .5" /></Svg>
export const IconDownload = p => <Svg {...p}><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><path d="m7 10 5 5 5-5" /><path d="M12 15V3" /></Svg>
export const IconUpload = p => <Svg {...p}><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><path d="m17 8-5-5-5 5" /><path d="M12 3v12" /></Svg>

export const IconLock = p => <Svg {...p}><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></Svg>
export const IconHand = p => <Svg {...p}><path d="M18 11V6a2 2 0 0 0-4 0" /><path d="M14 10V4a2 2 0 0 0-4 0v2" /><path d="M10 10.5V6a2 2 0 0 0-4 0v8" /><path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15" /></Svg>
