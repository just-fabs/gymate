import { calcPlatesPerSide } from './plateCalculator'

/**
 * Berechnet die 5 Aufwärmsätze für eine Übung.
 *
 * @param {number} workingWeight  - Arbeitsgewicht (kg)
 * @param {number} barbellWeight  - Stangengewicht (kg)
 * @param {number} rounding       - Rundungsschritt (z.B. 2.5)
 * @param {Object} plateCounts    - Verfügbare Scheiben
 * @returns {Array} Aufwärmsätze
 */
export function calcWarmupSets(workingWeight, barbellWeight, rounding, plateCounts) {
  function rounded(w) {
    return Math.round(w / rounding) * rounding
  }

  const sets = [
    {
      label: 'Satz 1',
      description: 'Nur Stange',
      weight: barbellWeight,
      reps: null,          // freie Wiederholungen
      repsLabel: 'frei',
    },
    {
      label: 'Satz 2',
      description: '50%',
      weight: Math.max(barbellWeight, rounded(workingWeight * 0.5)),
      reps: 6,
      repsLabel: '× 6',
    },
    {
      label: 'Satz 3',
      description: '80%',
      weight: Math.max(barbellWeight, rounded(workingWeight * 0.8)),
      reps: 3,
      repsLabel: '× 3',
    },
    {
      label: 'Satz 4',
      description: '90%',
      weight: Math.max(barbellWeight, rounded(workingWeight * 0.9)),
      reps: 1,
      repsLabel: '× 1',
    },
    {
      label: 'Satz 5',
      description: '110%',
      weight: rounded(workingWeight * 1.1),
      reps: 1,
      repsLabel: '× 1',
    },
  ]

  // Scheiben für jeden Satz berechnen
  return sets.map(s => ({
    ...s,
    plates: calcPlatesPerSide(s.weight, barbellWeight, plateCounts),
  }))
}
