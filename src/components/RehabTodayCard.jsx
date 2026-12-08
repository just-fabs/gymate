import React, { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/database'
import RehabSwitch from './RehabSwitch'
import { IconCheck, IconChevronRight } from './Icons'
import { rehabInEffect, setMaintenanceEnabled, MAINTENANCE_KEY } from '../logic/rehab'
import { loadRow, maintenanceRow, phaseRow } from '../logic/rehabPhaseUi'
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
    maintenance: (await db.appState.get(MAINTENANCE_KEY))?.value ?? null,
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
/**
 * Phasen-Zeile „Phase 2 · Aufbauen / Kriterien für Phase 3 / 1 von 2 ›“ (UX B3: unter dem Start-Knopf,
 * damit „Training starten“ über dem Falz bleibt). Führt auf den Phasen-Screen.
 */
export function RehabPhaseRow({ rehab, onNavigate }) {
  const row = phaseRow(rehab)
  return (
    <div className="bg-surface rounded-2xl mt-3 overflow-hidden">
      <CardRow testid="reha-phase-row" title={row.title} sub={row.sub} onClick={() => onNavigate?.('phase')}>
        {row.counter && (
          <span className={`text-sm num flex-shrink-0 ${row.hot ? 'text-primary font-medium' : 'text-muted'}`}>{row.counter}</span>
        )}
      </CardRow>
    </div>
  )
}

/**
 * Wochenpunkte + Serie ab Phase 2 unter dem Start-Knopf statt in der Karte (C3, Falz: Phase 2 hat
 * eine Übung und die Belastungsblock-Zeile mehr, „Training starten“ läge sonst bei 808 px).
 */
export function RehabWeekRow({ rehab }) {
  const data = useRehabDaily()
  const today = useRehabDay()
  if (!data) return null
  const startDay = rehab?.startedAt ? rehabDay(rehab.startedAt) : null
  return (
    <div className="px-1 mt-3 flex items-end justify-between gap-3" data-testid="reha-week-row">
      <WeekDots dots={weekDots(data.logs, today, startDay)} />
      <SeriesBlock count={series(data.logs, today)} showZero={showZeroSeries(data.logs, today)} />
    </div>
  )
}

/** Zeile der Karte: Titel + Unterzeile links, Wert rechts, optional Chevron. Ganze Zeile antippbar, sobald onClick gesetzt ist. */
export function CardRow({ title, sub, onClick, children, chevron = !!onClick, testid, compact = false }) {
  const body = (
    <>
      <span className="min-w-0 flex-1 text-left">
        <span className="block text-base font-medium text-white leading-tight">{title}</span>
        {sub && <span className="block text-xs text-faint mt-0.5">{sub}</span>}
      </span>
      {children}
      {chevron && <span className="text-faint flex-shrink-0" aria-hidden="true"><IconChevronRight size={18} /></span>}
    </>
  )
  // compact (Belastungsblock-Zeile, Falz): 48 px statt 56 px, weiterhin ≥ 44 px Tippfläche
  const cls = `w-full px-4 flex items-center gap-3 border-t first:border-t-0 border-rule ${compact ? 'py-1 min-h-[48px]' : 'py-2 min-h-[56px]'}`
  return onClick
    ? <button type="button" data-testid={testid} onClick={onClick} className={`${cls} active:bg-raised`}>{body}</button>
    : <div data-testid={testid} className={cls}>{body}</div>
}

export default function RehabTodayCard({ program, rehab, activeLog, ready, onOpen, onNavigate }) {
  const data = useRehabDaily()
  const today = useRehabDay()
  const on = ready && rehabInEffect(program, rehab)
  const loading = on && data === undefined
  const maintenance = data?.maintenance ?? null
  const erhalt = ready && !on && program === 'gk' && maintenance != null
  const phase = rehab?.phase ?? 1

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
      load: loadRow(rehab, data.logs, Date.now()),
      maint: phase >= 3 ? maintenanceRow(rehab, data.maintenance) : null,
      dots: weekDots(data.logs, today, startDay),
      count: series(data.logs, today),
      showZero: showZeroSeries(data.logs, today),
    }
  }, [on, data, rehab, today, phase])

  function open(mode) {
    primeAudio() // Nutzergeste: entsperrt den AudioContext für Töne im Player
    onOpen(mode)
  }

  const secondaryBtn = 'min-h-[48px] px-5 rounded-full bg-raised text-white text-sm font-semibold flex-shrink-0 active:scale-[.98] transition-transform'

  return (
    <div className="bg-surface rounded-2xl mb-3 overflow-hidden">
      <RehabSwitch program={program} rehab={rehab} activeLog={activeLog} ready={ready} maintenance={maintenance} embedded />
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
              {phase < 3 && (<>
              <div className="px-4 py-1 flex items-center gap-3 min-h-[56px]" data-testid="reha-short-row">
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
                <OptionalChips rehab={rehab} prefs={data.prefs} today={today} className="px-4 pb-2" />
              )}
              {phase < 2 && (
                <div className="px-4 pb-3 pt-1 flex items-end justify-between gap-3">
                  <WeekDots dots={info.dots} />
                  <SeriesBlock count={info.count} showZero={info.showZero} />
                </div>
              )}
              </>)}
              {info.load && (
                <CardRow
                  testid="reha-load-row" title="Belastungsblock" sub={info.load.sub} compact
                  onClick={() => onNavigate?.('loadblock')}
                >
                  {info.load.state === 'due'
                    ? <span className="text-sm font-semibold text-white flex-shrink-0">jetzt fällig</span>
                    : (
                      <span className="text-right leading-tight flex-shrink-0">
                        <span className="block text-xs text-faint">fällig ab</span>
                        <span className="block text-sm text-muted num">{info.load.dueLabel}</span>
                      </span>
                    )}
                </CardRow>
              )}
              {info.maint && <CardRow testid="reha-maint-row" title="Erhaltungsblock" sub={info.maint.sub} chevron={false} />}
            </>
          )}
        </div>
      )}
      {erhalt && (
        <div className="border-t border-rule" data-testid="reha-erhalt">
          <CardRow
            testid="reha-maint-row" title="Erhaltungsblock" chevron={false}
            sub={maintenance.active === true
              ? `läuft vor dem Training mit${maintenance.recommendedUntil ? ` · empfohlen bis ${maintenance.recommendedUntil.slice(8, 10)}.${maintenance.recommendedUntil.slice(5, 7)}.` : ''}`
              : 'aus'}
          >
            <button
              type="button" aria-pressed={maintenance.active === true}
              onClick={() => setMaintenanceEnabled(maintenance.active !== true).catch(err => console.error('Reha-Erhalt:', err))}
              className={secondaryBtn}
            >
              {maintenance.active === true ? 'Abschalten' : 'Einschalten'}
            </button>
          </CardRow>
        </div>
      )}
    </div>
  )
}
