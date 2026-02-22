// Alle möglichen Scheibengrößen, absteigend sortiert
export const PLATE_SIZES = [25, 20, 15, 10, 5, 2.5, 1.25]

// Standard-Farbschema (klassische Gym-Farben)
export const PLATE_COLORS = {
  25:   { bg: '#dc2626', text: '#fff', label: '25' },
  20:   { bg: '#2563eb', text: '#fff', label: '20' },
  15:   { bg: '#ca8a04', text: '#fff', label: '15' },
  10:   { bg: '#16a34a', text: '#fff', label: '10' },
  5:    { bg: '#e2e8f0', text: '#1e293b', label: '5'  },
  2.5:  { bg: '#dc2626', text: '#fff', label: '2.5' },
  1.25: { bg: '#94a3b8', text: '#1e293b', label: '1.25' },
}

// Standard-Plattenanzahl für den Seed
export const DEFAULT_PLATE_COUNTS = {
  25: 2, 20: 2, 15: 2, 10: 2, 5: 4, 2.5: 6, 1.25: 6
}

/**
 * Berechnet die Scheibenverteilung pro Seite.
 *
 * @param {number} targetWeight  - Gesamtgewicht inkl. Stange (kg)
 * @param {number} barbellWeight - Stangengewicht (kg), z.B. 20
 * @param {Object} plateCounts   - { 25: 2, 20: 2, ... } — Gesamtanzahl Scheiben (beide Seiten)
 * @returns {{ plates: Array, perSide: number, remainder: number, possible: boolean }}
 */
export function calcPlatesPerSide(targetWeight, barbellWeight, plateCounts) {
  const perSide = Math.round(((targetWeight - barbellWeight) / 2) * 1000) / 1000

  if (perSide < 0) {
    return { plates: [], perSide, remainder: perSide, possible: false, error: 'Gewicht unter Stangengewicht' }
  }
  if (perSide === 0) {
    return { plates: [], perSide: 0, remainder: 0, possible: true }
  }

  // Pro Seite verfügbare Scheiben = floor(Gesamtanzahl / 2)
  const availablePerSide = {}
  PLATE_SIZES.forEach(size => {
    availablePerSide[size] = Math.floor((plateCounts[size] ?? 0) / 2)
  })

  let remaining = perSide
  const result = []

  for (const size of PLATE_SIZES) {
    if (remaining < 0.001) break
    const maxFit = Math.floor((remaining + 0.001) / size)  // +epsilon für Floating-Point
    const maxAvail = availablePerSide[size]
    const use = Math.min(maxFit, maxAvail)
    if (use > 0) {
      result.push({ size, count: use })
      remaining = Math.round((remaining - use * size) * 1000) / 1000
    }
  }

  return {
    plates: result,
    perSide,
    remainder: Math.round(remaining * 1000) / 1000,
    possible: remaining < 0.01,
  }
}

/**
 * Baut die flache Liste aller Scheiben pro Seite auf (für die visuelle Darstellung).
 * Gibt sie in der Reihenfolge zurück, wie sie auf die Stange kommen (außen → innen).
 */
export function platesToList(plates) {
  const list = []
  for (const { size, count } of plates) {
    for (let i = 0; i < count; i++) list.push(size)
  }
  return list
}
