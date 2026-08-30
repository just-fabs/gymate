import { describe, it, expect } from 'vitest'
import { dayName, PROGRAMS, PROGRAM_LABELS } from '../program'

describe('dayName — Programm-Tagesnamen', () => {
  it('ppl: Push/Pull/Legs', () => {
    expect(dayName(1, 'ppl')).toBe('Push')
    expect(dayName(2, 'ppl')).toBe('Pull')
    expect(dayName(3, 'ppl')).toBe('Legs')
  })
  it('sbs: Tag A/B/C', () => {
    expect(dayName(1, 'sbs')).toBe('Tag A')
    expect(dayName(2, 'sbs')).toBe('Tag B')
  })
  it('ohne program-Argument → SBS (Backward-Compat für Logs ohne program)', () => {
    expect(dayName(2)).toBe('Tag B')
  })
  it('Tag außerhalb des Plans → kein Crash, Fallback "Tag N"', () => {
    expect(dayName(4, 'ppl')).toBe('Tag 4')
  })
  it('unbekanntes Programm fällt auf "Tag N"', () => {
    expect(dayName(1, 'xyz')).toBe('Tag 1')
  })
})

describe('PROGRAMS / PROGRAM_LABELS', () => {
  it('beide Programme + deutsche Labels', () => {
    expect(PROGRAMS).toEqual(['sbs', 'ppl'])
    expect(PROGRAM_LABELS.sbs).toContain('SBS')
    expect(PROGRAM_LABELS.ppl).toContain('Push')
  })
})