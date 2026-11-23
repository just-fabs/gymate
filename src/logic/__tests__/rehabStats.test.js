import { describe, it, expect } from 'vitest'
import {
  rehabDay, addDays, weekdayIndex, dayStatus, series, showZeroSeries, weekDots, todayLog,
  qualifyingStreak, rotationSuggestion, nextRotationHold,
} from '../rehabStats'

const log = (date, status = 'done', pain = 2, extra = false) =>
  ({ block: 'daily', date, status, painDuring: pain, items: [], ...(extra ? { extra: true } : {}) })

// 2026-11-26 ist ein Donnerstag
const THU = '2026-11-26'

describe('Tageswechsel 04:00', () => {
  const at = (h, min, d = 26) => new Date(2026, 10, d, h, min).getTime()
  it('03:59 zählt noch zum Vortag, 04:00 zum neuen Tag', () => {
    expect(rehabDay(at(3, 59))).toBe('2026-11-25')
    expect(rehabDay(at(4, 0))).toBe('2026-11-26')
    expect(rehabDay(at(23, 59))).toBe('2026-11-26')
    expect(rehabDay(at(0, 30))).toBe('2026-11-25')
  })
  it('Monatswechsel und Datumsrechnung', () => {
    expect(rehabDay(new Date(2026, 11, 1, 2, 0).getTime())).toBe('2026-11-30')
    expect(addDays('2026-11-30', 1)).toBe('2026-12-01')
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2026-03-29', 1)).toBe('2026-03-30') // Zeitumstellung
    expect(weekdayIndex(THU)).toBe(3)
  })
})

describe('Serie', () => {
  it('voll: aufeinanderfolgende erledigte Tage, heute eingerechnet', () => {
    const logs = ['2026-11-24', '2026-11-25', THU].map(d => log(d))
    expect(series(logs, THU)).toBe(3)
  })
  it('heute noch offen bricht die Serie nicht (zählt ab gestern)', () => {
    const logs = ['2026-11-24', '2026-11-25'].map(d => log(d))
    expect(series(logs, THU)).toBe(2)
  })
  it('Lücke bricht die Serie', () => {
    const logs = ['2026-11-22', '2026-11-24', '2026-11-25', THU].map(d => log(d))
    expect(series(logs, THU)).toBe(3)
    expect(series([log('2026-11-23'), log(THU)], THU)).toBe(1)
  })
  it('„teilweise“ bricht die Serie (Kern nicht komplett)', () => {
    const logs = [log('2026-11-24'), log('2026-11-25', 'partial'), log(THU)]
    expect(series(logs, THU)).toBe(1)
    expect(series([log('2026-11-24'), log('2026-11-25', 'partial')], THU)).toBe(0)
  })
  it('„Nochmal“-Durchlauf zählt nicht doppelt und nicht als eigener Tag', () => {
    const logs = [log(THU), log(THU, 'done', 2, true), log(addDays(THU, -1), 'done', 2, true)]
    expect(series(logs, THU)).toBe(1)
  })
  it('Tageswechsel 04:00: Lauf um 03:00 gehört zum Vortag → Serie am Morgen bleibt', () => {
    const lateNight = new Date(2026, 10, 26, 3, 0).getTime() // zählt als 25.
    const logs = [log('2026-11-24'), log(rehabDay(lateNight))]
    expect(rehabDay(lateNight)).toBe('2026-11-25')
    expect(series(logs, rehabDay(new Date(2026, 10, 26, 3, 30).getTime()))).toBe(2) // noch „25.“, heute erledigt
    expect(series(logs, rehabDay(new Date(2026, 10, 26, 10, 0).getTime()))).toBe(2) // 26. offen → ab gestern
  })
  it('„Serie 0 Tage“ nur nach einem Ausfall, nie am ersten Tag', () => {
    expect(showZeroSeries([], THU)).toBe(false)
    expect(showZeroSeries([log('2026-11-22')], THU)).toBe(true) // gestern (25.) fehlt
    expect(showZeroSeries([log('2026-11-25')], THU)).toBe(false) // Serie 1
  })
})

