import React, { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/database'
import { dayName } from '../logic/program'
import {
  AUTO_FINISH_MINUTES, isStaleEmpty, otherOpenLogs, currentPosition, discardOtherLog,
} from '../logic/autoFinish'

const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa']
const pad = n => String(n).padStart(2, '0')

function dateLabel(date) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(date ?? ''))
  if (!m) return null
  return `${WD[new Date(+m[1], +m[2] - 1, +m[3]).getDay()]} ${m[3]}.${m[2]}.`
}

function startLabel(ts) {
  const d = new Date(ts)
  return `${WD[d.getDay()]} ${pad(d.getDate())}.${pad(d.getMonth() + 1)}. ${pad(d.getHours())}:${pad(d.getMinutes())} Uhr`
}

/**
 * Dashboard-Hinweise zum Auto-Ende:
 * 1. einmalig nach einem automatischen Abschluss (schließbar),
 * 2. bei einer > 120 min offenen Einheit OHNE erledigten Satz: fortsetzen oder verwerfen
 *    (so eine Einheit wird bewusst nicht automatisch angefasst); „Fortsetzen“ setzt Startzeit/Datum neu (A5),
 * 3. offene Einheiten ANDERER Slots (z. B. alter Tag): nur „Verwerfen“, nie automatisch und nie Position
 *    zurücksetzen / Fortsetzen (A4 präzisiert, M3).
 */
export default function AutoFinishNotices({ activeLog, onResume }) {
  const notice = useLiveQuery(async () => (await db.appState.get('autoFinishNotice'))?.value ?? null)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const stale = activeLog && isStaleEmpty(activeLog)
  const others = useLiveQuery(async () => {
    const pos = await currentPosition()
    return { pos, logs: otherOpenLogs(await db.workoutLogs.toArray(), pos) }
  })

  return (
    <>
      {notice && (
        <div className="card mb-4 flex items-start gap-3" role="status">
          <div className="flex-1 text-sm text-muted leading-snug">
            Training von{' '}
            <span className="text-white font-medium">
              {dayName(notice.day, notice.program ?? 'sbs')}{dateLabel(notice.date) ? ` (${dateLabel(notice.date)})` : ''}
            </span>{' '}
            wurde nach {AUTO_FINISH_MINUTES} min automatisch beendet.
          </div>
          <button
            className="h-8 px-3 -my-1 flex-shrink-0 rounded-full text-muted text-sm font-medium active:scale-[.98] transition-transform"
            onClick={() => db.appState.delete('autoFinishNotice')}
            aria-label="Hinweis schließen"
          >
            Schließen
          </button>
        </div>
      )}

      {stale && (
        <div className="card mb-4" role="status">
          <div className="text-sm text-muted leading-snug mb-3">
            Einheit läuft seit <span className="text-white font-medium">{startLabel(activeLog.startedAt)}</span> ohne
            Sätze – fortsetzen oder verwerfen?
          </div>
          {!confirmDiscard ? (
            <div className="flex gap-2">
              <button
                className="flex-1 h-[44px] rounded-full bg-white text-black text-sm font-semibold active:scale-[.98] transition-transform"
                onClick={onResume}
              >
                Fortsetzen
              </button>
              <button
                className="h-[44px] px-4 rounded-full text-muted text-sm font-medium active:scale-[.98] transition-transform"
                onClick={() => setConfirmDiscard(true)}
              >
                Verwerfen
              </button>
            </div>
          ) : (
            <div className="flex gap-2">
              <button
                className="flex-1 h-[44px] rounded-full bg-raised text-negative text-sm font-semibold active:scale-[.98] transition-transform"
                onClick={() => db.workoutLogs.delete(activeLog.id)}
              >
                Endgültig verwerfen
              </button>
              <button
                className="h-[44px] px-4 rounded-full text-muted text-sm font-medium active:scale-[.98] transition-transform"
                onClick={() => setConfirmDiscard(false)}
              >
                Abbrechen
              </button>
            </div>
          )}
        </div>
      )}

      {(others?.logs ?? []).map(log => (
        <div key={log.id} className="card mb-4" role="status">
          <div className="text-sm text-muted leading-snug mb-3">
            Alte Einheit{dateLabel(log.date) ? ` vom ${dateLabel(log.date)}` : ''}{' '}
            <span className="text-white font-medium">
              (Woche {log.week} · {dayName(log.day, log.program ?? 'sbs')})
            </span>{' '}
            ist noch offen – verwerfen?
          </div>
          <div className="flex gap-2">
            <button
              className="h-[44px] px-4 rounded-full text-negative text-sm font-medium active:scale-[.98] transition-transform"
              onClick={() => { if (window.confirm('Einheit endgültig verwerfen?')) discardOtherLog(log.id) }}
            >
              Verwerfen
            </button>
          </div>
        </div>
      ))}
    </>
  )
}
