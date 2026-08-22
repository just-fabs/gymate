import { describe, it, expect } from 'vitest'
import { calcE1RM, sessionE1RM, collectPRs, countPRs, latestE1RM, weeklyE1RMGain, strengthGainPct } from '../e1rm'

describe('calcE1RM', () => {
  it('Epley-Standard: 100x5 => 116.7', () => {
    expect(calcE1RM(100, 5)).toBeCloseTo(116.7, 1)
  })
  it('reps<=1 liefert gerundetes Gewicht (kein 1RM-Bonus)', () => {
    expect(calcE1RM(120, 1, 0)).toBe(120)
  })
  it('RIR erhöht die effektiven Reps', () => {
    // 100x5 mit RIR 2 => effReps 7 => 100*(1+7/30)
    expect(calcE1RM(100, 5, 2)).toBeCloseTo(123.3, 1)
  })
  it('RIR negativ wird geklemmt (0)', () => {
    expect(calcE1RM(100, 5, -3)).toBe(calcE1RM(100, 5, 0))
  })
  it('null wenn Gewicht oder Reps fehlen', () => {
    expect(calcE1RM(0, 5)).toBeNull()
    expect(calcE1RM(100, 0)).toBeNull()
  })
})

describe('sessionE1RM', () => {
  it('null wenn Felder fehlen', () => {
    expect(sessionE1RM({ setsCompleted: null, rirOnLastSet: null })).toBeNull()
    expect(sessionE1RM({ weight: 100, setsCompleted: 3, rirOnLastSet: null })).toBeNull()
  })
  it('bei vollständigem Eintrag berechnet', () => {
    const v = sessionE1RM({ weight: 100, repsPerSet: 5, setsCompleted: 3, rirOnLastSet: 1 })
    expect(v).not.toBeNull()
  })
})

describe('collectPRs / countPRs / latestE1RM / weeklyGain / strengthGain', () => {
  const base = (id, week, day, weight, rir) => ({
    id: `${id}-${week}-${day}`, week, day, completed: true,
    exercises: [{ exerciseId: id, weight, repsPerSet: 5, setsCompleted: 3, rirOnLastSet: rir }],
  })
  const s1 = base('squat', 1, 1, 100, 1)   // e1RM ~116.7
  const s2 = base('squat', 2, 1, 100, 3)   // e1RM ~130 (höher)
  const s3 = base('squat', 3, 1, 110, 1)   // ~128.3

  it('collectPRs findet neuen Rekord', () => {
    const prs = collectPRs([s1, s2], s2)
    expect(prs['squat']).toBeDefined()
  })
  it('first session ist kein Rekord', () => {
    expect(collectPRs([s1], s1)['squat']).toBeUndefined()
  })
  it('countPRs zählt Rekord-Ereignisse', () => {
    const c = countPRs([s1, s2, s3])
    // s1=Setzt Basis. s2: e1RM(100,5,RIR3)=effReps8 =>100*(1+8/30)=126.7 >116.7 → +1.
    // s3: e1RM(110,5,RIR1)=effReps6→132 >126.7 → +1. Erwartung 2.
    expect(c).toBe(2)
  })
  it('latestE1RM liefert jüngsten Wert', () => {
    const lat = latestE1RM([s1, s2], 'squat')
    expect(lat).toBeCloseTo(sessionE1RM(s2.exercises[0]), 1)
  })
  it('weeklyE1RMGain pro Woche', () => {
    const g = weeklyE1RMGain([s1, s2], 'squat')
    expect(g).toBeCloseTo((sessionE1RM(s2.exercises[0]) - sessionE1RM(s1.exercises[0])) / 1, 1)
  })
  it('strengthGainPct ohne main type ignoriert', () => {
    const ex = { squat: { type: 'accessory' } }
    expect(strengthGainPct([s1, s2], ex)).toBeNull()
  })
})