describe('Wochenpunkte Mo–So', () => {
  it('Zustände und aria-label', () => {
    const logs = [log('2026-11-23'), log('2026-11-24', 'partial')]
    const dots = weekDots(logs, THU, '2026-11-22')
    expect(dots.map(d => d.letter)).toEqual(['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'])
    expect(dots.map(d => d.state)).toEqual(['done', 'partial', 'missed', 'today', 'future', 'future', 'future'])
    expect(dots[1].aria).toBe('Di: teilweise')
    expect(dots[3].isToday).toBe(true)
    expect(dots[3].aria).toBe('Do: heute offen')
  })
  it('Tage vor Reha-Beginn bleiben ohne Punkt (nicht „nicht gemacht“)', () => {
    const dots = weekDots([], THU, '2026-11-25')
    // Start Mi 25.: Mo/Di ohne Punkt, der Starttag selbst zählt (hier: nicht gemacht)
    expect(dots.map(d => d.state)).toEqual(['before', 'before', 'missed', 'today', 'future', 'future', 'future'])
    expect(weekDots([], THU, '2026-11-22')[0].state).toBe('missed')
  })
  it('Woche wechselt am Montag um 04:00 (So 23:00 und Mo 03:00 liegen in derselben Woche)', () => {
    const sun = rehabDay(new Date(2026, 10, 29, 23, 0).getTime())
    const monEarly = rehabDay(new Date(2026, 10, 30, 3, 0).getTime())
    const monLater = rehabDay(new Date(2026, 10, 30, 5, 0).getTime())
    expect(weekDots([], sun)[6].isToday).toBe(true)
    expect(weekDots([], monEarly)[6].isToday).toBe(true)
    expect(weekDots([], monLater)[0].isToday).toBe(true)
  })
  it('todayLog: erledigt bevorzugt', () => {
    const l = [log(THU, 'partial'), log(THU, 'done', 1)]
    expect(todayLog(l, THU).status).toBe('done')
    expect(dayStatus([log(THU, 'partial')], THU)).toBe('partial')
    expect(todayLog([], THU)).toBeNull()
  })
})

describe('Steigerung Rotation (+5 s nach 3 Tagen in Folge, Schmerz ≤ 3, Deckel 30 s)', () => {
  const days = (...n) => n.map(d => `2026-11-${d}`)

  it('nach 3 Tagen in Folge mit komplettem Kern und Schmerz ≤ 3: Vorschlag +5 s', () => {
    const logs = days(22, 23, 24).map(d => log(d, 'done', 3))
    expect(rotationSuggestion(logs, 10)).toEqual({ from: 10, to: 15, days: 3 })
  })
  it('nach 2 Tagen noch nicht', () => {
    expect(rotationSuggestion(days(23, 24).map(d => log(d)), 10)).toBeNull()
  })
  it('Schmerz 4 am letzten Tag beendet die Kette', () => {
    const logs = [log('2026-11-22'), log('2026-11-23'), log('2026-11-24', 'done', 4)]
    expect(qualifyingStreak(logs)).toBe(0)
    expect(rotationSuggestion(logs, 10)).toBeNull()
  })
  it('Schmerz-Spitze in der Mitte: nur die Tage danach zählen', () => {
    const logs = [log('2026-11-21'), log('2026-11-22', 'done', 5), log('2026-11-23'), log('2026-11-24')]
    expect(qualifyingStreak(logs)).toBe(2)
  })
  it('Lücke (Tag ohne Block) unterbricht „in Folge“', () => {
    expect(qualifyingStreak(days(21, 23, 24).map(d => log(d)))).toBe(2)
  })
  it('teilweise oder ohne Schmerzwert qualifiziert nicht', () => {
    expect(qualifyingStreak([log('2026-11-22'), log('2026-11-23'), log('2026-11-24', 'partial')])).toBe(0)
    expect(qualifyingStreak([log('2026-11-22'), log('2026-11-23'), log('2026-11-24', 'done', null)])).toBe(0)
  })
  it('nachträglich geänderter Schmerzwert wirkt sofort (berechnet, nicht gespeichert)', () => {
    const logs = days(22, 23, 24).map(d => log(d, 'done', 2))
    expect(rotationSuggestion(logs, 10)).not.toBeNull()
    logs[2].painDuring = 6
    expect(rotationSuggestion(logs, 10)).toBeNull()
  })
  it('Deckel: bei 30 s kein Vorschlag mehr; 25 s → genau 30, nie darüber', () => {
    const logs = days(22, 23, 24).map(d => log(d))
    expect(rotationSuggestion(logs, 30)).toBeNull()
    expect(rotationSuggestion(logs, 25)).toEqual({ from: 25, to: 30, days: 3 })
    expect(nextRotationHold(28)).toBe(30)
    expect(nextRotationHold(30)).toBe(30)
    expect(nextRotationHold(10)).toBe(15)
  })
  it('nach einer Steigerung beginnt die Kette neu (raisedOn: nur spätere Tage zählen)', () => {
    const logs = days(22, 23, 24, 25).map(d => log(d))
    expect(rotationSuggestion(logs, 15, { raisedOn: '2026-11-24' })).toBeNull()
    expect(qualifyingStreak(logs, 3, '2026-11-24')).toBe(1)
    const more = [...logs, log('2026-11-26'), log('2026-11-27')]
    expect(rotationSuggestion(more, 15, { raisedOn: '2026-11-24' })).toEqual({ from: 15, to: 20, days: 3 })
  })
  it('„Nochmal“-Durchläufe zählen nicht', () => {
    const logs = [log('2026-11-22'), log('2026-11-23'), log('2026-11-23', 'done', 1, true), log('2026-11-24', 'done', 9, true)]
    expect(qualifyingStreak(logs)).toBe(2)
  })
})
