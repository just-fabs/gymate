/**
 * Reha-Kalender (Tageswechsel 04:00 Ortszeit, E13-2). Reine Wanduhr-Rechnung: keine
 * Zeitumstellungs-Falle, kein „4 h Realzeit abziehen“. Eigenes Modul, damit rehab.js und
 * rehabStats.js sich nicht gegenseitig importieren.
 */
export const DAY_CHANGE_HOUR = 4

const pad = n => String(n).padStart(2, '0')
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

/** Reha-Tag eines Zeitpunkts: vor 04:00 gilt noch der Vortag. */
export function rehabDay(ts = Date.now()) {
  const d = new Date(ts)
  if (d.getHours() < DAY_CHANGE_HOUR) d.setDate(d.getDate() - 1)
  return ymd(d)
}

/** YYYY-MM-DD ± n Tage (rein kalendarisch, mittags gerechnet → keine Zeitumstellungs-Falle). */
export function addDays(day, n) {
  const [y, m, d] = day.split('-').map(Number)
  return ymd(new Date(y, m - 1, d + n, 12))
}

/** Kalendertage von `a` bis `b` (YYYY-MM-DD, b später → positiv). Über UTC gerechnet: DST-fest. */
export function dayDiff(a, b) {
  const [y1, m1, d1] = a.split('-').map(Number)
  const [y2, m2, d2] = b.split('-').map(Number)
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000)
}

/** Nummer der Woche (1 = erste 7 Reha-Tage) zwischen zwei Zeitpunkten, kalendarisch. */
export function weekNumberBetween(startTs, now = Date.now()) {
  if (!startTs) return 1
  return Math.max(1, Math.floor(dayDiff(rehabDay(startTs), rehabDay(now)) / 7) + 1)
}

/** Kalendermonate addieren, Tag auf Monatsende geklemmt (30.11. + 3 → 28.02.). Ergebnis YYYY-MM-DD. */
export function addMonths(day, n) {
  const [y, m, d] = day.split('-').map(Number)
  const last = new Date(y, m - 1 + n + 1, 0).getDate()
  return ymd(new Date(y, m - 1 + n, Math.min(d, last), 12))
}
