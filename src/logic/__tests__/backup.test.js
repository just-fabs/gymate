import { describe, it, expect } from 'vitest'
import { daysSince, backupOverdue } from '../backup'

describe('backup helpers', () => {
  it('daysSince null wenn kein Timestamp', () => {
    expect(daysSince(null)).toBeNull()
    expect(daysSince(undefined)).toBeNull()
  })
  it('daysSince zählt ganze Tage', () => {
    const now = Date.now()
    expect(daysSince(now)).toBe(0)
    expect(daysSince(now - 2 * 86400000)).toBe(2)
  })
  it('backupOverdue: false ohne abgeschlossene Einheiten', () => {
    expect(backupOverdue(null, 0)).toBe(false)
  })
  it('backupOverdue: nie gesichert + Einheiten → overdue', () => {
    expect(backupOverdue(null, 3)).toBe(true)
  })
  it('backupOverdue: frisch (heute) → nicht overdue', () => {
    expect(backupOverdue(Date.now(), 3)).toBe(false)
  })
  it('backupOverdue: älter als 7 Tage → overdue', () => {
    expect(backupOverdue(Date.now() - 10 * 86400000, 3)).toBe(true)
  })
})