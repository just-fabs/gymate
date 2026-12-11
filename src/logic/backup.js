import { db, EXERCISES_SEED } from '../db/database'
import { upgradeRehabRows } from './rehabState'

/**
 * Backup-Buchhaltung — gehört nie in einen Snapshot (sonst enthält jeder Snapshot
 * alle vorherigen) und wird beim Wiederherstellen/Import nicht überschrieben.
 */
const BACKUP_KEYS = ['localBackup', 'lastBackupAt', 'lastLocalSnapshotAt']
// Flüchtiger Zustand, der nie in ein Backup gehört (Reha-Fortsetzungs-Stand: nur für den
// laufenden Tag gültig, bei Import/Restore/Reset verworfen).
const EPHEMERAL_KEYS = ['rehabSession']
export const withoutBackupKeys = state =>
  state.filter(s => !BACKUP_KEYS.includes(s.key) && !EPHEMERAL_KEYS.includes(s.key))

/**
 * Baut das Backup-Payload (alle Tabellen) auf.
 */
export async function collectSnapshot() {
  const exercises = await db.exercises.toArray()
  const logs = await db.workoutLogs.toArray()
  const state = withoutBackupKeys(await db.appState.toArray())
  // rehabLogs: Reha täglich; `rehabPrefs` liegt als appState-Key schon in `state`
  const rehabLogs = await db.rehabLogs.toArray()
  return { exercises, logs, state, rehabLogs, exportDate: new Date().toISOString() }
}

/**
 * Manueller Export: lädt alle Daten als JSON-Datei herunter.
 * Nur hier wird lastBackupAt zuverlässig (nach dem Download) gesetzt.
 */
export async function exportBackup() {
  const data = await collectSnapshot()
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `sbs-backup-${localDate()}.json`
  a.click()
  // Revoke verzögern, damit der Download (v.a. in Safari/Firefox) nicht abgeschnitten wird.
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
  await db.appState.put({ key: 'lastBackupAt', value: Date.now() })
  return true
}

/**
 * Lokaler Sicherungsstand ohne Download (nach abgeschlossener Einheit): Snapshot in
 * derselben IndexedDB (appState-Key `localBackup`). Schützt vor Fehlbedienung, NICHT vor
 * gelöschten Browserdaten — setzt daher nur `lastLocalSnapshotAt`, nie `lastBackupAt`,
 * sonst verstummt der Export-Hinweis, obwohl keine Kopie das Gerät verlassen hat.
 */
export async function autoBackup() {
  const data = await collectSnapshot()
  await db.appState.put({ key: 'localBackup', value: data })
  await db.appState.put({ key: 'lastLocalSnapshotAt', value: Date.now() })
  return true
}

/**
 * Letzten lokalen Auto-Backup-Snapshot auslesen (für Restore/Restore-Vorschau).
 * null wenn keiner existiert.
 */
export async function getLocalBackup() {
  const entry = await db.appState.get('localBackup')
  return entry?.value ?? null
}

/**
 * Stellt einen lokalen Auto-Backup-Snapshot wieder her (überschreibt alle Tabellen).
 */
export async function restoreLocalBackup(data) {
  if (!data?.exercises || !data?.logs || !data?.state) throw new Error('Ungültiger Backup-Snapshot')
  await db.transaction('rw', db.exercises, db.workoutLogs, db.appState, db.rehabLogs, async () => {
    await db.exercises.clear()
    await db.workoutLogs.clear()
    // Alt-Snapshots ohne Reha-Daten: Reha-Logs/-Präferenzen leeren statt veraltete zu behalten
    await db.rehabLogs.clear()
    // appState NICHT komplett leeren: Backup-Buchhaltung/autoBackupEnabled behalten.
    // bulkPut statt bulkAdd: bestehende Keys (currentWeek, ...) würden sonst einen
    // ConstraintError werfen und die ganze Transaktion still zurückrollen.
    // Reha-Zustand gehört zu den TMs im Snapshot: fehlt er dort, darf kein veralteter bleiben.
    await db.appState.bulkDelete(['rehab', 'rehabTherapies', 'rehabPrefs', 'rehabSession', 'rehabCheck', 'rehabMaintenance', 'maintenanceByLog'])
    // Alt-Snapshots mit dem alten Einzelzustand `rehab` werden in die neue Form gehoben (kein Verlust)
    await db.appState.bulkPut(upgradeRehabRows(withoutBackupKeys(data.state)))
    await db.exercises.bulkPut(data.exercises)
    await db.workoutLogs.bulkPut(data.logs)
    if (data.rehabLogs?.length) await db.rehabLogs.bulkPut(data.rehabLogs)
  })
  return true
}

/**
 * Backup-Datei prüfen (wirft bei Fehlern, fasst noch nichts an). Alt-Backups ohne `rehabLogs`
 * sind gültig (→ leere Liste). Gibt die bereinigten Teile zurück.
 */
