import React, { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/database'
import RehabSwitch from './RehabSwitch'
import { IconCheck, IconChevronRight } from './Icons'
import { rehabInEffect, setMaintenanceEnabled, MAINTENANCE_KEY, statesOf, phaseCriteria } from '../logic/rehab'
import { loadRow, maintenanceRow, phaseRow, dateTimeLabel } from '../logic/rehabPhaseUi'
import { buildPlan, durationLabel, optionalChoices, normalizePrefs, dailyBlockDef, timesPerDay } from '../logic/rehabBlock'
import { buildCombinedPlan, lastPainByTherapy, isDailyDue, warmupBlocks } from '../logic/rehabCombine'
import { loadBlockSchedule, nextLoadBlock } from '../logic/rehabLoad'
import { therapyPhaseRow, shortOf } from '../logic/rehabTherapyUi'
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
          <span className={`text-[12px] leading-none ${d.isToday ? 'text-white font-semibold' : 'text-faint'}`}>{d.letter}</span>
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
            className={`min-h-[44px] px-3 rounded-ctl text-[13px] font-medium border
              ${on ? 'sel border-transparent' : 'text-muted border-control'}`}
          >
            {on ? '✓ ' : ''}{c.chip}
          </button>
        )
      })}
    </div>
  )
}

/** „Passt heute nicht in 15 Min · optional dazu“ (UX 08): Chips „+ <Name>“, gewählte hängen am Ende an (RT-33). */
export function ExtraChips({ combined, prefs, today, className = '' }) {
  const chosen = prefs.extraToday?.day === today ? (prefs.extraToday.keys ?? []) : []
  if (!combined.optional.length) return null
  const toggle = key => savePrefs({ extraToday: { day: today, keys: chosen.includes(key) ? chosen.filter(k => k !== key) : [...chosen, key] } })
  return (
    <div className={className} data-testid="reha-extra">
      <div className="text-xs text-faint mb-1.5">{combined.cut > 0 ? 'Passt heute nicht in 15 Min · optional dazu' : 'Optional dazu'}</div>
      <div className="flex gap-2 flex-wrap" role="group" aria-label="Optional dazu">
        {combined.optional.map(o => {
          const on = chosen.includes(o.key)
          return (
            <button key={o.key} type="button" aria-pressed={on} onClick={() => toggle(o.key)}
              className={`min-h-[44px] px-3 rounded-ctl text-[13px] font-medium border ${on ? 'sel border-transparent' : 'text-muted border-control'}`}>
              {on ? '✓ ' : '+ '}{o.name}
            </button>
          )
        })}
      </div>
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
    <div className="bg-surface rounded-2xl mt-3 overflow-hidden border border-edge">
      <CardRow testid="reha-phase-row" title={row.title} sub={row.sub} onClick={() => onNavigate?.('phase')}>
        {row.counter && (
          <span className={`text-sm num flex-shrink-0 ${row.hot ? 'text-primary font-medium' : 'text-muted'}`}>{row.counter}</span>
        )}
      </CardRow>
    </div>
  )
}

