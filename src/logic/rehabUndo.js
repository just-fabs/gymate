import { db, getState } from '../db/database'
import { THERAPIES_KEY, REHAB_KEY, MAINTENANCE_KEY, readTherapies, hasOpenWorkout } from './rehab'

/**
 * „Rückgängig“ (8 s) nach Start, Tausch, Beenden und Ausschalten (UX RT-14): Vor der Aktion wird der
 * vollständige Reha-Stand gemerkt (Karte der Therapien, Erhalt, TM aller Übungen); „Rückgängig“ schreibt ihn
 * zurück. Gilt nur, solange keine Einheit offen ist (dann hätte sich der Plan schon gebildet).
 */
export const UNDO_MS = 8000

export async function snapshotRehab() {
  const exercises = await db.exercises.toArray()
  return {
    therapies: await readTherapies(),
    maintenance: (await getState(MAINTENANCE_KEY)) ?? null,
    tms: Object.fromEntries(exercises.map(e => [e.id, e.trainingMax])),
  }
}

export async function restoreRehab(snap) {
  if (!snap) return
  if (await hasOpenWorkout()) throw new Error('Während der Einheit nicht änderbar. Erst abschließen oder verwerfen.')
  await db.transaction('rw', db.appState, db.exercises, db.workoutLogs, async () => {
    await db.appState.put({ key: THERAPIES_KEY, value: snap.therapies })
    if ((await db.appState.get(REHAB_KEY)) !== undefined) await db.appState.delete(REHAB_KEY)
    if (snap.maintenance == null) await db.appState.delete(MAINTENANCE_KEY)
    else await db.appState.put({ key: MAINTENANCE_KEY, value: snap.maintenance })
    for (const [id, tm] of Object.entries(snap.tms)) {
      const ex = await db.exercises.get(id)
      if (ex && ex.trainingMax !== tm) await db.exercises.update(id, { trainingMax: tm })
    }
  })
}

// Toast, der nach dem Wechsel des Screens (Phasen-Screen → Startseite) erscheinen soll
let queued = null
export function queueToast(text, snap) { queued = { text, snap, at: Date.now() } }
export function takeToast(now = Date.now()) {
  const t = queued
  queued = null
  return t && now - t.at < UNDO_MS ? t : null
}
