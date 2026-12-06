import { PHASE_INFO } from './rehabPhaseUi'

/**
 * Anzeige-Texte für Morgenabfrage und Rückstufungs-Banner (UX 05/06). Rein: nimmt den Vorschlag aus
 * `rehabSuggestion` und baut daraus Texte und Knöpfe. Geändert wird hier nichts.
 */

export const MORNING_TITLE = 'Schulter heute Morgen?'
export const MORNING_SUB = 'Im Vergleich zu vor dem Training.'
export const MORNING_CHOICES = [['better', 'Besser'], ['same', 'Gleich'], ['worse', 'Schlechter']]
export const TOAST_MS = 6000

const kg = n => String(Math.round(n * 100) / 100).replace('.', ',')

/** 0,9 × Gewicht, auf die Rundung der Übung (Standard 2,5 kg) gerundet. */
export function reducedWeight(weight, factor = 0.9, rounding = 2.5) {
  if (!(weight > 0)) return null
  const r = rounding > 0 ? rounding : 2.5
  return Math.round((weight * factor) / r) * r
}

const SOURCE_TEXT = { daily: 'im Kurzblock', load: 'im Belastungsblock', gk: 'im Training' }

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
    const w = info.weight != null && info.newWeight != null && info.fmt
      ? ` (${info.fmt(info.newWeight)} statt ${info.fmt(info.weight)})` : ''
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
    ignore: { choice: 'ignore', label: 'Ignorieren' },
  }
}

/** Toast nach dem Tipp: sagt, was sich geändert hat. */
export function toastText(s, choice, info = {}) {
  if (choice === 'load') return `${info.name ?? s?.exerciseId}: ab der nächsten Einheit −10 %`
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
