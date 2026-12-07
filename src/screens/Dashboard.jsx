import React, { useEffect, useMemo, useState } from 'react'
import { db, getState, setState } from '../db/database'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  applyDeload, dismissDeload, planEntry, createActiveLogWithSelections, findActiveLog,
  getSwapCandidates, getDaySlots, lastWorkoutTs, pauseDeloadDue, startPauseDeload,
  startManualDeload, PAUSE_DELOAD_DAYS
} from '../logic/autoregulation'
import { exportBackup, backupOverdue, daysSince, localDate } from '../logic/backup'
import { formatWeight } from '../logic/equipment'
import { dayName, sessionTargets, allLoaded, currentFrequency, PROGRAM_LABELS } from '../logic/program'
import { rehabInEffect, inSlot, pausedSlotIds, replaceLabel, getProtocol } from '../logic/rehab'
import RehabTodayCard, { RehabPhaseRow, RehabWeekRow } from '../components/RehabTodayCard'
import { MorningPollView, SuggestionBannerView, CheckToast, useRehabCheck } from '../components/RehabCheck'
import AutoFinishNotices from '../components/AutoFinishNotices'
import { isStaleEmpty, restartEmptyLog } from '../logic/autoFinish'
import { IconAlert, IconChevronDown, IconChevronUp, IconDownload } from '../components/Icons'

const MUSCLE_GROUP_LABELS = {
  triceps: 'Trizeps',
  biceps: 'Bizeps',
  rear_delts_upper_back: 'Hintere Schulter / oberer Ruecken',
  core: 'Core',
  side_delts: 'Seitliche Schulter',
  calves: 'Waden',
  lats: 'Latissimus',
  chest_triceps: 'Brust / Trizeps',
}
const SWAP_GROUP_LABELS = {
  squat: 'Squat-Familie',
  bench: 'Bench-Familie',
  deadlift: 'Deadlift-Familie',
  press: 'Press-Familie',
  pull: 'Zug-Übungen',
}

function slotGroupLabel(slot) {
  if (slot.type === 'accessory') return MUSCLE_GROUP_LABELS[slot.muscleGroup] ?? 'Assistenz'
  return SWAP_GROUP_LABELS[slot.swapGroup] ?? 'Übung'
}

const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa']
function formatLastDate(date) {
  if (!date) return null
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(date))
  if (!m) return null
  const d = new Date(+m[1], +m[2] - 1, +m[3])
  return `${WD[d.getDay()]} ${m[3]}.${m[2]}.`
}

