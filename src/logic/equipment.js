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

/** Das für die Scheiben-/Aufwärmberechnung tatsächlich relevante Stangengewicht. */
export function effectiveBarWeight(exercise, barbellWeight) {
  return isEzBar(exercise) ? EZ_BAR_WEIGHT : barbellWeight
}
