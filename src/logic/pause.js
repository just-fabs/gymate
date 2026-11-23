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

/** true, wenn Ton gerade abspielbar ist (AudioContext entsperrt und aktiv). */
export function audioReady() {
  return !!ctx && ctx.state === 'running'
}

/**
 * Tonfolge aus Einzeltönen: [{ freq, at (s ab jetzt), len (s), vol }]. false, wenn kein
 * entsperrter AudioContext vorliegt.
 */
export function tones(notes) {
  if (!audioReady()) return false
  try {
    const start = ctx.currentTime
    for (const { freq = 880, at = 0, len = 0.18, vol = 0.3 } of notes) {
      const t0 = start + at
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.value = freq
      // Hüllkurve gegen Knacken beim Ein-/Ausschalten
      gain.gain.setValueAtTime(0.0001, t0)
      gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + len)
      osc.connect(gain).connect(ctx.destination)
      osc.start(t0)
      osc.stop(t0 + len + 0.02)
    }
    return true
  } catch {
    return false
  }
}

/** Kurzer Doppel-Piep. false, wenn kein entsperrter AudioContext vorliegt. */
export function beep(count = 2, freq = 880) {
  return tones(Array.from({ length: count }, (_, i) => ({ freq, at: i * 0.26, len: 0.18 })))
}
