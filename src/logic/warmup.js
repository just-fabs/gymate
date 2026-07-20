import { calcPlatesPerSide } from './plateCalculator'

/**
 * Berechnet die 5 Aufwärmsätze für eine Übung.
 *
 * @param {number} workingWeight  - Arbeitsgewicht (kg, Gesamtgewicht)
 * @param {number} barbellWeight  - Stangengewicht (kg)
 * @param {number} rounding       - Rundungsschritt (z.B. 2.5)
 * @param {Object} plateCounts    - Verfügbare Scheiben
 * @param {string} equipment      - 'barbell'/'ezbar' (mit Scheiben) oder 'dumbbell'/'cable'/... (ohne)
 * @returns {Array} Aufwärmsätze
 */
export function calcWarmupSets(workingWeight, barbellWeight, rounding, plateCounts, equipment = 'barbell') {
  function rounded(w) {
    return Math.round(w / rounding) * rounding
  }
  // Nur Lang-/SZ-Stange haben eine feste Leergewicht-Referenz und werden mit Scheiben beladen.
  const plated = equipment === 'barbell' || equipment === 'ezbar'

  // Ohne Stange gibt es kein "Nur Stange" — Satz 1 startet leicht prozentual
  // statt am Stangengewicht (Kurzhantel, Kabel, Maschine, Körpergewicht).
  const sets = !plated
    ? [
        { label: 'Satz 1', description: 'Leichtes Aufwärmen', weight: rounded(workingWeight * 0.4), reps: 8, repsLabel: '× 8' },
        { label: 'Satz 2', description: '50%', weight: rounded(workingWeight * 0.5), reps: 6, repsLabel: '× 6' },
        { label: 'Satz 3', description: '80%', weight: rounded(workingWeight * 0.8), reps: 3, repsLabel: '× 3' },
        { label: 'Satz 4', description: '90%', weight: rounded(workingWeight * 0.9), reps: 1, repsLabel: '× 1' },
        { label: 'Satz 5', description: '110%', weight: rounded(workingWeight * 1.1), reps: 1, repsLabel: '× 1' },
      ]
    : [
        { label: 'Satz 1', description: 'Nur Stange', weight: barbellWeight, reps: null, repsLabel: 'frei' },
        { label: 'Satz 2', description: '50%', weight: Math.max(barbellWeight, rounded(workingWeight * 0.5)), reps: 6, repsLabel: '× 6' },
        { label: 'Satz 3', description: '80%', weight: Math.max(barbellWeight, rounded(workingWeight * 0.8)), reps: 3, repsLabel: '× 3' },
        { label: 'Satz 4', description: '90%', weight: Math.max(barbellWeight, rounded(workingWeight * 0.9)), reps: 1, repsLabel: '× 1' },
        { label: 'Satz 5', description: '110%', weight: rounded(workingWeight * 1.1), reps: 1, repsLabel: '× 1' },
      ]

  // Scheiben nur für Stangen-Übungen berechnen — sonst kein Stangengewicht-Abzug
  return sets.map(s => ({
    ...s,
    plates: plated ? calcPlatesPerSide(s.weight, barbellWeight, plateCounts) : null,
  }))
}