/** Eine Phasen-Zeile je aktiver Therapie unter dem Start-Knopf (RT-20): „Rücken · Phase 2 · Subakut“ / „Kriterien für Phase 3“ / „0 von 1“. */
export function RehabPhaseRows({ states, onNavigate }) {
  const list = (states ?? []).filter(Boolean)
  if (!list.length) return null
  return (
    <div className="bg-surface rounded-2xl mt-3 overflow-hidden border border-edge" data-testid="reha-phase-rows">
      {list.map(r => {
        const row = therapyPhaseRow(r, phaseCriteria(r))
        return (
          <CardRow key={r.protocol} testid="reha-phase-row" title={row.title} sub={row.sub} onClick={() => onNavigate?.('phase', { protocol: r.protocol })}>
            {row.counter && (
              <span className={`text-sm num flex-shrink-0 ${row.hot ? 'text-primary font-medium' : 'text-muted'}`}>{row.counter}</span>
            )}
          </CardRow>
        )
      })}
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
  const actives = useMemo(() => statesOf(rehab).filter(r => r?.active === true), [rehab])
  const multi = actives.length > 1

  const info = useMemo(() => {
    if (!on || !data) return null
    const now = Date.now()
    const extraKeys = data.prefs.extraToday?.day === today ? (data.prefs.extraToday.keys ?? []) : []
    let plan = []
    let combined = null
    if (multi) {
      combined = buildCombinedPlan({ rehab: actives, prefs: data.prefs, pain: lastPainByTherapy(data.logs), logs: data.logs, extraKeys, now })
      plan = combined.plan
    } else if (dailyBlockDef(rehab, now) && isDailyDue(rehab, data.logs, now)) {
      plan = buildPlan(rehab, data.prefs, data.prefs.optionalToday?.day === today ? data.prefs.optionalToday.id : null)
    }
    const state = cardState({ logs: data.logs, session: data.session, today })
    const log = todayLog(data.logs, today)
    const startDay = rehab.startedAt ? rehabDay(rehab.startedAt) : null
    let resume = null
    if (state === 'resume') {
      try { resume = resumeLabel(restoreSession(data.session, Date.now())) } catch { resume = 'Weiter bei Übung 1' }
    }
    // Belastungsblock: höchstens EINE Zeile, die als Nächstes fällige; zweiter Block ≥ 24 h danach (RT-36)
    const schedule = loadBlockSchedule(actives, data.logs, now)
    const { next, after } = nextLoadBlock(schedule)
    let load = null
    if (next) {
      const st = actives.find(r => r.protocol === next.protocol)
      const base = loadRow(st, data.logs, now)
      load = {
        ...base, protocol: next.protocol,
        state: next.due ? 'due' : 'waiting',
        dueLabel: next.due ? null : dateTimeLabel(next.dueAt),
        title: multi || actives.length === 1 && next.protocol !== 'biceps_lhb' ? `Belastungsblock · ${shortOf(next.protocol)}` : 'Belastungsblock',
        after: after ? `danach ${shortOf(after.protocol)} ab ${dateTimeLabel(after.dueAt ?? now).split(',')[0].split(' ')[0]}` : null,
      }
    }
    const warm = warmupBlocks(actives, data.prefs, now)
    return {
      plan, combined, state, log, resume, load, warm,
      maint: actives.some(r => (r.phase ?? 1) >= 3 && r.protocol === 'biceps_lhb') ? maintenanceRow(actives.find(r => r.protocol === 'biceps_lhb'), data.maintenance) : null,
      dots: weekDots(data.logs, today, startDay),
      count: series(data.logs, today),
      showZero: showZeroSeries(data.logs, today),
      times: timesPerDay(actives, now),
      painText: log?.painByPart ? Object.values(log.painByPart) : (Number.isFinite(log?.painDuring) ? [log.painDuring] : []),
    }
  }, [on, data, rehab, today, actives, multi])

  function open(mode) {
    primeAudio() // Nutzergeste: entsperrt den AudioContext für Töne im Player
    onOpen(mode)
  }

  const secondaryBtn = 'min-h-[48px] px-5 rounded-ctl bg-raised text-white text-sm font-semibold flex-shrink-0 transition-colors'

  return (
    <div className="bg-surface rounded-2xl mb-5 overflow-hidden border border-edge">
      <RehabSwitch program={program} rehab={rehab} activeLog={activeLog} ready={ready} maintenance={maintenance} onNavigate={onNavigate} embedded />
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
              {info.plan.length > 0 ? (<>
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
                      <>{hhmm(info.log.finishedAt)}{info.painText.length > 0 && <> · Schmerz {info.painText.map((v, i) => <React.Fragment key={i}>{i > 0 && ' und '}<span className="text-primary font-medium">{v}</span></React.Fragment>)} von 10</>}{info.times >= 2 && <> · heute {info.times}×</>}</>
                    )}
                    {info.state === 'resume' && info.resume}
                    {info.state === 'partial' && `Heute teilweise · ${info.plan.length} Übungen`}
                    {info.state === 'open' && `${info.plan.length} Übungen · ${durationLabel(info.plan)}`}
                    {info.state === 'open' && info.combined?.overCap && <span className="block" data-testid="reha-over-cap">Heute länger, Kern vor Zeitlimit</span>}
                  </div>
                </div>
                <button type="button" className={secondaryBtn} onClick={() => open(info.state === 'resume' ? 'resume' : 'start')}>
                  {info.state === 'done' ? 'Nochmal' : info.state === 'resume' ? 'Fortsetzen' : 'Starten'}
                </button>
              </div>
              {(info.state === 'open' || info.state === 'partial') && !multi && (
                <OptionalChips rehab={rehab} prefs={data.prefs} today={today} className="px-4 pb-2" />
              )}
              {(info.state === 'open' || info.state === 'partial') && multi && info.combined?.optional.length > 0 && (
                <ExtraChips combined={info.combined} prefs={data.prefs} today={today} className="px-4 pb-2" />
              )}
              {actives.every(r => (r.phase ?? 1) < 2) && (
                <div className="px-4 pb-3 pt-1 flex items-end justify-between gap-3">
                  <WeekDots dots={info.dots} />
                  <SeriesBlock count={info.count} showZero={info.showZero} />
                </div>
              )}
              </>) : (!info.maint && (
                <div className="px-4 py-2 min-h-[56px] flex flex-col justify-center" data-testid="reha-no-block">
                  <div className="text-base font-medium text-white leading-tight">Heute kein Kurzblock</div>
                  <div className="text-xs text-faint mt-0.5">{info.warm.length > 0 ? 'Aufwärmen läuft vor dem Training mit' : 'Heute ist nichts fällig'}</div>
                </div>
              ))}
              {info.load && (
                <CardRow
                  testid="reha-load-row" title={info.load.title} sub={info.load.after ? `${info.load.sub} · ${info.load.after}` : info.load.sub} compact
                  onClick={() => onNavigate?.('loadblock', { protocol: info.load.protocol })}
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
