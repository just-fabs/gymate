export const PROGRAMS = ['sbs', 'ppl']

export const PROGRAM_LABELS = {
  sbs: 'SBS Linear Progression',
  ppl: 'Push / Pull / Legs'
}

const DAY_NAMES = {
  sbs: { 1: 'Tag A', 2: 'Tag B', 3: 'Tag C' },
  ppl: { 1: 'Push', 2: 'Pull', 3: 'Legs' }
}

/** Anzeigename eines Trainingstags im jeweiligen Programm. */
export function dayName(day, program = 'sbs') {
  return DAY_NAMES[program]?.[day] ?? `Tag ${day}`
}
