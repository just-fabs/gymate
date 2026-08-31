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

/** Gesamtgewicht einer Bestückung (je Seite). */
function configWeight(config) {
  return Math.round(config.reduce((s, p) => s + p.size * p.count, 0) * 1000) / 1000
}

/** Anzahl Scheiben einer Bestückung (je Seite). */
function configPlateCount(config) {
  return config.reduce((s, p) => s + p.count, 0)
}

/**
 * Alle Bestückungen je Seite, deren Gewicht im Fenster [lo, hi] liegt und die
 * höchstens `maxPlates` Scheiben brauchen. Basis für den Aufwärm-Ketten-Solver:
 * statt nur der exakten Lösung brauchen wir die Alternativen, um die mit dem
 * geringsten Umbauaufwand wählen zu können.
 *
 * @param {number} loPerSide - untere Gewichtsgrenze je Seite (kg)
 * @param {number} hiPerSide - obere Gewichtsgrenze je Seite (kg)
 * @param {Object} avail     - verfügbare Scheiben je Seite (aus availablePerSide)
 * @returns {Array<Array<{size,count}>>} absteigend sortierte Bestückungen
 */
export function enumConfigs(loPerSide, hiPerSide, avail, maxPlates = 6) {
  const out = []
  // Maximal noch erreichbares Restgewicht ab Index i — für den Abbruch nach unten
  const restMax = new Array(PLATE_SIZES.length + 1).fill(0)
  for (let i = PLATE_SIZES.length - 1; i >= 0; i--) {
    restMax[i] = restMax[i + 1] + PLATE_SIZES[i] * (avail[PLATE_SIZES[i]] ?? 0)
  }

  const stack = []
  function dfs(idx, sum, used) {
    // Blatt: keine Größen mehr übrig oder Scheibendeckel erreicht
    if (idx >= PLATE_SIZES.length || used >= maxPlates) {
      if (sum >= loPerSide - 0.001 && sum <= hiPerSide + 0.001) out.push(stack.map(p => ({ ...p })))
      return
    }
    if (sum + restMax[idx] < loPerSide - 0.001) return // Fenster nach unten unerreichbar

    const size = PLATE_SIZES[idx]
    const maxCount = Math.min(
      avail[size] ?? 0,
      maxPlates - used,
      Math.floor((hiPerSide - sum + 0.001) / size)
    )
    for (let c = maxCount; c >= 1; c--) {
      stack.push({ size, count: c })
      dfs(idx + 1, Math.round((sum + c * size) * 1000) / 1000, used + c)
      stack.pop()
    }
    dfs(idx + 1, sum, used) // diese Größe auslassen
  }
  dfs(0, 0, 0)
  return out
}

/**
 * Umbaukosten zwischen zwei Bestückungen: Abnehmen zählt doppelt, Auflegen einfach.
 * Grund: eine Scheibe runternehmen und woanders hinlegen ist im Gym der lästigere
 * Handgriff als eine zusätzliche Scheibe draufzuschieben.
 */
export function plateDiffCost(prev, cand) {
  const a = {}, b = {}
  for (const p of prev ?? []) a[p.size] = (a[p.size] ?? 0) + p.count
  for (const p of cand ?? []) b[p.size] = (b[p.size] ?? 0) + p.count
  let cost = 0
  for (const size of PLATE_SIZES) {
    const d = (b[size] ?? 0) - (a[size] ?? 0)
    cost += d > 0 ? d : -2 * d
  }
  return cost
}

/**
 * Wählt für eine Folge von Ziel-Gewichten (je Seite) die Bestückungen so, dass
 * zwischen den Sätzen möglichst wenig umgebaut werden muss. Vorwärts-Greedy,
 * Start = leere Stange. Aufrunden bis `maxOvershoot` je Seite ist erlaubt.
 *
 * ponytail: greedy statt DP über die ganze Kette — bei 5 Aufwärmsätzen ist der
 * Unterschied minimal; auf DP umstellen, falls die Kette mal deutlich länger wird.
 *
 * @param {number[]} targetsPerSide - Mindestgewichte je Seite (kg)
 * @param {Object} plateCounts      - Gesamtanzahl Scheiben (beide Seiten)
 * @returns {Array<{plates,perSide,remainder,possible,weight}>} gleiche Länge wie targetsPerSide
 */
export function chainPlates(targetsPerSide, plateCounts, { maxOvershoot = 2.5, maxPlates = 6 } = {}) {
  const avail = availablePerSide(plateCounts)
  let prev = []

  return targetsPerSide.map(target => {
    const t = Math.round((target ?? 0) * 1000) / 1000
    if (t < 0) {
      return { plates: [], perSide: t, remainder: t, possible: false, weight: t * 2, error: 'Gewicht unter Stangengewicht' }
    }

    const cands = enumConfigs(t, t + maxOvershoot, avail, maxPlates)
    if (!cands.length) {
      // Inventar reicht nicht → bisheriges Verhalten: so nah wie möglich packen
      const fb = calcPlatesPerSide(t * 2, 0, plateCounts)
      prev = fb.plates
      return { ...fb, weight: fb.perSide * 2 }
    }

    let best = null, bestKey = null
    for (const cand of cands) {
      // Sortierschlüssel: wenig Umbau → wenige Scheiben → wenig Aufrundung
      const key = [plateDiffCost(prev, cand), configPlateCount(cand), configWeight(cand) - t]
      if (!bestKey || key[0] < bestKey[0] ||
          (key[0] === bestKey[0] && (key[1] < bestKey[1] ||
          (key[1] === bestKey[1] && key[2] < bestKey[2])))) {
        best = cand
        bestKey = key
      }
    }

    prev = best
    const perSide = configWeight(best)
    return { plates: best, perSide, remainder: 0, possible: true, weight: perSide * 2 }
  })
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
