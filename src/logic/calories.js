/**
 * Kalorienschätzung für Krafttraining.
 *
 * Grundumsatz (BMR) nach Mifflin-St-Jeor, darauf der MET-Ansatz:
 * 1 MET = Ruheumsatz; Krafttraining liegt je nach Intensität bei
 * ca. 3.5 (locker) bis 6.0 (intensiv). Wir nutzen 5.0 als Mittelwert
 * für ein zügiges Training mit schweren Grundübungen.
 * Ergebnis ist bewusst nur eine grobe Annäherung.
 */
const STRENGTH_TRAINING_MET = 5.0

/** Grundumsatz in kcal/Tag nach Mifflin-St-Jeor. null wenn Daten fehlen. */
export function calcBMR({ weightKg, heightCm, age, sex } = {}) {
  if (!weightKg || !heightCm || !age) return null
  const sexOffset = sex === 'female' ? -161 : 5
  return 10 * weightKg + 6.25 * heightCm - 5 * age + sexOffset
}

/**
 * Geschätzte verbrannte Kalorien einer Einheit.
 * kcal = MET × (BMR / 24) × Trainingsstunden
 * durationMs = aktive Trainingszeit (ohne pausierte Zeit).
 */
export function calcWorkoutCalories(bodyData, durationMs) {
  const bmr = calcBMR(bodyData)
  if (!bmr || !durationMs || durationMs <= 0) return null
  const hours = durationMs / 3600000
  return Math.round(STRENGTH_TRAINING_MET * (bmr / 24) * hours)
}
