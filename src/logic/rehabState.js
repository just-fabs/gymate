/**
 * Reha-Zustand für mehrere Therapien — reine Funktionen (kein DB-Zugriff, keine Imports aus der
 * DB-Schicht, damit database.js sie in der Migration benutzen kann).
 *
 * Speicherort: appState['rehabTherapies'] = { [protocolId]: Therapiezustand }, höchstens zwei aktiv.
 * Therapiezustand = der frühere Einzelzustand `appState.rehab`, unverändert in seinen Feldern:
 *   { active, protocol, phase, side, startedAt, phaseStartedAt, frozenTMs, criteria, lastChange,
 *     loadReductions, endedAt }
 * plus `activatedAt` (Reihenfolge der Aktivierung; bei Gleichstand gilt die früher aktivierte als erste)
 * und `endedReason: 'ended'` bei einer beendeten Therapie. Ohne `endedReason` ist eine inaktive
 * Therapie „pausiert“ (Reha-Modus aus; so war auch der alte Einzelzustand nach dem Ausschalten).
 *
 * Der alte Schlüssel `rehab` wird beim Start (initDB), beim Import und beim Wiederherstellen eines
 * Snapshots verlustfrei in diese Form überführt und danach entfernt.
 */

/** Alter Einzelzustand (nur noch Migration/Import/Reset). */
export const REHAB_KEY = 'rehab'
export const THERAPIES_KEY = 'rehabTherapies'
export const MAX_ACTIVE_THERAPIES = 2
export const LEGACY_PROTOCOL = 'biceps_lhb'

/** Alter Einzelzustand → Karte mit genau einer Therapie. Kein Verlust: alle Felder bleiben erhalten. */
export function migrateLegacyRehab(legacy) {
  if (!legacy || typeof legacy !== 'object') return {}
  const protocol = legacy.protocol ?? LEGACY_PROTOCOL
  return {
    [protocol]: {
      ...legacy,
      protocol,
      activatedAt: legacy.activatedAt ?? legacy.startedAt ?? legacy.phaseStartedAt ?? 0,
    },
  }
}

/** Höchstens zwei aktive: überzählige (nach Aktivierungsreihenfolge) werden pausiert, nie gelöscht. */
export function normalizeTherapies(map) {
  const out = { ...(map ?? {}) }
  const active = Object.values(out).filter(s => s?.active === true).sort(byActivation)
  for (const extra of active.slice(MAX_ACTIVE_THERAPIES)) out[extra.protocol] = { ...extra, active: false }
  return out
}

const byActivation = (a, b) => (a.activatedAt ?? 0) - (b.activatedAt ?? 0)

/** Aktive Therapien in Aktivierungsreihenfolge. */
export function activeStates(map) {
  return Object.values(map ?? {}).filter(s => s?.active === true).sort(byActivation)
}

/** Alle Zustände einer Eingabe: Karte-Ansicht (`therapies`), Liste oder einzelner Zustand. */
export function statesOf(rehab) {
  if (!rehab) return []
  if (Array.isArray(rehab)) return rehab
  if (Array.isArray(rehab.therapies)) return rehab.therapies
  return [rehab]
}

/** Zuletzt beendete/pausierte Therapie (Phasenstand), null wenn keine. */
function lastStopped(map) {
  const list = Object.values(map ?? {}).filter(s => s && s.active !== true)
  if (!list.length) return null
  return list.reduce((a, b) => ((b.endedAt ?? 0) > (a.endedAt ?? 0) ? b : a))
}

/** „Hauptzustand“ für Oberflächen mit einer Therapie: die erste aktive, sonst die zuletzt gestoppte, sonst null. */
export function primaryOf(map) {
  return activeStates(map)[0] ?? lastStopped(map)
}

/**
 * Ansicht für Code, der einen einzelnen `rehab` erwartet: genau eine aktive Therapie → ihr Zustand
 * (identisch zum alten Einzelzustand); keine aktive → der Phasenstand der zuletzt gestoppten;
 * zwei aktive → die erste mit `therapies` (alle aktiven), damit Plan/Ampel/Tausch beide sehen.
 */
export function viewOf(map) {
  const active = activeStates(map)
  if (active.length === 0) return lastStopped(map)
  if (active.length === 1) return active[0]
  return { ...active[0], therapies: active }
}

/**
 * Backup-/Snapshot-Zeilen ({key, value}) auf das neue Schema heben: alter Schlüssel `rehab` wird zur
 * Karte `rehabTherapies`, außer das Backup enthält schon eine (die gewinnt). Rein, ändert die Eingabe nicht.
 */
export function upgradeRehabRows(rows) {
  const list = Array.isArray(rows) ? rows : []
  const legacy = list.find(r => r?.key === REHAB_KEY)
  if (!legacy) return list
  const hasNew = list.some(r => r?.key === THERAPIES_KEY)
  const rest = list.filter(r => r?.key !== REHAB_KEY)
  return hasNew ? rest : [...rest, { key: THERAPIES_KEY, value: migrateLegacyRehab(legacy.value) }]
}