export default function Dashboard({ onNavigate }) {
  const [selections, setSelections] = useState({})
  const [showCustomize, setShowCustomize] = useState(false)
  const [starting, setStarting] = useState(false)
  const [startError, setStartError] = useState(null)

  const allExercises = useLiveQuery(() => db.exercises.toArray())
  // Kein Lade-Notfallwert: solange `program` undefined ist, steht der Plan nicht (planReady)
  const program = useLiveQuery(async () => (await db.appState.get('program'))?.value ?? 'sbs')
  // Reha-Zustand: null = nie eingeschaltet (geladen), undefined = lädt noch (→ planReady)
  const rehab = useLiveQuery(async () => (await db.appState.get('rehab'))?.value ?? null)
  const deloadSuggestions = useLiveQuery(async () => {
    const entry = await db.appState.get('deloadSuggestions')
    return entry?.value ?? []
  })
  // Woche/Tag und aktiver Log in EINER Abfrage: getrennt (useState-Defaults 6/1 + Effekt,
  // activeLog an [week, day]) war das Gate schon mit dem Ergebnis für (6,1) erfüllt.
  const session = useLiveQuery(async () => {
    const week = (await getState('currentWeek')) ?? 6
    const day = (await getState('currentDay')) ?? 1
    return { week, day, activeLog: await findActiveLog(week, day) }
  })
  const { week, day, activeLog } = session ?? {}
  const recentLogs = useLiveQuery(async () => {
    const all = await db.workoutLogs.toArray()
    return all
      .filter(l => l.completed)
      .sort((a, b) => (b.week * 10 + b.day) - (a.week * 10 + a.day))
  })
  const lastBackupAt = useLiveQuery(async () => (await db.appState.get('lastBackupAt'))?.value ?? null)
  const showBackupBanner = backupOverdue(lastBackupAt, recentLogs?.length ?? 0)

  // Pausen-Deload: Vorschlag nach >14 Tagen ohne Training bzw. Status der laufenden Phase
  const pauseDeload = useLiveQuery(async () => (await db.appState.get('pauseDeload'))?.value ?? null)
  const deloadPromptedFor = useLiveQuery(async () => (await db.appState.get('pauseDeloadPromptedFor'))?.value ?? null)
  const lastTs = useMemo(() => lastWorkoutTs(recentLogs ?? []), [recentLogs])
  const showPauseDeloadPrompt =
    session != null && !activeLog && recentLogs != null && pauseDeloadDue(lastTs, deloadPromptedFor, pauseDeload)
  const deloadFactor = pauseDeload?.factor ?? 1

  const slots = useMemo(
    () => (allExercises && program && day ? getDaySlots(allExercises, day, program, rehab) : []),
    [allExercises, day, program, rehab]
  )
  const rehabOn = rehabInEffect(program, rehab)
  const exerciseById = useMemo(
    () => Object.fromEntries((allExercises ?? []).map(e => [e.id, e])),
    [allExercises]
  )

  // Programm-spezifischer Schlüssel: SBS behält den alten Number-Key,
  // jedes weitere Programm bekommt sein eigenes Präfix (sonst überschreiben
  // sich die zuletzt gewählten Übungen zwischen PPL und Ganzkörper)
  // Reha-Plan hat eigene Auswahl (Slot-IDs unterscheiden sich vom Normalplan).
  const selKey = program === 'sbs' ? day : (rehabOn ? 'gkreha' : program) + day

  // Auswahl initialisieren: zuletzt verwendete Auswahl für diesen Tag übernehmen
  useEffect(() => {
    if (!allExercises || slots.length === 0) return
    let cancelled = false
    async function init() {
      const saved = (await getState('lastSelections')) ?? {}
      const daySaved = saved[selKey] ?? {}
      if (cancelled) return
      const next = {}
      const used = new Set()
      for (const slot of slots) {
        const candidates = getSwapCandidates(slot, allExercises, rehab, program)
        const wanted = candidates.find(e => e.id === daySaved[slot.id] && !used.has(e.id))
        const resolved = wanted ?? (!used.has(slot.id) ? slot : candidates.find(e => !used.has(e.id)) ?? slot)
        next[slot.id] = resolved.id
        used.add(resolved.id)
      }
      setSelections(next)
    }
    init()
    return () => { cancelled = true }
  }, [selKey, allExercises, slots, rehab])

  // Der Plan wird erst gezeigt, wenn ALLE Quellen geladen sind. Rechnet die Vorschau
  // mit Platzhaltern (noch keine Logs = Parität 0, kein Deload = Faktor 1), zeigt sie
  // ein anderes Schema als der Log, der beim Start entsteht — genau das sah aus wie
  // ein Wechsel von 3×3 auf 5×3 während der Einheit.
  const planReady = allLoaded(allExercises, recentLogs, pauseDeload, program, session, rehab)

  // Log-Reihenfolge ist bereits korrekt (per slotIndex gespeichert) — nicht nachsortieren:
  // `exercise.order` fehlt den PPL-Übungen (nur `pplOrder`) und ergäbe NaN.
  const workoutPreview = !planReady
    ? []
    : activeLog
    ? activeLog.exercises
      .map(exLog => {
        const exercise = exerciseById[exLog.exerciseId]
        if (!exercise) return null
        return {
          id: exLog.exerciseId,
          name: exercise.name,
          exercise,
          weight: exLog.weight,
          repsLabel: exLog.repsLabel,
          replaces: exLog.replaces,
          ...sessionTargets(exLog, exercise),
        }
      })
      .filter(Boolean)
    : slots.map(slot => {
        // Der Slot selbst trägt ggf. Reha-Felder (rehabReplaces) — Tausch-Wahl nicht
        const chosen = inSlot(selections[slot.id] === slot.id ? slot : (exerciseById[selections[slot.id]] ?? slot), slot)
        const preview = planEntry(chosen, program, recentLogs, deloadFactor, rehab)
        return {
          id: slot.id,
          name: chosen.name,
          order: slot.order,
          exercise: chosen,
          weight: preview.weight,
          repsPerSet: preview.repsPerSet,
          repsLabel: preview.repsLabel,
          replaces: preview.replaces,
          setGoal: preview.setGoal,
        }
      })

  // Reha: Rückstufungs-Banner (geht vor) ODER Morgenabfrage — nie beides (rehabCheck.morningPoll)
  const rehabCheck = useRehabCheck({
    program,
    rehab,
    plan: workoutPreview.map(e => ({ id: e.id, name: e.name, exercise: e.exercise })),
    // dieselbe Rechnung wie die Vorschau oben (planEntry): „Last −10 %“ nur bei echter Gewichtsänderung
    weightOf: (exercise, r) => planEntry(exercise, program, recentLogs, deloadFactor, r).weight,
    pending: !planReady,
  })

  async function handleConfirmDeload() {
    const ids = deloadSuggestions.map(s => s.exerciseId)
    await applyDeload(ids)
  }

  async function handleIgnoreDeload() {
    await dismissDeload(deloadSuggestions.map(s => s.exerciseId))
  }

  async function handleStartPauseDeload() {
    const freq = await currentFrequency()
    await startPauseDeload(freq)
  }

  /** "Nein danke" merkt sich das letzte Training — beim nächsten echten Training fragt die App wieder. */
  async function handleDeclinePauseDeload() {
    await setState('pauseDeloadPromptedFor', lastTs)
  }

  /** Selbst gewählter Wiedereinstieg nach Pause (Krankheit o. Ä.) — EINE Einheit mit −25 %. */
  async function handleStartManualDeload() {
    await startManualDeload()
  }


  async function handleStartWorkout() {
    if (starting || !planReady) return
    setStarting(true)
    try {
      const currentActiveLog = await findActiveLog(week, day)
      if (currentActiveLog && isStaleEmpty(currentActiveLog)) {
        // Alte leere Einheit fortsetzen: Startzeit/Datum neu (sonst Dauer ab dem Vortag, A5)
        await restartEmptyLog(currentActiveLog.id)
      }
      if (!currentActiveLog) {
        // Auswahl für das nächste Mal merken
        const saved = (await getState('lastSelections')) ?? {}
        await setState('lastSelections', { ...saved, [selKey]: selections })
        const created = await createActiveLogWithSelections(week, day, selections, program)
        if (!created) {
          setStartError(`Für ${dayName(day, program)} sind keine Übungen hinterlegt. Prüfe Programm und Frequenz in den Einstellungen.`)
          return
        }
      }
      setStartError(null)
      onNavigate('workout')
    } finally {
      setStarting(false)
    }
  }

  function handleSelectionChange(slotId, nextId) {
    setSelections(prev => ({ ...prev, [slotId]: nextId }))
  }

  const lastDateLabel = formatLastDate(recentLogs?.[0]?.date)
  const rehabSince = rehabOn && rehab.startedAt ? formatLastDate(localDate(new Date(rehab.startedAt))) : null
  const rehabPaused = rehabOn ? pausedSlotIds(rehab, day).map(id => exerciseById[id]?.name ?? id) : []

  const swappableSlots = slots.filter(
    slot => allExercises && getSwapCandidates(slot, allExercises, rehab, program).length > 1
  )

  return (
    <div className="screen">
      <div className="screen-content">
        {/* Reha-Schalter + Kurzblock „Reha heute“: eine Karte, erstes Element der Startseite (E1, B3) */}
        <RehabTodayCard
          program={program}
          rehab={rehab}
          activeLog={activeLog}
          ready={planReady}
          onOpen={mode => onNavigate('rehab', { mode })}
          onNavigate={onNavigate}
        />

        {/* Header */}
        <div className={rehabOn ? 'mb-3' : 'mb-5'}>
          <h1 className="text-white num">
            {!planReady
              ? '…'
              : rehabOn
                ? `Reha · Phase ${rehab.phase ?? 1} · ${dayName(day, activeLog?.program ?? program)}`
                : `Woche ${week} · ${dayName(day, activeLog?.program ?? program)}`}
          </h1>
          <p className="text-muted text-sm mt-1">
            {rehabOn
              ? `Woche ${week}${rehabSince ? ` · seit ${rehabSince}` : ''}`
              : <>{PROGRAM_LABELS[program]}{lastDateLabel ? ` · Letztes Training ${lastDateLabel}` : ''}</>}
          </p>
        </div>

        {/* Reha: Rückstufungs-Banner oder Morgenabfrage (UX 05/06, nie zusammen) */}
        {rehabCheck.showBanner && (
          <SuggestionBannerView view={rehabCheck.view} onChoose={rehabCheck.choose} />
        )}
        {rehabCheck.showPoll && <MorningPollView onAnswer={rehabCheck.answer} />}

        {/* Auto-Ende: Info nach automatischem Abschluss / Hinweis auf leere Alt-Einheit */}
        {planReady && <AutoFinishNotices activeLog={activeLog} onResume={handleStartWorkout} />}

        {/* Pausen-Deload: Vorschlag nach langer Trainingspause */}
        {showPauseDeloadPrompt && (
          <div className="card mb-4">
            <div className="flex items-start gap-3">
              <span className="text-sky-300 flex-shrink-0 mt-0.5"><IconAlert size={20} /></span>
              <div className="flex-1">
                <div className="text-sky-300 font-medium text-sm mb-1">
                  {daysSince(lastTs)} Tage Pause erkannt
                </div>
                <div className="text-xs text-muted mb-3">
                  Nach mehr als {PAUSE_DELOAD_DAYS} Tagen ohne Training empfiehlt sich eine Deload-Woche
                  mit −10 % Gewicht. Dein Training Max bleibt gespeichert, danach geht es automatisch
                  wieder bei 100 % weiter.
                </div>
                <div className="flex gap-2">
                  <button
                    className="flex-1 h-10 rounded-full bg-white text-black text-sm font-semibold active:scale-[.98] transition-transform"
                    onClick={handleStartPauseDeload}
                  >
                    Deload-Woche starten
                  </button>
                  <button
                    className="h-10 px-4 rounded-full text-muted text-sm font-medium active:scale-[.98] transition-transform"
                    onClick={handleDeclinePauseDeload}
                  >
                    Nein danke
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Laufende Deload-Woche (automatisch nach Pause ODER manuell gewählt) */}
        {pauseDeload && (
          <div className="card mb-4 text-xs text-muted">
            {pauseDeload.manual ? 'Wiedereinstiegs-Deload aktiv' : 'Deload-Woche aktiv'} — noch {pauseDeload.remainingSessions} Einheit
            {pauseDeload.remainingSessions === 1 ? '' : 'en'} mit
            {' '}−{Math.round((1 - pauseDeload.factor) * 100)} % Gewicht. Training Max ist eingefroren.
          </div>
        )}

        {/* Deload-Banner */}
        {!showPauseDeloadPrompt && deloadSuggestions?.length > 0 && (
          <div className="card mb-4">
            <div className="flex items-start gap-3">
              <span className="text-amber-300 flex-shrink-0 mt-0.5"><IconAlert size={20} /></span>
              <div className="flex-1">
                <div className="text-amber-300 font-medium text-sm mb-1">Deload empfohlen</div>
                <div className="text-xs text-muted mb-3">
                  <span className="font-medium text-muted">
                    {deloadSuggestions.map(s => s.exerciseName).join(', ')}
                  </span>
                  {' '}zeigt 2× hintereinander TM-Absenkung. Ein Deload (−10% TM) kann helfen.
                </div>
                <div className="flex gap-2">
                  <button
                    className="flex-1 h-10 rounded-full bg-white text-black text-sm font-semibold active:scale-[.98] transition-transform"
                    onClick={handleConfirmDeload}
                  >
                    Deload durchführen (−10%)
                  </button>
                  <button
                    className="h-10 px-4 rounded-full text-muted text-sm font-medium active:scale-[.98] transition-transform"
                    onClick={handleIgnoreDeload}
                  >
                    Ignorieren
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Backup-Hinweis */}
        {showBackupBanner && (
          <div className="card mb-4">
            <div className="flex items-center gap-3">
              <span className="text-muted flex-shrink-0"><IconDownload size={18} /></span>
              <div className="flex-1 text-xs text-muted">
                {daysSince(lastBackupAt) === null
                  ? 'Deine Trainingsdaten wurden noch nie gesichert.'
                  : `Letztes Backup vor ${daysSince(lastBackupAt)} Tagen.`}
                {' '}Ein Backup schützt vor Datenverlust im Browser.
              </div>
              <button
                onClick={() => exportBackup()}
                className="h-9 px-4 rounded-full bg-white text-black text-xs font-semibold active:scale-[.98] transition-transform flex-shrink-0"
              >
                Jetzt sichern
              </button>
            </div>
          </div>
        )}

        {/* Aktuelle Einheit */}
        <div>
          {!planReady && (
            <div className="mb-4 text-xs text-faint">Plan wird geladen…</div>
          )}

          {workoutPreview.length > 0 && (
            <div className="card !mb-0 !py-1">
              <div className="flex justify-between items-baseline pt-3 pb-1.5">
                <h2 className="text-base font-medium text-white">Heute, {workoutPreview.length} Übungen</h2>
              </div>
              {workoutPreview.map(e => (
                <div key={e.id} className="flex justify-between items-center min-h-[48px] border-t border-rule first-of-type:border-t-0">
                  <div className="min-w-0 pr-3">
                    <div className="text-sm font-medium text-white truncate">{e.name}</div>
                    <div className="text-xs text-faint mt-0.5 num">
                      {e.setGoal} Sätze × {e.repsLabel ?? e.repsPerSet} Wdh
                      {e.replaces && <> · ersetzt {replaceLabel(rehab, e.replaces, exerciseById[e.replaces]?.name)}</>}
                    </div>
                  </div>
                  <span className={`text-base font-medium num whitespace-nowrap ${e.exercise?.type === 'main' ? 'text-primary' : 'text-white'}`}>
                    {formatWeight(e.exercise, e.weight)}
                  </span>
                </div>
              ))}
              {rehabPaused.length > 0 && (
                <div className="border-t border-rule py-3 text-xs text-faint">
                  Pausiert in Phase {rehab.phase ?? 1}: {rehabPaused.join(', ')}
                </div>
              )}
            </div>
          )}

          {activeLog && (
            <div className="mt-3 text-xs text-muted bg-surface rounded-2xl px-4 py-3">
              Aktive Einheit erkannt. Beim Starten wird diese Einheit fortgesetzt.
            </div>
          )}

          <button className="btn-primary mt-4"
            onClick={handleStartWorkout} disabled={starting || !planReady}>
            {starting
              ? 'Training wird gestartet...'
              : <>{activeLog ? 'Training fortsetzen' : 'Training starten'}</>}
          </button>

          {startError && (
            <div className="mt-3 text-xs text-negative bg-surface rounded-2xl px-4 py-3">
              {startError}
            </div>
          )}

          {/* Wochenpunkte + Serie ab Phase 2 unter dem Start-Knopf (Falz, C3) */}
          {planReady && rehabOn && (rehab.phase ?? 1) >= 2 && (rehab.phase ?? 1) < 3 && <RehabWeekRow rehab={rehab} />}

          {/* Phase + Kriterien: eigene Zeile unter dem Start-Knopf (UX B3, Falz) */}
          {planReady && rehabOn && <RehabPhaseRow rehab={rehab} onNavigate={onNavigate} />}

          {/* Schmerzregel als Fußzeile unter dem Start-Knopf (UX B3: hält den Knopf über dem Falz) */}
          {rehabOn && !rehabCheck.showBanner && !rehabCheck.showPoll && (
            <p className="text-[13px] text-muted mt-3 leading-snug">
              Schmerzregel: beim Üben höchstens{' '}
              <span className="text-white font-medium">{getProtocol(rehab).painLimit} von 10</span>,
              am nächsten Morgen nicht schlechter.
            </p>
          )}

          {/* Ghost-Aktionen: Übungen anpassen + Wiedereinstiegs-Deload */}
          <div className="flex justify-between items-center mt-1">
            {planReady && !activeLog && swappableSlots.length > 0 ? (
              <button
                onClick={() => setShowCustomize(p => !p)}
                className="h-11 flex items-center gap-1.5 text-sm font-medium text-white"
              >
                Übungen anpassen
                {showCustomize ? <IconChevronUp size={14} /> : <IconChevronDown size={14} />}
              </button>
            ) : <span />}
            {!activeLog && !pauseDeload && !showPauseDeloadPrompt && (
              <button
                className="h-11 text-sm font-medium text-muted"
                onClick={handleStartManualDeload}
              >
                Nach Pause: −25 %
              </button>
            )}
          </div>

          {planReady && !activeLog && swappableSlots.length > 0 && showCustomize && (
            <div className="mt-2 space-y-2">
              {swappableSlots.map(slot => {
                const candidates = getSwapCandidates(slot, allExercises, rehab, program)
                const selected = selections[slot.id] ?? slot.id
                return (
                  <div key={slot.id} className="bg-surface rounded-2xl px-4 py-3">
                    <div className="text-xs text-faint mb-1">{slotGroupLabel(slot)}</div>
                    <select
                      value={selected}
                      onChange={e => handleSelectionChange(slot.id, e.target.value)}
                      className="w-full bg-raised text-white px-3 py-2 rounded-xl text-sm outline-none"
                    >
                      {candidates.map(option => {
                        const chosenElsewhere = Object.entries(selections).some(
                          ([sId, id]) => sId !== slot.id && id === option.id
                        )
                        const isCurrent = selected === option.id
                        const preview = planEntry(inSlot(option, slot), program, recentLogs, deloadFactor, rehab)
                        return (
                          <option key={option.id} value={option.id} disabled={chosenElsewhere && !isCurrent}>
                            {option.name} — {formatWeight(option, preview.weight)} · {preview.repsLabel ?? preview.repsPerSet}×{preview.setGoal}
                          </option>
                        )
                      })}
                    </select>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        {/* Letzte Einheiten */}
        {recentLogs && recentLogs.length > 0 && (
          <div className="mt-5">
            <h2 className="text-base font-medium text-white mb-2">
              Letzte Einheiten
            </h2>
            <div className="card !py-1">
              {recentLogs.slice(0, 3).map(log => (
                <div key={log.id} className="flex justify-between items-center min-h-[52px] border-t border-rule first:border-t-0">
                  <div>
                    <div className="text-sm font-medium text-white">
                      Woche {log.week} · {dayName(log.day, log.program ?? 'sbs')}
                    </div>
                    <div className="text-xs text-faint num">{log.date}</div>
                  </div>
                  <div className="text-muted text-sm num">
                    {log.exercises?.filter(e => e.setsCompleted !== null).length} Übungen
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Stats */}
        <div className="grid grid-cols-2 bg-surface rounded-2xl mt-3">
          <div className="px-4 py-3">
            <div className="text-xs text-faint">Aktuelle Woche</div>
            <div className="text-base font-medium num mt-0.5">{week ?? '–'}</div>
          </div>
          <div className="px-4 py-3 border-l border-rule">
            <div className="text-xs text-faint">Einheiten gesamt</div>
            <div className="text-base font-medium num mt-0.5">{recentLogs?.length ?? '–'}</div>
          </div>
        </div>
      </div>
      <CheckToast text={rehabCheck.toast} onUndo={rehabCheck.canUndo ? rehabCheck.undo : undefined} />
    </div>
  )
}
