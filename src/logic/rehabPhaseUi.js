import { db } from '../db/database'
import {
  getProtocol, phaseCriteria, canAdvancePhase, rehabWeek, changePhase, undoPhaseChange,
  endRehabToMaintenance, disableRehab, maintenanceRecommendedUntil, MAINTENANCE_KEY,
} from './rehab'
import { loadBlockDef, loadBlockDue } from './rehabLoad'
import { maxPhaseOf, canFinishTherapy } from './rehab'
import { REHAB_PROTOCOLS, DEFAULT_REHAB_PROTOCOL } from '../data/rehabProtocols'
import { shortOf } from './rehabTherapyUi'

/**
 * Anzeige-Logik für Phasen-Screen (15/16), „Reha beenden“ (E9 (4)) und die Karte „Reha heute“
 * (Zustände C/D/E). Rein, bis auf `endRehab`. Zahlen/Regeln selbst liegen in rehab.js (C1).
 */

export const UNDO_MS = 8000 // Toast „Jetzt Phase X · Rückgängig“

export const PHASE_INFO = {
  1: {
    name: 'Beruhigen',
    next: 'Kriterien für Phase 2',
    bullets: [
      'Bodendrücken statt Bank und Schrägbank',
      'Landmine-Rudern statt Langhantelrudern',
      'Kein Schulterdrücken, keine Dips, keine Curls',
    ],
  },
  2: {
    name: 'Aufbauen',
    next: 'Kriterien für Phase 3',
    bullets: [
      'Bank und Schrägbank ab 70 % deines TM, +5 % pro Woche',
      'Pulldowns statt Klimmzüge, Landmine-Press statt Schulterdrücken',
      'Belastungsblock alle 2 Tage, Dips bleiben gesperrt',
    ],
  },
  3: {
    name: 'Zurück zum Plan',
    next: 'Reha beenden',
    bullets: [
      'Bank und Schrägbank kommen in 1–2 Schritten auf 100 %',
      'Curls und Schulterdrücken steigen Woche für Woche',
      'Klimmzüge erst mit Band, Dips frühestens in Reha-Woche 8',
    ],
  },
}

const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa']
const p2 = n => String(n).padStart(2, '0')

/** „So 22.11.“ */
export function shortDate(ts) {
  const d = new Date(ts)
  return `${WD[d.getDay()]} ${d.getDate()}.${p2(d.getMonth() + 1)}.`
}
/** „Do 10.12., 18:40“ */
export function dateTimeLabel(ts) {
  const d = new Date(ts)
  return `${shortDate(ts)}, ${p2(d.getHours())}:${p2(d.getMinutes())}`
}
/** „22.02.“ aus YYYY-MM-DD */
export function dmLabel(ymd) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd ?? '')
  return m ? `${m[3]}.${m[2]}.` : null
}

/** Kopf des Phasen-Screens: Titel, „Seit So 22.11. · Woche 1“. */
/** Phasenname: Bizepssehne wie bisher (PHASE_INFO), sonst aus den Protokolldaten. */
export function phaseNameOf(rehab, phase) {
  const id = rehab?.protocol ?? DEFAULT_REHAB_PROTOCOL
  return id === DEFAULT_REHAB_PROTOCOL ? (PHASE_INFO[phase]?.name ?? '') : (REHAB_PROTOCOLS[id]?.phaseLabels?.[phase] ?? '')
}

export function phaseHeader(rehab, now = Date.now()) {
  const phase = rehab?.phase ?? 1
  const since = rehab?.phaseStartedAt ?? rehab?.startedAt
  return {
    phase,
    title: `Phase ${phase} · ${phaseNameOf(rehab, phase)}`,
    since: since ? `Seit ${shortDate(since)} · Woche ${rehabWeek(rehab, now)}` : null,
  }
}

/** Überschrift der Kriterien-Karte: in der letzten Phase gibt es keine nächste („Therapie abschließen, wenn …“, B5). */
export function criteriaHeading(rehab) {
  const phase = rehab?.phase ?? 1
  return phase >= maxPhaseOf(rehab) ? 'Therapie abschließen, wenn …' : `Bereit für Phase ${phase + 1}, wenn …`
}

/**
 * Zustand des Weiter-/Zurück-/Beenden-Knopfs.
 *   forward: { kind: 'advance'|'end', to?, locked, openCount, label, aria }
 *   back:    { to, label } | null   (Phase 1 hat kein Zurück, sonst immer)
 */
export function phaseActions(rehab) {
  const phase = rehab?.phase ?? 1
  const open = phaseCriteria(rehab).filter(c => !c.checked).length
  const back = phase > 1 ? { to: phase - 1, label: `Zurück zu Phase ${phase - 1}` } : null
  if (phase >= maxPhaseOf(rehab)) {
    if (REHAB_PROTOCOLS[rehab?.protocol]?.phase4Weeks) {
      // „Zurück ins Training“: Therapie abschließen erst in der letzten Woche mit abgehaktem Kriterium (UX 4.4 Punkt 5)
      return { forward: { kind: 'end', locked: !canFinishTherapy(rehab), openCount: open, label: 'Therapie abschließen' }, back }
    }
    return { forward: { kind: 'end', locked: false, openCount: 0, label: 'Reha beenden' }, back }
  }
  const locked = !canAdvancePhase(rehab)
  const base = `Weiter zu Phase ${phase + 1}`
  const label = locked
    ? `${base} · ${open === 1 ? '1 Kriterium offen' : `${open} Kriterien offen`}`
    : base
  return { forward: { kind: 'advance', to: phase + 1, locked, openCount: open, label }, back }
}

