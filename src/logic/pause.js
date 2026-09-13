// Pausentimer: Presets + akustisches Signal am Pausenende.

/** Auffüllwerte, falls die konfigurierten Dauern keine drei verschiedenen Werte hergeben. */
export const PAUSE_FALLBACKS = [60, 90, 120, 150, 180]

/**
 * Drei garantiert verschiedene Pausen-Presets, aufsteigend sortiert.
 * Stehen zwei Übungstypen auf derselben Dauer, erschienen vorher doppelte Buttons —
 * hier wird dedupliziert und aus PAUSE_FALLBACKS aufgefüllt.
 */
export function pausePresets(durations) {
  const uniq = [...new Set(Object.values(durations ?? {}).filter(n => Number.isFinite(n) && n > 0))]
  for (const f of PAUSE_FALLBACKS) {
    if (uniq.length >= 3) break
    if (!uniq.includes(f)) uniq.push(f)
  }
  return uniq.sort((a, b) => a - b).slice(0, 3)
}

// ─── Ton am Pausenende ───────────────────────────────────────────────────────
// WebAudio-Oszillator statt Audiodatei: nichts zu cachen, offline garantiert
// verfügbar, kein media-src in der CSP nötig. Der AudioContext wird NIE beim
// Modul-Import angelegt (Autoplay-Warnung im Browser, kein `window` im Node-Test).
let ctx = null

/** Im User-Gesture (Timerstart) aufrufen — entsperrt den AudioContext. */
export function primeAudio() {
  try {
    const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext)
    if (!AC) return false
    ctx ??= new AC()
    if (ctx.state === 'suspended') ctx.resume()
    return true
  } catch {
    return false // Audio ist optional und darf das Training nie blockieren
  }
}

/** Kurzer Doppel-Piep. false, wenn kein entsperrter AudioContext vorliegt. */
export function beep(count = 2) {
  if (!ctx || ctx.state !== 'running') return false
  try {
    const start = ctx.currentTime
    for (let i = 0; i < count; i++) {
      const at = start + i * 0.26
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.value = 880
      // Hüllkurve gegen Knacken beim Ein-/Ausschalten
      gain.gain.setValueAtTime(0.0001, at)
      gain.gain.exponentialRampToValueAtTime(0.3, at + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.18)
      osc.connect(gain).connect(ctx.destination)
      osc.start(at)
      osc.stop(at + 0.2)
    }
    return true
  } catch {
    return false
  }
}
