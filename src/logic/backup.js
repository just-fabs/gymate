import { db } from '../db/database'

/**
 * Exportiert alle Daten als JSON-Download und merkt sich den Zeitpunkt.
 * Wird manuell (Einstellungen) und automatisch (nach jeder Einheit) genutzt.
 */
export async function exportBackup() {
  const exercises = await db.exercises.toArray()
  const logs = await db.workoutLogs.toArray()
  const state = await db.appState.toArray()
  const data = { exercises, logs, state, exportDate: new Date().toISOString() }
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `sbs-backup-${new Date().toISOString().split('T')[0]}.json`
  a.click()
  URL.revokeObjectURL(url)
  await db.appState.put({ key: 'lastBackupAt', value: Date.now() })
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