/** Toast „Jetzt Phase X · Rückgängig“ solange der letzte Wechsel < 8 s her ist. */
export function undoToast(rehab, now = Date.now()) {
  const lc = rehab?.lastChange
  if (!lc || !(now - lc.at < UNDO_MS) || now < lc.at) return null
  return { to: lc.to, text: rehab.protocol && rehab.protocol !== DEFAULT_REHAB_PROTOCOL ? `${shortOf(rehab.protocol)} jetzt Phase ${lc.to}` : `Jetzt Phase ${lc.to}`, remainingMs: UNDO_MS - (now - lc.at) }
}

/** Phase wechseln (vor nur mit Haken, zurück immer — Prüfung in changePhase). */
export const switchPhase = (to, opts) => changePhase(to, opts)
export const undoSwitch = (protocol = null) => undoPhaseChange(protocol)

// ─── Reha beenden → Erhalt ───────────────────────────────────────────────────

/** Standard des Dialogs: Erhaltungsblock weiter vor dem Training = AN. */
export const END_DIALOG_DEFAULT = { keepMaintenance: true }

/** Dialogtext-Daten: „empfohlen bis 22.02.“ (Reha-Start + 3 Monate). */
export function endDialogInfo(rehab) {
  const until = maintenanceRecommendedUntil(rehab)
  return { ...END_DIALOG_DEFAULT, until, untilLabel: dmLabel(until) }
}

/**
 * Reha beenden (nur Phase 3). keepMaintenance=true → „Reha-Erhalt“ (Normalplan + Erhaltungsblock),
 * false → ohne Erhalt (Reha aus, kein Block; ein früherer Erhalt-Eintrag wird entfernt).
 */
export async function endRehab({ keepMaintenance = END_DIALOG_DEFAULT.keepMaintenance, now = Date.now() } = {}) {
  if (keepMaintenance) return endRehabToMaintenance({ now })
  const ended = await disableRehab()
  await db.appState.delete(MAINTENANCE_KEY)
  return { rehab: ended, maintenance: null }
}

// ─── Karte „Reha heute“: Zeilen für Phase 2/3 (Zustände C/D/E) ──────────────

/** Statuszeile des Reha-Erhalts im Schalter: „Reha-Erhalt · empfohlen bis 22.02.“ */
export function erhaltSummary(maintenance) {
  if (!maintenance) return null
  const until = dmLabel(maintenance.recommendedUntil)
  if (maintenance.active === true) return 'Beendet · Erhalt läuft' // Datum steht nur in der Erhaltungsblock-Zeile (UX Soll 8)
  return 'Reha-Erhalt pausiert'
}

/**
 * Belastungsblock-Zeile (Phase 2): null in Phase 1/3.
 * state 'waiting' (C): rechts zweizeilig „fällig ab“ / „Do 10.12., 18:40“; 'due' (D): „jetzt fällig“.
 */
export function loadRow(rehab, logs, now = Date.now()) {
  const def = loadBlockDef(rehab)
  if (!def) return null
  const { due, dueAt } = loadBlockDue(logs, now, def.intervalHours ?? 48)
  const days = Math.round((def.intervalHours ?? 48) / 24)
  return {
    state: due ? 'due' : 'waiting',
    sub: `alle ${days} Tage · ca. 20 Min`,
    dueAt,
    dueLabel: due ? null : dateTimeLabel(dueAt),
  }
}

/** Erhaltungsblock-Zeile (Phase 3 oder Reha-Erhalt): nur Info, Wert siehe Spec 07/E. */
export function maintenanceRow(rehab, maintenance) {
  const def = getProtocol(rehab)?.maintenanceBlock
  if (!def) return null
  const until = dmLabel(maintenance?.recommendedUntil ?? maintenanceRecommendedUntil(rehab))
  return {
    sub: `läuft vor dem Training mit · ${def.items.length} Übungen${until ? ` · empfohlen bis ${until}` : ''}`,
  }
}

/** Phasen-Zeile: „Phase 2 · Aufbauen“ / „Kriterien für Phase 3“ / „1 von 2“ (Zähler orange ab > 0). */
export function phaseRow(rehab) {
  const phase = rehab?.phase ?? 1
  const list = phaseCriteria(rehab)
  const checked = list.filter(c => c.checked).length
  return {
    title: `Phase ${phase} · ${phaseNameOf(rehab, phase)}`,
    sub: PHASE_INFO[phase]?.next ?? '',
    counter: list.length ? `${checked} von ${list.length}` : null,
    hot: checked > 0,
  }
}
