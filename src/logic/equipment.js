/** Feste Stangengewichte für Equipment-Typen, die kein globales Einstellungs-Feld haben. */
export const EZ_BAR_WEIGHT = 10

/** Ob eine Übung mit zwei Kurzhanteln statt Langhantel ausgeführt wird. */
export function isDumbbell(exercise) {
  return exercise?.equipment === 'dumbbell'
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

/** Das für die Scheiben-/Aufwärmberechnung tatsächlich relevante Stangengewicht. */
export function effectiveBarWeight(exercise, barbellWeight) {
  return isEzBar(exercise) ? EZ_BAR_WEIGHT : barbellWeight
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