export function parseBackup(data) {
  const exercises = data?.exercises
  const logs = data?.logs
  // Alt-Exporte enthalten noch verschachtelte localBackup-Ketten — nicht zurückschreiben
  const state = upgradeRehabRows(withoutBackupKeys(data?.state ?? []))
  const rehabLogs = data?.rehabLogs ?? []
  if (!Array.isArray(exercises) || !Array.isArray(logs) || !Array.isArray(state) || !Array.isArray(rehabLogs)) {
    throw new Error('Ungültiges Backup-Format')
  }
  if (exercises.length === 0) throw new Error('Backup enthält keine Übungen')
  // Feld-Check: ein Record mit falschem Typ (z.B. dayAssignment als String) kommt
  // sonst durch und crasht erst beim Rendern → weißer Screen.
  // dayAssignment ist optional: PPL-only-Übungen (dips, pull_ups, ...) haben keins —
  // ein heute exportiertes Backup wäre sonst nicht mehr importierbar.
  if (!exercises.every(x => x?.id && typeof x.name === 'string' &&
        (x.dayAssignment === undefined || Array.isArray(x.dayAssignment)))) {
    throw new Error('Ungültiges Backup-Format')
  }
  if (!logs.every(l => l?.week > 0 && l?.day > 0 && Array.isArray(l.exercises))) {
    throw new Error('Ungültiges Backup-Format')
  }
  if (!state.every(s => typeof s?.key === 'string')) {
    throw new Error('Ungültiges Backup-Format')
  }
  if (!rehabLogs.every(r => typeof r?.date === 'string' && Array.isArray(r.items))) {
    throw new Error('Ungültiges Backup-Format')
  }
  return { exercises, logs, state, rehabLogs }
}

/**
 * Import: ersetzt ALLE Tabellen in einer Transaktion (schlägt ein Schritt fehl, rollt Dexie
 * zurück). `appState.clear()` verwirft auch einen alten Reha-Fortsetzungs-Stand.
 */
export async function applyImport({ exercises, logs, state, rehabLogs }) {
  await db.transaction('rw', db.exercises, db.workoutLogs, db.appState, db.rehabLogs, async () => {
    await db.exercises.clear()
    await db.workoutLogs.clear()
    await db.rehabLogs.clear()
    await db.appState.clear()
    // bulkPut statt bulkAdd: doppelte Keys im Backup würden sonst einen
    // ConstraintError werfen und die ganze Transaktion zurückrollen.
    await db.exercises.bulkPut(exercises)
    if (logs.length) await db.workoutLogs.bulkPut(logs)
    if (state.length) await db.appState.bulkPut(upgradeRehabRows(state))
    if (rehabLogs?.length) await db.rehabLogs.bulkPut(rehabLogs)
  })
}

export const EMPTY_BODY_DATA = { weightKg: null, age: null, heightCm: null, sex: 'male' }

/**
 * „Fortschritt zurücksetzen": Einheiten, fortschrittsbezogene appState-Keys und TMs
 * (zurück auf Seed-Startwerte). Einstellungen (Programm, Frequenz, Scheiben …) bleiben.
 */
export async function resetProgress() {
  await db.transaction('rw', db.workoutLogs, db.appState, db.exercises, db.rehabLogs, async () => {
    await db.workoutLogs.clear()
    await db.rehabLogs.clear()
    await db.appState.bulkDelete([
      'localBackup', 'lastLocalSnapshotAt', 'weightLog', 'lastBackupAt', 'deloadSuggestions',
      'deloadBaseline', 'lastSelections',
      // Laufende Pausen-Deload-Phase gehört zum Fortschritt — sonst −10 % auf frischen TMs
      'pauseDeload', 'pauseDeloadPromptedFor', 'cardioByLog',
      // Reha-Zustand (inkl. eingefrorener TMs) ist Fortschrittsstand: TMs gehen auf Seed zurück
      'rehab', 'rehabTherapies',
      // Reha täglich: Präferenzen (Haltezeiten, gesehene Anleitungen) und Fortsetzungs-Stand
      'rehabPrefs', 'rehabSession',
      // Inkrement C: Morgenabfrage/Rückstufung und Reha-Erhalt
      'rehabCheck', 'rehabMaintenance', 'maintenanceByLog',
    ])
    await db.appState.put({ key: 'currentWeek', value: 1 })
    await db.appState.put({ key: 'currentDay', value: 1 })
    await db.appState.put({ key: 'bodyData', value: EMPTY_BODY_DATA })
    // TMs zurück auf die Seed-Startwerte — sonst überlebt der Fortschritt den Reset.
    for (const s of EXERCISES_SEED) {
      await db.exercises.update(s.id, { trainingMax: s.trainingMax })
    }
  })
}

/** Lokales Kalenderdatum YYYY-MM-DD (nicht UTC: 00:30 MESZ ist schon der neue Tag). */
export function localDate(d = new Date()) {
  const p = n => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

/** Ganze Tage seit einem Timestamp; null wenn keiner vorhanden. */
export function daysSince(ts) {
  if (!ts) return null
  return Math.floor((Date.now() - ts) / 86400000)
}

/** true wenn ein Backup überfällig ist (nie gemacht oder älter als 7 Tage). */
export function backupOverdue(lastBackupAt, completedCount) {
  if (!completedCount) return false
  const days = daysSince(lastBackupAt)
  return days === null || days > 7
}