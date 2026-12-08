import { PHASE_INFO } from './rehabPhaseUi'
import { formatWeight } from './equipment'

/**
 * Anzeige-Texte für Morgenabfrage und Rückstufungs-Banner (UX 05/06). Rein: nimmt den Vorschlag aus
 * `rehabSuggestion` und baut daraus Texte und Knöpfe. Geändert wird hier nichts.
 */

export const MORNING_TITLE = 'Schulter heute Morgen?'
export const MORNING_SUB = 'Im Vergleich zu vor dem Training.'
export const MORNING_CHOICES = [['better', 'Besser'], ['same', 'Gleich'], ['worse', 'Schlechter']]
export const TOAST_MS = 6000
export const UNDO_TOAST_MS = 8000 // Toast mit „Rückgängig“, gleich lang wie das Fenster in undoSuggestion (UNDO_WINDOW_MS)

/** „ (97,5 kg statt 110 kg)“ — die Zahlen des Plans (`loadEffect`), nie eine eigene Rechnung. */
const weightNote = info => info.weight != null && info.newWeight != null && info.fmt
  ? ` (${info.fmt(info.newWeight)} statt ${info.fmt(info.weight)})` : ''

const SOURCE_TEXT = { daily: 'beim Kurzblock', load: 'beim Belastungsblock', gk: 'beim Training' }

/**
 * Banner-Inhalt. `info` = { name, weight, newWeight, fmt } der betroffenen Übung (optional; ohne Gewicht entfällt die Klammer).
 * → { title, text, primary: {choice,label}, secondary: {choice,label}|null, ignore: {choice,label} }
 */
export function bannerView(s, info = {}) {
  if (!s) return null
  const name = info.name ?? s.exerciseId
  let text
  if (s.source === 'morning') {
    text = 'Die Schulter ist heute Morgen schlechter. Vorschlag: bei den Reha-Übungen heute eine Stufe leichter bleiben.'
  } else if (!s.general) {
    const w = weightNote(info)
    text = `Schmerz ${s.pain} von 10 bei ${name}, erlaubt sind ${s.painLimit}. Vorschlag: ${name} ab der nächsten Einheit mit −10 %${w}.`
  } else {
    text = `Schmerz ${s.pain} von 10 ${SOURCE_TEXT[s.source] ?? 'beim Üben'}, erlaubt sind ${s.painLimit}. Vorschlag: bei den Reha-Übungen heute eine Stufe leichter bleiben.`
  }
  const hasLoad = s.options.includes('load')
  return {
    title: 'Eine Stufe zurück?',
    text,
    primary: hasLoad ? { choice: 'load', label: 'Übernehmen' } : { choice: 'ack', label: 'Verstanden' },
    secondary: s.options.includes('phase') ? { choice: 'phase', label: 'Stattdessen: eine Phase zurück' } : null,
    // Allgemeines Banner (ohne Übungsbezug): nur „Verstanden“, „Ignorieren“ wäre derselbe Knopf (UX Soll 4)
    ignore: hasLoad ? { choice: 'ignore', label: 'Ignorieren' } : null,
  }
}

/** Banner-/Toast-Info einer Übung: Name + die Gewichte aus `suggestion.effect` (Planrechnung), formatiert wie der Plan. */
export const bannerInfo = (s, exercise) => ({
  name: exercise?.name,
  ...(s?.effect ? { weight: s.effect.weight, newWeight: s.effect.newWeight, fmt: w => formatWeight(exercise, w) } : {}),
})

/** Toast nach dem Tipp: sagt, was sich geändert hat. */
export function toastText(s, choice, info = {}) {
  if (choice === 'load') return `${info.name ?? s?.exerciseId} ab der nächsten Einheit −10 %${weightNote(info)}`
  if (choice === 'phase') {
    const to = Math.max(1, (s?.phase ?? 2) - 1)
    return `Jetzt Phase ${to} · ${PHASE_INFO[to]?.name ?? ''}`
  }
  if (choice === 'ack') return 'Notiert. Heute eine Stufe leichter bleiben.'
  return 'Vorschlag ignoriert. Es ändert sich nichts.'
}

/** Aktive „Last −10 %“-Reduktionen als Zeilen für den Phasen-Screen (Name über `names`). */
export function reductionRows(rehab, names = {}) {
  return Object.entries(rehab?.loadReductions ?? {})
    .filter(([, v]) => v && v.factor < 1)
    .map(([id, v]) => ({ id, name: names[id] ?? id, pct: Math.round((1 - v.factor) * 100), since: v.since }))
    .sort((a, b) => (a.since ?? 0) - (b.since ?? 0))
}

/** Nur „Last −10 %“ und „eine Phase zurück“ lassen sich zurücknehmen (Toast mit „Rückgängig“, UX Soll 5). */
export const hasUndo = choice => choice === 'load' || choice === 'phase'

/** „5 von 10 · über der Grenze von 3“ (Spec 13; kein Rot, kein Alarm). */
export const painFeedback = (value, limit = 3) =>
  `von 10 · ${value > limit ? 'über' : 'unter'} der Grenze von ${limit}`

/** R2-2: Folgesatz bei Schmerz über der Grenze (Spec 13), damit klar ist, wozu die Übung gewählt wird. */
export const PAIN_FOLLOWUP = 'Danach schlägt die App eine Stufe zurück vor.'

/** Neue Schmerzzahl: die schon gewählte Übung bleibt (K8). → Argumente für recordGkPain(value, exerciseId) */
export const painPick = (current, value) => [value, current?.exerciseId ?? null]
/** Übung wählen/abwählen („Keine bestimmte“ = null): gilt für die aktuelle Schmerzzahl; ohne Zahl nichts zu speichern. */
export const painPickExercise = (current, exerciseId) => (current?.value == null ? null : [current.value, exerciseId ?? null])

/** Auswahl „Bei welcher Übung?“: nur Übungen der Einheit mit mindestens einem erledigten Satz. */
export function painOptions(log, exercises) {
  return (log?.exercises ?? [])
    .filter(e => (e.setsCompleted ?? 0) >= 1)
    .map(e => ({ id: e.exerciseId, name: exercises?.[e.exerciseId]?.name ?? e.exerciseId }))
}
