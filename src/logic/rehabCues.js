import { tones } from './pause'

/**
 * Signale des Reha-Players (UX-Spec B5): Ton (WebAudio, offline) + Vibration. Der Lichtblitz ist
 * reine UI. Alles optional — fehlt Ton oder Vibration, darf der Ablauf nie stocken.
 */

export const CUES = {
  tick:        [{ freq: 660, len: 0.09, vol: 0.25 }],                  // Vorlauf 3-2-1
  softTick:    [{ freq: 520, len: 0.06, vol: 0.12 }],                  // letzte 3 s einer Pause
  go:          [{ freq: 1175, len: 0.28, vol: 0.32 }],                 // Start Halten/Satz
  rep:         [{ freq: 740, len: 0.09, vol: 0.28 }],                  // eine Wiederholung
  setEnd:      [{ freq: 880, len: 0.18 }, { freq: 880, at: 0.26, len: 0.18 }],        // Doppelton
  exerciseEnd: [{ freq: 660, len: 0.16 }, { freq: 880, at: 0.2, len: 0.16 }, { freq: 1175, at: 0.4, len: 0.22 }], // Dreiklang
  blockEnd:    [{ freq: 660, len: 0.2 }, { freq: 880, at: 0.24, len: 0.2 }, { freq: 1175, at: 0.48, len: 0.7 }],  // langer Ton
}

export const VIBRATION = {
  go: 80, setEnd: 200, exerciseEnd: [120, 60, 120], blockEnd: 400,
}

export function vibrate(pattern) {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') return navigator.vibrate(pattern)
  } catch { /* Vibration ist optional */ }
  return false
}

/** Signal abspielen: `sound` = Ton an/aus (Einstellungen), Vibration läuft unabhängig davon. */
export function cue(name, { sound = true } = {}) {
  if (VIBRATION[name] != null) vibrate(VIBRATION[name])
  if (sound && CUES[name]) return tones(CUES[name])
  return false
}
