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
/**
 * Backtracking-Solver: sucht eine exakte Scheiben-Kombination pro Seite.
 * Reiner Greedy (siehe calcPlatesPerSide) scheitert z.B. bei Inventar {20:1,15:2}
 * und Ziel 30/kg Seite: Greedy nimmt 20, Rest 10 bleibt liegen, obwohl 15+15 passt.
 * Bevorzugt große Scheiben, aber findet auch nicht-greedy Kombinationen.
 * @returns {Array<{size,count}>|null} exakte Lösung oder null wenn unmöglich
 */
function solveExact(remaining, idx, avail) {
  if (Math.abs(remaining) < 0.005) return []
  if (idx >= PLATE_SIZES.length) return null
  const size = PLATE_SIZES[idx]
  const maxCount = avail[size] ?? 0
  // von der größten plausiblen Anzahl absteigend probieren (bevorzugt große Scheiben)
  const maxFit = Math.floor((remaining + 0.001) / size)
  for (let c = Math.min(maxCount, maxFit); c >= 0; c--) {
    const rest = Math.round((remaining - c * size) * 1000) / 1000
    if (rest < -0.0001) continue
    const sub = solveExact(rest, idx + 1, avail)
    if (sub) {
      if (c > 0) return [{ size, count: c }].concat(sub)
      return sub
    }
  }
  return null
}

function availablePerSide(plateCounts) {
  const avail = {}
  PLATE_SIZES.forEach(size => {
    avail[size] = Math.floor((plateCounts?.[size] ?? 0) / 2)
  })
  return avail
}

export function calcPlatesPerSide(targetWeight, barbellWeight, plateCounts) {
  const perSide = Math.round(((targetWeight - barbellWeight) / 2) * 1000) / 1000

  if (perSide < 0) {
    return { plates: [], perSide, remainder: perSide, possible: false, error: 'Gewicht unter Stangengewicht' }
  }
  if (perSide === 0) {
    return { plates: [], perSide: 0, remainder: 0, possible: true }
  }

  const avail = availablePerSide(plateCounts)

  // 1) Exakte Lösung per Backtracking bevorzugen (korrekt auch bei nicht-greedy-bestückten Inventaren)
  const exact = solveExact(perSide, 0, avail)
  if (exact) {
    return { plates: exact, perSide, remainder: 0, possible: true }
  }

  // 2) Fallback: so nah wie möglich packen (partial, remainder>0) wie bisher
  let remaining = perSide
  const result = []
  for (const size of PLATE_SIZES) {
    if (remaining < 0.001) break
    const maxFit = Math.floor((remaining + 0.001) / size)
    const maxAvail = avail[size]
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

/**
 * Nächste erreichbare Gesamtgewicht (kg), das mit dem verfügbaren Scheibeninventar
 * exakt (pro Seite) bestückt werden kann. Springt von `targetWeight` aufwärts im
 * `step` (meist 2.5), sofern eine exakte Kombination existiert — sonst `null`.
 * Ergänzt den Backtracking-Solver um einen mathbaren Alternativ-Vorschlag,
 * wenn das gewünschte Gewicht nicht darstellbar ist.
 *
 * @returns {{ weight:number, plates:Array }|null} oder null wenn nichts machbar
 */
export function nextAchievableWeight(targetWeight, barbellWeight, plateCounts, step = 2.5) {
  const avail = {}
  PLATE_SIZES.forEach(s => { avail[s] = Math.floor((plateCounts?.[s] ?? 0) / 2) })
  // Auf dem Stangen-Raster ausrichten (Stangengewicht + n*step), sonst springt eine
  // machbare Nachbarlast (z.B. 90 = 20 + 28×2.5) am Ziel (84) ungetroffen vorbei.
  const start = barbellWeight + Math.ceil((targetWeight - barbellWeight) / step) * step
  for (let w = start; w <= targetWeight + 30; w += step) {
    const rounded = Math.round(w * 10) / 10
    const perSide = Math.round(((rounded - barbellWeight) / 2) * 1000) / 1000
    if (perSide < 0) continue
    const exact = solveExact(perSide, 0, avail)
    if (exact) return { weight: rounded, plates: exact }
  }
  return null
}
