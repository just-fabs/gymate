import { describe, it, expect } from 'vitest'
import { dayName, PROGRAMS, PROGRAM_LABELS, pplScheme, countPPLIn, sessionTargets } from '../program'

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
  it('alle Programme + deutsche Labels', () => {
    expect(PROGRAMS).toEqual(['sbs', 'ppl', 'gk'])
    expect(PROGRAM_LABELS.sbs).toContain('SBS')
    expect(PROGRAM_LABELS.ppl).toContain('Push')
  })
})

describe('pplScheme — 5×3 (Volumen) ↔ 3×3 (Intensität)', () => {
  const main = { type: 'main', intensity: 0.875 }
  const variation = { type: 'variation', intensity: 0.75 }

  it('gerade Einheit = Volumen: 5 Sätze, Intensität ×0,94', () => {
    expect(pplScheme(0, main, 'ppl')).toEqual({ setGoal: 5, intensity: 0.82 })
  })
  it('ungerade Einheit = Intensität: 3 Sätze, volle Intensität', () => {
    expect(pplScheme(1, main, 'ppl')).toEqual({ setGoal: 3, intensity: 0.875 })
  })
  it('Parität wechselt über die Einheiten hinweg', () => {
    expect([0, 1, 2, 3].map(n => pplScheme(n, main, 'ppl').setGoal)).toEqual([5, 3, 5, 3])
  })
  it('Volumen-Intensität ist niedriger als die Intensitäts-Einheit', () => {
    expect(pplScheme(0, main, 'ppl').intensity).toBeLessThan(pplScheme(1, main, 'ppl').intensity)
  })
  it('SBS bleibt unberührt', () => {
    expect(pplScheme(0, main, 'sbs')).toBeNull()
    expect(pplScheme(0, main)).toBeNull()
  })
  it('nur Haupthebungen — Variation/Accessory unverändert', () => {
    expect(pplScheme(0, variation, 'ppl')).toBeNull()
    expect(pplScheme(0, { type: 'accessory', intensity: 1 }, 'ppl')).toBeNull()
  })
  it('fehlender Zähler zählt als erste (Volumen-)Einheit', () => {
    expect(pplScheme(undefined, main, 'ppl').setGoal).toBe(5)
  })
})

describe('countPPLIn — Zähler zählt Einheiten, nicht Wochen', () => {
  const logs = [
    { completed: true,  program: 'ppl', exercises: [{ exerciseId: 'squat' }] },
    { completed: true,  program: 'ppl', exercises: [{ exerciseId: 'squat' }] },
    { completed: false, program: 'ppl', exercises: [{ exerciseId: 'squat' }] }, // offen
    { completed: true,  program: 'sbs', exercises: [{ exerciseId: 'squat' }] }, // anderes Programm
    { completed: true,                  exercises: [{ exerciseId: 'squat' }] }, // Alt-Log = sbs
    { completed: true,  program: 'ppl', exercises: [{ exerciseId: 'bench_press' }] },
  ]
  it('zählt nur abgeschlossene PPL-Logs mit dieser Übung', () => {
    expect(countPPLIn(logs, 'squat')).toBe(2)
    expect(countPPLIn(logs, 'bench_press')).toBe(1)
    expect(countPPLIn(logs, 'deadlift')).toBe(0)
  })
  it('verträgt Logs ohne exercises-Array', () => {
    expect(countPPLIn([{ completed: true, program: 'ppl' }], 'squat')).toBe(0)
  })
})
// Regression: das Schema einer laufenden Übung darf sich nicht ändern, während
// man sie macht. Gemeldet als "im Plan 3×3, in der Einheit plötzlich 5×3".
describe('sessionTargets — Soll-Werte sind eingefroren', () => {
  const squat = { id: 'squat', type: 'main', setGoal: 3, repsPerSet: 3 }

  it('nimmt die Werte aus dem Log, nicht aus der Übung', () => {
    const exLog = { exerciseId: 'squat', setGoal: 5, repsPerSet: 3 }
    expect(sessionTargets(exLog, squat)).toEqual({ setGoal: 5, repsPerSet: 3 })
  })

  it('bleibt stabil, auch wenn die Historie mitten in der Einheit wächst', () => {
    const exLog = { exerciseId: 'squat', setGoal: 5, repsPerSet: 3 }
    const before = sessionTargets(exLog, squat)
    // Nachgetragene/abgeschlossene Einheit kippt die Parität für die NÄCHSTE Einheit …
    const logs = [{ completed: true, program: 'ppl', exercises: [{ exerciseId: 'squat' }] }]
    expect(pplScheme(countPPLIn(logs, 'squat'), squat, 'ppl').setGoal).toBe(3)
    // … der laufende Log behält seine 5 Sätze.
    expect(sessionTargets(exLog, squat)).toEqual(before)
  })

  it('Alt-Logs ohne setGoal/repsPerSet fallen auf die Übung zurück', () => {
    expect(sessionTargets({ exerciseId: 'squat' }, squat)).toEqual({ setGoal: 3, repsPerSet: 3 })
  })
})
