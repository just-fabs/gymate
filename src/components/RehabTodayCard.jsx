import React, { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/database'
import RehabSwitch from './RehabSwitch'
import { IconCheck } from './Icons'
import { rehabInEffect } from '../logic/rehab'
import { buildPlan, durationLabel, optionalChoices, normalizePrefs } from '../logic/rehabBlock'
import { rehabDay, weekDots, series, showZeroSeries, todayLog } from '../logic/rehabStats'
import { cardState, savePrefs, SESSION_KEY } from '../logic/rehabStore'
import { primeAudio } from '../logic/pause'
import { resumeLabel, restoreSession } from '../logic/rehabPlayer'

/** Aktueller Reha-Tag; wechselt um 04:00 (Minutentakt + beim Zurückkehren in die App). */
export function useRehabDay() {
  const [day, setDay] = useState(() => rehabDay())
  useEffect(() => {
    const update = () => setDay(rehabDay())
    const timer = setInterval(update, 60_000)
    document.addEventListener('visibilitychange', update)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', update) }
  }, [])
  return day
}

/** Daten der Reha-täglich-Anzeige (Logs, Präferenzen, Stand) in einer reaktiven Quelle. */
export function useRehabDaily() {
  return useLiveQuery(async () => ({
    logs: await db.rehabLogs.toArray(),
    prefs: normalizePrefs((await db.appState.get('rehabPrefs'))?.value),
    session: (await db.appState.get(SESSION_KEY))?.value ?? null,
  }))
}

/** Wochenpunkte Mo–So. Zustand nie nur über Farbe: Füllung, Ring und Punkt unterscheiden sich in der Form. */
export function WeekDots({ dots }) {
  return (
    <div className="flex gap-2.5" role="group" aria-label="Diese Woche">
      {dots.map(d => (
        <div key={d.day} className="flex flex-col items-center gap-1 w-5">
          <span role="img" aria-label={d.aria} className="w-5 h-5 flex items-center justify-center">
            {d.state === 'done' && (
              <span className="w-5 h-5 rounded-full bg-primary text-black flex items-center justify-center"><IconCheck size={12} strokeWidth={3} /></span>
            )}
            {d.state === 'partial' && <span className="w-5 h-5 rounded-full border-2 border-primary" />}
            {d.state === 'today' && <span className="w-5 h-5 rounded-full border-2 border-white" />}
            {d.state === 'future' && <span className="w-5 h-5 rounded-full border-2 border-control" />}
            {d.state === 'missed' && <span className="w-1.5 h-1.5 rounded-full bg-control" />}
          </span>
          <span className={`text-[11px] leading-none ${d.isToday ? 'text-white font-semibold' : 'text-faint'}`}>{d.letter}</span>
        </div>
      ))}
    </div>
  )
}

export function SeriesBlock({ count, showZero }) {
  if (!count && !showZero) return <span />
  return (
    <div className="text-right leading-tight">
      <div className="text-xs text-faint">Serie</div>
      <div className="text-sm text-white"><span className="text-primary font-semibold num">{count}</span> {count === 1 ? 'Tag' : 'Tage'}</div>
    </div>
  )
}

function hhmm(ts) {
  const d = new Date(ts)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** Wahl der optionalen Übung (höchstens eine pro Tag, gilt für heute). */
export function OptionalChips({ rehab, prefs, today, className = '' }) {
  const choices = optionalChoices(rehab)
  const current = prefs.optionalToday?.day === today ? prefs.optionalToday.id : null
  if (!choices.length) return null
  return (
    <div className={`flex gap-2 flex-wrap ${className}`} role="group" aria-label="Optional dazu, höchstens eine">
      {choices.map(c => {
        const on = current === c.id
        return (
          <button
            key={c.id} type="button" aria-pressed={on} title={c.when}
            onClick={() => savePrefs({ optionalToday: on ? null : { day: today, id: c.id } })}
            className={`min-h-[36px] px-3 rounded-full text-[13px] font-medium border
              ${on ? 'bg-white text-black border-white' : 'text-muted border-control'}`}
          >
            {on ? '✓ ' : ''}{c.chip}
          </button>
        )
      })}
    </div>
  )
}

/**
 * Karte „Reha heute“ ganz oben auf der Startseite (UX B3): Schalter-Zeile (E1), Kurzblock-Zeile,
 * Wochenpunkte + Serie. Ohne aktiven Reha-Modus nur die Schalter-Zeile (wie Schritt A).
 */
export default function RehabTodayCard({ program, rehab, activeLog, ready, onOpen }) {
  const data = useRehabDaily()
  const today = useRehabDay()
  const on = ready && rehabInEffect(program, rehab)
  const loading = on && data === undefined

  const info = useMemo(() => {
    if (!on || !data) return null
    const plan = buildPlan(rehab, data.prefs, data.prefs.optionalToday?.day === today ? data.prefs.optionalToday.id : null)
    const state = cardState({ logs: data.logs, session: data.session, today })
    const log = todayLog(data.logs, today)
    const startDay = rehab.startedAt ? rehabDay(rehab.startedAt) : null
    let resume = null
    if (state === 'resume') {
      try { resume = resumeLabel(restoreSession(data.session, Date.now())) } catch { resume = 'Weiter bei Übung 1' }
    }
    return {
      plan, state, log, resume,
      dots: weekDots(data.logs, today, startDay),
      count: series(data.logs, today),
      showZero: showZeroSeries(data.logs, today),
    }
  }, [on, data, rehab, today])

  function open(mode) {
    primeAudio() // Nutzergeste: entsperrt den AudioContext für Töne im Player
    onOpen(mode)
  }

  const secondaryBtn = 'h-11 px-5 rounded-full bg-raised text-white text-sm font-semibold flex-shrink-0 active:scale-[.98] transition-transform'

  return (
    <div className="bg-surface rounded-2xl mb-4 overflow-hidden">
      <RehabSwitch program={program} rehab={rehab} activeLog={activeLog} ready={ready} embedded />
      {on && (
        <div className="border-t border-rule" data-testid="reha-today">
          {loading || !info ? (
            <div className="px-4 py-3 space-y-2" aria-busy="true" aria-label="Kurzblock lädt">
              <div className="h-4 w-32 bg-raised rounded" />
              <div className="h-3 w-44 bg-raised rounded" />
              <div className="h-5 w-full bg-raised rounded mt-3" />
            </div>
          ) : (
            <>
              <div className="px-4 py-2.5 flex items-center gap-3 min-h-[64px]">
                {info.state === 'done' && (
                  <span className="w-6 h-6 rounded-full bg-primary text-black flex items-center justify-center flex-shrink-0"><IconCheck size={14} strokeWidth={3} /></span>
                )}
                <div className="min-w-0 flex-1">
                  <div className="text-base font-medium text-white leading-tight">
                    {info.state === 'done' ? 'Kurzblock erledigt' : info.state === 'resume' ? 'Kurzblock angefangen' : 'Kurzblock heute'}
                  </div>
                  <div className="text-xs text-faint mt-0.5 num">
                    {info.state === 'done' && (
                      <>{hhmm(info.log.finishedAt)}{Number.isFinite(info.log.painDuring) && <> · Schmerz <span className="text-primary font-medium">{info.log.painDuring}</span> von 10</>}</>
                    )}
                    {info.state === 'resume' && info.resume}
                    {info.state === 'partial' && `Heute teilweise · ${info.plan.length} Übungen`}
                    {info.state === 'open' && `${info.plan.length} Übungen · ${durationLabel(info.plan)}`}
                  </div>
                </div>
                <button type="button" className={secondaryBtn} onClick={() => open(info.state === 'resume' ? 'resume' : 'start')}>
                  {info.state === 'done' ? 'Nochmal' : info.state === 'resume' ? 'Fortsetzen' : 'Starten'}
                </button>
              </div>
              {(info.state === 'open' || info.state === 'partial') && (
                <OptionalChips rehab={rehab} prefs={data.prefs} today={today} className="px-4 pb-2.5 -mt-0.5" />
              )}
              <div className="px-4 pb-3 pt-1 flex items-end justify-between gap-3">
                <WeekDots dots={info.dots} />
                <SeriesBlock count={info.count} showZero={info.showZero} />
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}
