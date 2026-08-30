import { db } from '../db/database'

/**
 * Baut das Backup-Payload (alle Tabellen) auf.
 */
async function collectSnapshot() {
  const exercises = await db.exercises.toArray()
  const logs = await db.workoutLogs.toArray()
  const state = await db.appState.toArray()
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
  a.download = `sbs-backup-${new Date().toISOString().split('T')[0]}.json`
  a.click()
  // Revoke verzögern, damit der Download (v.a. in Safari/Firefox) nicht abgeschnitten wird.
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
  await db.appState.put({ key: 'lastBackupAt', value: Date.now() })
  return true
}

/**
 * Auto-Backup ohne Download (nach abgeschlossener Einheit): speichert einen
 * vollständigen Snapshot direkt in der lokalen IndexedDB (appState-Key `localBackup`).
 *
 * Browser blocken programmatische Downloads ohne User-Gesture, daher ist der alte
 * Weg (exportBackup im Auto-Modus) unzuverlässig — hier wird lastBackupAt NUR
 * gesetzt, wenn der Snapshot tatsächlich geschrieben wurde (kein "maskierter Datenverlust").
 */
export async function autoBackup() {
  const data = await collectSnapshot()
  await db.appState.put({ key: 'localBackup', value: data })
  await db.appState.put({ key: 'lastBackupAt', value: Date.now() })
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
    // appState NICHT komplett leeren: localBackup/lastBackupAt/autoBackupEnabled behalten.
    // bulkPut statt bulkAdd: bestehende Keys (currentWeek, ...) würden sonst einen
    // ConstraintError werfen und die ganze Transaktion still zurückrollen.
    await db.appState.bulkPut(data.state.filter(s => s.key !== 'localBackup' && s.key !== 'lastBackupAt'))
    await db.exercises.bulkPut(data.exercises)
    await db.workoutLogs.bulkPut(data.logs)
  })
  return true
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