import { db, getState, setState } from '../db/database'
import { normalizePrefs, totalDoneSets } from './rehabBlock'
import { rehabDay, dayStatus } from './rehabStats'
import { buildRun, restoreSession } from './rehabPlayer'
import { rehabInEffect } from './rehab'

/**
 * Reha täglich — Persistenz (Schritt B).
 *  - `rehabLogs`   eigene Tabelle (Dexie v3): ein Eintrag je Block und Tag
 *  - `rehabPrefs`  appState-Key: gesehene Anleitungen, Haltezeiten, Takt, Tipp-Zähler, letzte
 *                  Steigerung. Liegt im Backup (state) — ein eigener Key statt Tabelle, weil es ein
 *                  kleiner Key-Value-Bestand ist und kein Schema-Bump nötig wird.
 *  - `rehabSession` appState-Key: Fortsetzungs-Stand (höchstens einer), NICHT im Backup.
 *  Reha-Logs werden hier und nur hier geschrieben; Statistik-Module lesen sie nie.
 */

export const PREFS_KEY = 'rehabPrefs'
export const SESSION_KEY = 'rehabSession'

export async function loadPrefs() {
  return normalizePrefs(await getState(PREFS_KEY))
}

export async function savePrefs(patch) {
  const next = { ...(await loadPrefs()), ...patch }
  await setState(PREFS_KEY, next)
  return next
}

/** Haltezeit einer Übung merken (Stepper). Rotation: `rotationRaisedOn` neu setzen (Kette beginnt neu). */
export async function saveHold(holdKey, sec, today = rehabDay()) {
  const prefs = await loadPrefs()
  const holdSec = { ...prefs.holdSec, [holdKey]: sec }
  const patch = { holdSec }
  if (holdKey === 'rehab_iso_er_ir' && prefs.holdSec[holdKey] !== sec) patch.rotationRaisedOn = today
  return savePrefs(patch)
}

export async function markIntroSeen(key) {
  const prefs = await loadPrefs()
  if (prefs.seenIntro[key]) return prefs
  return savePrefs({ seenIntro: { ...prefs.seenIntro, [key]: true } })
}

export const getLogs = () => db.rehabLogs.toArray()

/**
 * Lauf als Log speichern. Ein Haupt-Eintrag je Tag: ein späterer, vollständigerer Lauf ersetzt
 * einen „teilweise“-Eintrag; ist der Tag schon „erledigt“, wird jeder weitere Lauf `extra`
 * (zählt nicht für Serie). Gibt die Log-ID zurück.
 */
export function saveRun(run) {
  if (run.block != null && !['daily', 'load', 'maintenance'].includes(run.block)) throw new Error('Unbekannter Reha-Block')
  return serial(() => saveRunUnlocked(run))
}

/**
 * Alle Schreibpfade der Reha-Logs laufen nacheinander (Promise-Kette) UND in einer Dexie-Transaktion
 * (zweiter Tab): nie zwei Haupt-Einträge je Tag, auch bei parallelem `closeStale`/`saveRun`
 * (E13-6, S4/O3/K1). Innen nur Dexie-Aufrufe awaiten.
 */
let chain = Promise.resolve()
function serial(fn) {
  const run = chain.then(() => db.transaction('rw', db.rehabLogs, db.appState, fn))
  chain = run.catch(() => {})
  return run
}

async function saveRunUnlocked(run) {
  // Kein erledigter Satz → nichts speichern (E13-13, O2)
  if (totalDoneSets(run.items) === 0) return null
  const logs = await getLogs()
  const block = run.block ?? 'daily'
  const same = logs.filter(l => l.date === run.date && l.block === block && !l.extra)
  const doneEntry = same.find(l => l.status === 'done')
  const record = { block, painDuring: null, ...run }
  if (doneEntry) return db.rehabLogs.add({ ...record, extra: true })
  const partial = same[0]
  if (partial) {
    // gleicher Tag, bisher nur „teilweise“: besseren Lauf behalten, ID bleibt
    const better = run.status === 'done' || totalDoneSets(run.items) >= totalDoneSets(partial.items)
    if (better) { await db.rehabLogs.put({ ...record, id: partial.id }); return partial.id }
    return db.rehabLogs.add({ ...record, extra: true })
  }
  return db.rehabLogs.add(record)
}

