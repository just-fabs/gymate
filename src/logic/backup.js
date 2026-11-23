import { db, EXERCISES_SEED } from '../db/database'

/**
 * Backup-Buchhaltung — gehört nie in einen Snapshot (sonst enthält jeder Snapshot
 * alle vorherigen) und wird beim Wiederherstellen/Import nicht überschrieben.
 */
const BACKUP_KEYS = ['localBackup', 'lastBackupAt', 'lastLocalSnapshotAt']
export const withoutBackupKeys = state => state.filter(s => !BACKUP_KEYS.includes(s.key))

/**
 * Baut das Backup-Payload (alle Tabellen) auf.
 */
export async function collectSnapshot() {
  const exercises = await db.exercises.toArray()
  const logs = await db.workoutLogs.toArray()
  const state = withoutBackupKeys(await db.appState.toArray())
  return { exercises, logs, state, exportDate: new Date().toISOString() }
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
  await db.transaction('rw', db.exercises, db.workoutLogs, db.appState, async () => {
    await db.exercises.clear()
    await db.workoutLogs.clear()
    // appState NICHT komplett leeren: Backup-Buchhaltung/autoBackupEnabled behalten.
    // bulkPut statt bulkAdd: bestehende Keys (currentWeek, ...) würden sonst einen
    // ConstraintError werfen und die ganze Transaktion still zurückrollen.
    // Reha-Zustand gehört zu den TMs im Snapshot: fehlt er dort, darf kein veralteter bleiben.
    await db.appState.delete('rehab')
    await db.appState.bulkPut(withoutBackupKeys(data.state))
    await db.exercises.bulkPut(data.exercises)
    await db.workoutLogs.bulkPut(data.logs)
  })
  return true
}

export const EMPTY_BODY_DATA = { weightKg: null, age: null, heightCm: null, sex: 'male' }

/**
 * „Fortschritt zurücksetzen": Einheiten, fortschrittsbezogene appState-Keys und TMs
 * (zurück auf Seed-Startwerte). Einstellungen (Programm, Frequenz, Scheiben …) bleiben.
 */
export async function resetProgress() {
  await db.transaction('rw', db.workoutLogs, db.appState, db.exercises, async () => {
    await db.workoutLogs.clear()
    await db.appState.bulkDelete([
      'localBackup', 'lastLocalSnapshotAt', 'weightLog', 'lastBackupAt', 'deloadSuggestions',
      'deloadBaseline', 'lastSelections',
      // Laufende Pausen-Deload-Phase gehört zum Fortschritt — sonst −10 % auf frischen TMs
      'pauseDeload', 'pauseDeloadPromptedFor', 'cardioByLog',
      // Reha-Zustand (inkl. eingefrorener TMs) ist Fortschrittsstand: TMs gehen auf Seed zurück
      'rehab',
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