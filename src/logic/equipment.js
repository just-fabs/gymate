/** Feste Stangengewichte für Equipment-Typen, die kein globales Einstellungs-Feld haben. */
export const EZ_BAR_WEIGHT = 10

/** Ob eine Übung mit zwei Kurzhanteln statt Langhantel ausgeführt wird. */
export function isDumbbell(exercise) {
  return exercise?.equipment === 'dumbbell'
}

// ─── Verstellbare Kurzhanteln (Braingain) ────────────────────────────────────
// Einstellbar in 2,5-kg-Rasten pro Hantel, oberste Raste 30 kg (Hardware-Bestätigung
// des Nutzers: der letzte Sprung geht bis 30 kg). Intern liegen Kurzhantel-Gewichte
// als Gesamtgewicht beider Hanteln vor → 5er-Raster gesamt.
export const ADJUSTABLE_DB_STEP = 2.5 // pro Hantel
export const ADJUSTABLE_DB_MAX = 30   // pro Hantel (oberste Raste der Braingain-Hantel)

/**
 * Gewicht pro Hantel aus dem Gesamtgewicht: auf die nächste einstellbare Raste
 * AUFgerundet (ein Zwischenwert wie 6,25 kg lässt sich nicht auflegen), gedeckelt
 * beim Maximum der Hantel.
 */
export function dumbbellPerHand(totalKg) {
  // toFixed gegen Float-Reste (7.5/2.5 = 2.9999… würde sonst eine Raste zu hoch runden)
  const steps = Math.ceil(Number(((totalKg / 2) / ADJUSTABLE_DB_STEP).toFixed(6)))
  return Math.min(ADJUSTABLE_DB_MAX, steps * ADJUSTABLE_DB_STEP)
}

/** Auf das Hantel-Raster gerastetes Gesamtgewicht (beide Hanteln). */
export function dumbbellTotal(totalKg) {
  return 2 * dumbbellPerHand(totalKg)
}

/** Ob eine Übung mit der SZ-Stange statt der geraden Langhantel ausgeführt wird. */
export function isEzBar(exercise) {
  return exercise?.equipment === 'ezbar'
}

/**
 * Ob für die Übung überhaupt ein Scheibenrechner sinnvoll ist.
 * Nur Lang- und SZ-Stange werden mit Hantelscheiben pro Seite beladen; Kurzhanteln
 * bekommen eine eigene Zwei-Hantel-Ansicht, Kabel-/Maschinen-/Körpergewichtsübungen
 * gar keine (sonst würde vom leichteren Gewicht fälschlich ein Stangengewicht abgezogen).
 */
export function usesBarbellPlates(exercise) {
  const eq = exercise?.equipment ?? 'barbell'
  return eq === 'barbell' || eq === 'ezbar'
}

/** Auswählbare Stangen in der Übungskarte (z.B. leichte 5-kg-Stange fürs Kreuzheben). */
export const BAR_WEIGHTS = [20, 15, 10, 5]

/**
 * Das für die Scheiben-/Aufwärmberechnung tatsächlich relevante Stangengewicht.
 * Reihenfolge: SZ-Stange (festes Gewicht) → Übungs-Override → globale Einstellung.
 * Beeinflusst NUR Scheibenverteilung und den "Nur Stange"-Aufwärmsatz, nie das
 * Arbeitsgewicht (das kommt weiterhin aus TM × Intensität).
 */
export function effectiveBarWeight(exercise, barbellWeight) {
  if (isEzBar(exercise)) return EZ_BAR_WEIGHT
  return exercise?.barWeight ?? barbellWeight
}

/**
 * Gewichtsangabe für die Anzeige. Kurzhantel-Gewichte werden intern als
 * Gesamtgewicht (beide Hanteln) gespeichert, dem Nutzer aber überall als
 * Gewicht pro Hantel angezeigt — sonst lädt man die doppelte Last auf.
 * Körpergewichtsübungen zeigen "Körpergewicht" statt eines irreführenden "0 kg".
 */
export function formatWeight(exercise, weight) {
  if (weight == null) return '–'
  if (exercise?.equipment === 'bodyweight') return weight > 0 ? `KG + ${weight} kg` : 'Körpergewicht'
  return isDumbbell(exercise) ? `${weight / 2} kg/Hantel` : `${weight} kg`
}

/**
 * Gültige Gewichts-/TM-Eingabe? Körpergewichtsübungen dürfen auf 0 kg Zusatz zurück
 * (Seed-TM ist dort 0), alle anderen brauchen > 0.
 */
export function isValidWeight(exercise, n) {
  return Number.isFinite(n) && (exercise?.equipment === 'bodyweight' ? n >= 0 : n > 0)
}