/** Schmerzwert (0–10) speichern bzw. ändern; null = zurück auf „nie abgefragt“. */
export async function setPain(logId, value) {
  if (value !== null && !(Number.isInteger(value) && value >= 0 && value <= 10)) {
    throw new Error('Schmerzwert muss 0–10 sein')
  }
  await db.rehabLogs.update(logId, { painDuring: value })
  return value
}

/**
 * Schmerzwerte je Körperstelle (zwei Therapien, RT-35): `values` = { [groupKey]: 0–10 }, `groups` = [{ key, title, protocols }].
 * Der Wert gilt für alle Therapien der Körperstelle (`painBy[protocol]`); `painDuring` = höchster Wert (Anzeige, Alt-Code).
 */
export async function setPainByPart(logId, groups, values) {
  const painBy = {}
  const painByPart = {}
  for (const g of groups) {
    const v = values[g.key]
    if (!(Number.isInteger(v) && v >= 0 && v <= 10)) throw new Error('Schmerzwert muss 0–10 sein')
    painByPart[g.key] = v
    for (const p of g.protocols) painBy[p] = v
  }
  await db.rehabLogs.update(logId, { painDuring: Math.max(...Object.values(painByPart)), painBy, painByPart })
}

// ─── Fortsetzungs-Stand ────────────────────────────────────────────────────

export const loadSession = () => getState(SESSION_KEY).then(v => v ?? null)
export const saveSession = session => setState(SESSION_KEY, session)
export const clearSession = () => db.appState.delete(SESSION_KEY)

/**
 * Stand eines früheren Tages (nach 04:00 des Folgetags) wird zu einem „teilweise“-Eintrag
 * umgeschrieben — mit den bis dahin erledigten Sätzen (sonst verworfen). Gibt die neue Log-ID
 * oder null zurück. `buildFn` baut aus dem Stand die Log-Felder (siehe RehabPlayer).
 */
export function closeStaleSession(now = Date.now(), buildFn) {
  return serial(async () => {
    const session = await loadSession()
    if (!session || session.date === rehabDay(now)) return null
    let id = null
    const run = buildFn?.(session)
    if (run && totalDoneSets(run.items) > 0) id = await saveRunUnlocked(run)
    await clearSession()
    return id
  })
}

// ─── Status der Startseiten-Karte ──────────────────────────────────────────

/** 'open' | 'partial' | 'resume' | 'done' für heute. */
export function cardState({ logs, session, today }) {
  if (dayStatus(logs, today) === 'done') return 'done'
  if (session && session.date === today) return 'resume'
  if (dayStatus(logs, today) === 'partial') return 'partial'
  return 'open'
}

/** Stale-Stand beim App-Start/Zurückkehren in einen Teil-Eintrag umschreiben (Tageswechsel 04:00). */
export function closeStale(now = Date.now()) {
  return closeStaleSession(now, session =>
    buildRun(restoreSession(session, session.updatedAt ?? now), {
      date: session.date, phase: session.spec?.rehab?.phase ?? session.spec?.rehab?.therapies?.[0]?.phase ?? 1,
      side: session.spec?.rehab?.side ?? session.spec?.rehab?.therapies?.[0]?.side ?? 'right',
      protocol: session.spec?.rehab?.protocol ?? null,
      therapies: session.spec?.rehab?.therapies?.map(t => t.protocol) ?? null,
      now: session.updatedAt ?? now,
    }))
}

/**
 * Ziel des App-Shortcuts „Reha heute“ (`/?reha=today`): nur bei aktivem Reha-Modus im Programm gk
 * öffnet er den Player — erledigt: Startseite, angefangen: „Pausiert“, sonst „Bereit“.
 * Sonst die Startseite, ohne Fehlermeldung.
 */
export function resolveShortcut({ program, rehab, logs, session, today }) {
  if (!rehabInEffect(program, rehab)) return 'dashboard'
  const st = cardState({ logs, session, today })
  if (st === 'done') return 'dashboard'
  if (st === 'resume') return 'resume'
  return 'ready'
}
