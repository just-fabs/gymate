import React, { useEffect, useState } from 'react'
import { db } from '../db/database'
import { useLiveQuery } from 'dexie-react-hooks'
import { findActiveLog } from '../logic/autoregulation'
import { PLATE_SIZES, DEFAULT_PLATE_COUNTS } from "../logic/plateCalculator"
import { PLATE_GREYS } from "../components/BarbellView"
import { calcBMR } from '../logic/calories'
import { exportBackup, daysSince, getLocalBackup, restoreLocalBackup, withoutBackupKeys, resetProgress as resetProgressData, EMPTY_BODY_DATA } from '../logic/backup'
import { IconCheck, IconAlert, IconDownload, IconUpload, IconLock } from '../components/Icons'
import ProgramSwitch from '../components/ProgramSwitch'
import { primeAudio, beep } from '../logic/pause'
import { allowedFrequencies, normalizeSchedule } from '../logic/program'
import { isTmFrozen } from '../logic/rehab'
import { isValidWeight } from '../logic/equipment'
import { DEFAULT_PAUSE_DURATIONS } from '../db/database'
import { version as APP_VERSION } from '../../package.json'

function TMInput({ exercise, onUpdate, frozen = false }) {
  const [val, setVal] = useState(exercise.trainingMax)

  async function save() {
    const num = parseFloat(val)
    if (frozen) return
    if (!isValidWeight(exercise, num) || num === exercise.trainingMax) return
    await db.exercises.update(exercise.id, { trainingMax: num })
    onUpdate()
  }

  return (
    <div className="flex items-center justify-between bg-raised rounded-xl px-3 py-2">
      <div>
        <div className="text-sm text-white font-medium">{exercise.name}</div>
        <div className="text-xs text-faint">{exercise.type}</div>
        {frozen && (
          <div className="text-xs text-faint flex items-center gap-1 mt-0.5">
            <IconLock size={12} /> eingefroren während Reha
          </div>
        )}
      </div>
      <div className="flex items-center gap-2">
        <input
          type="number"
          value={val}
          onChange={e => setVal(e.target.value)}
          onBlur={save}
          disabled={frozen}
          aria-label={frozen ? `${exercise.name}: TM eingefroren während Reha` : undefined}
          className="w-20 bg-surface-2 text-white text-right px-2 py-1 rounded-lg
                     border border-rule text-sm outline-none focus:border-white/40
                     disabled:opacity-40"
          step="2.5"
          min="0"
        />
        <span className="text-faint text-sm">kg</span>
      </div>
    </div>
  )
}

// ─── Scheiben-Zeile ───────────────────────────────────────────────────────────
function PlateRow({ size, count, onChange }) {
  const color = PLATE_GREYS[size]
  return (
    <div className="flex items-center justify-between bg-raised rounded-xl px-3 py-2">
      <div className="flex items-center gap-3">
        {/* Scheiben-Vorschau */}
        <div
          className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-semibold"
          style={{ backgroundColor: color.bg, color: color.text }}
        >
          {size}
        </div>
        <span className="text-white font-medium text-sm">{size} kg</span>
      </div>
      {/* Stepper */}
      <div className="flex items-center gap-3">
        <button
          className="stepper-btn"
          onClick={() => onChange(Math.max(0, count - 2))}
        >−</button>
        <span className="text-white font-semibold w-6 text-center">{count}</span>
        <button
          className="stepper-btn"
          onClick={() => onChange(count + 2)}
        >+</button>
      </div>
    </div>
  )
}

export default function Einstellungen() {
  const [program, setProgram]             = useState('sbs')
  const [frequency, setFrequency]         = useState(3)
  const [barbellWeight, setBarbellWeight] = useState(20)
  const [plateCounts, setPlateCounts]     = useState(DEFAULT_PLATE_COUNTS)
  const [pauseEnabled, setPauseEnabled]   = useState(true)
  const [pauseSound, setPauseSound]       = useState(true)
  const [pauseDurations, setPauseDurations] = useState(DEFAULT_PAUSE_DURATIONS)
  const [bodyData, setBodyData] = useState(EMPTY_BODY_DATA)
  const [liftGoals, setLiftGoals] = useState({})
  const [autoBackup, setAutoBackup] = useState(true)
  const [saved, setSaved] = useState(false)
  const [tick, setTick]   = useState(0)

  useEffect(() => {
    async function load() {
      const f  = await db.appState.get('frequency')
      const bw = await db.appState.get('barbellWeight')
      const pc = await db.appState.get('plateCounts')
      const pe = await db.appState.get('pauseTimerEnabled')
      const pd = await db.appState.get('pauseTimerDurations')
      const bd = await db.appState.get('bodyData')
      const lg = await db.appState.get('liftGoals')
      const ab = await db.appState.get('autoBackupEnabled')
      const pr = await db.appState.get('program')
      const ps = await db.appState.get('pauseSoundEnabled')
      // Immer setzen (mit Default), nicht nur wenn vorhanden: nach Reset/Import
      // darf kein Wert aus dem alten Bestand stehen bleiben.
      setPauseSound(ps?.value ?? true)
      setProgram(pr?.value ?? 'sbs')
      setFrequency(f?.value ?? 3)
      setBarbellWeight(bw?.value ?? 20)
      setPlateCounts(pc?.value ?? DEFAULT_PLATE_COUNTS)
      setPauseEnabled(pe?.value ?? true)
      setPauseDurations(pd?.value ?? DEFAULT_PAUSE_DURATIONS)
      setBodyData({ ...EMPTY_BODY_DATA, ...bd?.value })
      setLiftGoals(lg?.value ?? {})
      setAutoBackup(ab?.value ?? true)
    }
    load()
  }, [tick]) // tick: Reset/Import laden den Zustand neu

  const exercises = useLiveQuery(() => db.exercises.toArray(), [tick])
  const lastBackupAt = useLiveQuery(async () => (await db.appState.get('lastBackupAt'))?.value ?? null)
  const lastLocalSnapshotAt = useLiveQuery(async () => (await db.appState.get('lastLocalSnapshotAt'))?.value ?? null)
  // Aktive (unvollständige) Einheit — sperrt den Programmwechsel wie im Dashboard,
  // sonst verwaist der Log beim Wechsel auf ein anderes Tages-Schema.
  const activeLog = useLiveQuery(async () => {
    const w = (await db.appState.get('currentWeek'))?.value ?? 1
    const d = (await db.appState.get('currentDay'))?.value ?? 1
    return findActiveLog(w, d)
  })
  // Aktiver Reha-Modus sperrt den Programmwechsel: Reha gilt nur im Ganzkörperplan —
  // erst auf der Startseite ausschalten (statt still den Plan zu wechseln).
  const rehabState = useLiveQuery(async () => (await db.appState.get('rehab'))?.value ?? null)
  const rehabActive = rehabState?.active === true
  // Nur Frequenzen mit belegten Tagen — Tag 4–6 ohne Übungen wäre eine Sackgasse
  const frequencyOptions = exercises ? allowedFrequencies(exercises, program) : [3]
  const mainExercises  = exercises?.filter(e => e.type === 'main') ?? []
  const otherExercises = exercises?.filter(e => e.type !== 'main') ?? []

  function flash() {
    setSaved(true)
    setTimeout(() => setSaved(false), 1500)
  }

  async function saveProgram(next) {
    if (activeLog || rehabActive) return
    setProgram(next)
    await db.appState.put({ key: 'program', value: next })
    if (next === 'sbs') {
      // Rückwechsel: die gemerkte SBS-Frequenz wiederherstellen.
      const prev = (await db.appState.get('previousFrequency'))?.value
      if (prev) {
        await db.appState.put({ key: 'frequency', value: prev })
        await db.appState.delete('previousFrequency')
      }
    } else {
      // SBS-Frequenz EINMALIG merken, damit sie beim Rückwechsel wieder da ist.
      // Nur setzen, wenn noch keine gemerkt ist — sonst überschreibt der Wechsel
      // PPL → Ganzkörper den SBS-Wert mit der PPL-Frequenz (3).
      const stored = await db.appState.get('previousFrequency')
      if (!stored && frequency !== 3) await db.appState.put({ key: 'previousFrequency', value: frequency })
    }
    // Frequenz auf das Programm einschränken (PPL = 3) und currentDay klemmen
    setFrequency(await normalizeSchedule())
    flash()
  }

  async function saveFrequency(val) {
    if (!frequencyOptions.includes(val)) return
    await db.appState.put({ key: 'frequency', value: val })
    setFrequency(await normalizeSchedule()) // klemmt currentDay auf ≤ Frequenz
    flash()
  }

  async function saveBarbellWeight(val) {
    const num = parseFloat(val)
    if (isNaN(num) || num < 0) return
    setBarbellWeight(num)
    await db.appState.put({ key: 'barbellWeight', value: num })
    flash()
  }

  async function savePlateCount(size, count) {
    const updated = { ...plateCounts, [size]: count }
    setPlateCounts(updated)
    await db.appState.put({ key: 'plateCounts', value: updated })
    flash()
  }

  async function togglePauseEnabled() {
    const val = !pauseEnabled
    setPauseEnabled(val)
    await db.appState.put({ key: 'pauseTimerEnabled', value: val })
    flash()
  }

  async function togglePauseSound() {
    const val = !pauseSound
    setPauseSound(val)
    await db.appState.put({ key: 'pauseSoundEnabled', value: val })
    if (val) { primeAudio(); beep(1) } // direkt im Klick: Hörprobe + AudioContext entsperren
    flash()
  }

  function updatePauseDuration(key, rawVal) {
    const num = parseInt(rawVal)
    if (isNaN(num) || num < 0) return
    setPauseDurations(prev => ({ ...prev, [key]: num }))
  }

  // Beim Speichern (nicht beim Tippen) auf mindestens 15 s heben — 0 s wäre kein Timer,
  // ein Zwischenstand beim Tippen soll aber nicht blockiert werden.
  async function savePauseDurations(next = pauseDurations) {
    const clamped = Object.fromEntries(
      Object.entries(next).map(([k, v]) => [k, Math.max(15, Number(v) || 0)])
    )
    setPauseDurations(clamped)
    await db.appState.put({ key: 'pauseTimerDurations', value: clamped })
    flash()
  }

  function updateBodyField(key, rawVal) {
    const num = parseFloat(rawVal)
    setBodyData(prev => ({ ...prev, [key]: isNaN(num) || num <= 0 ? null : num }))
  }

  async function saveBodyData(next = bodyData) {
    await db.appState.put({ key: 'bodyData', value: next })
    flash()
  }

  async function saveSex(sex) {
    const next = { ...bodyData, sex }
    setBodyData(next)
    await saveBodyData(next)
  }

  function updateLiftGoal(exerciseId, rawVal) {
    const num = parseFloat(rawVal)
    setLiftGoals(prev => ({ ...prev, [exerciseId]: isNaN(num) || num <= 0 ? null : num }))
  }

  async function saveLiftGoals() {
    await db.appState.put({ key: 'liftGoals', value: liftGoals })
    flash()
  }

  async function toggleAutoBackup() {
    const val = !autoBackup
    setAutoBackup(val)
    await db.appState.put({ key: 'autoBackupEnabled', value: val })
    flash()
  }

  async function handleExport() {
    await exportBackup()
    flash()
  }

  async function handleRestoreLocal() {
    const snapshot = await getLocalBackup()
    if (!snapshot) { flash(); return } // keine lokale Sicherung
    const ok = window.confirm(
      `Lokalen Backup-Stand wiederherstellen? (${snapshot.logs.length} Einheiten, Stand ${snapshot.exportDate.slice(0,10)})`
    )
    if (!ok) return
    await restoreLocalBackup(snapshot)
    setTick(t => t + 1)
    flash()
  }

  // ─── Import ──────────────────────────────────────────────────────────────
  async function importData(e) {
    const input = e.target
    const file = input.files?.[0]
    if (!file) return
    try {
      const text = await file.text()
      const data = JSON.parse(text)

      // Erst vollständig prüfen, dann erst Daten anfassen: ein ungültiges Backup
      // darf den vorhandenen Bestand nicht zerstören.
      const exercises = data.exercises
      const logs = data.logs
      // Alt-Exporte enthalten noch verschachtelte localBackup-Ketten — nicht zurückschreiben
      const state = withoutBackupKeys(data.state ?? [])
      if (!Array.isArray(exercises) || !Array.isArray(logs) || !Array.isArray(state)) {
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

      const count = `${exercises.length} Übungen, ${logs.length} Einheiten`
      if (!confirm(`Backup importieren (${count})?\n\nAlle aktuellen Trainingsdaten in dieser App werden dabei ersetzt.`)) return

      // Alles in einer Transaktion: schlägt ein Schritt fehl, rollt Dexie zurück
      // und der bisherige Datenbestand bleibt erhalten.
      await db.transaction('rw', db.exercises, db.workoutLogs, db.appState, async () => {
        await db.exercises.clear()
        await db.workoutLogs.clear()
        await db.appState.clear()
        // bulkPut statt bulkAdd: doppelte Keys im Backup würden sonst einen
        // ConstraintError werfen und die ganze Transaktion zurückrollen.
        await db.exercises.bulkPut(exercises)
        if (logs.length) await db.workoutLogs.bulkPut(logs)
        if (state.length) await db.appState.bulkPut(state)
      })

      setTick(t => t + 1)
      alert('Import erfolgreich!')
    } catch (err) {
      alert('Import fehlgeschlagen: ' + err.message + '\n\nDeine bisherigen Daten sind unverändert.')
    } finally {
      // Zurücksetzen, damit dieselbe Datei erneut gewählt werden kann
      input.value = ''
    }
  }

  // ─── Reset ───────────────────────────────────────────────────────────────
  async function resetProgress() {
    if (!confirm(
      'Gesamten Trainingsfortschritt löschen?\n\n' +
      'Betrifft: Einheiten, lokale Sicherung, Körperdaten, Gewichtsverlauf und alle Training Maxes ' +
      '(zurück auf Startwerte). Kann nicht rückgängig gemacht werden.'
    )) return
    await resetProgressData()
    setTick(t => t + 1)
    alert('Fortschritt wurde zurückgesetzt.')
  }

  return (
    <div className="screen">
      <div className="screen-content">
        <div className="flex justify-between items-center mb-4">
          <h1 className="text-white">Einstellungen</h1>
          {saved && (
            <span className="text-positive text-sm animate-pulse flex items-center gap-1">
              <IconCheck size={13} /> Gespeichert
            </span>
          )}
        </div>

        {/* Trainingsprogramm */}
        <div className="card mb-3">
          <h2 className="text-base font-medium text-white mb-3">Trainingsprogramm</h2>
          <ProgramSwitch program={program} onChange={saveProgram} disabled={!!activeLog || !!rehabActive} />
          {rehabActive && !activeLog && (
            <div className="text-xs text-faint mt-1 text-center">
              Reha-Modus läuft — Programmwechsel erst nach dem Ausschalten (Startseite)
            </div>
          )}
          {activeLog && (
            <div className="text-xs text-faint mt-1 text-center">
              Programmwechsel erst nach Abschluss/Verwerfen der aktiven Einheit
            </div>
          )}
        </div>

        {/* Trainingsfrequenz */}
        <div className="card mb-3">
          <h2 className="text-base font-medium text-white mb-3">Trainingsfrequenz</h2>
          <div className="grid grid-cols-4 gap-2">
            {frequencyOptions.map(f => (
              <button
                key={f}
                onClick={() => saveFrequency(f)}
                className={`py-2 rounded-xl font-semibold text-sm transition-all
                  ${frequency === f
                    ? 'bg-white text-black'
                    : 'bg-raised text-muted'}`}
              >
                {f}×
              </button>
            ))}
          </div>
          {program === 'ppl' && (
            <div className="text-xs text-faint mt-2 text-center">
              PPL = 3 Tage (Push/Pull/Legs)
            </div>
          )}
          {program === 'gk' && (
            <div className="text-xs text-faint mt-2 text-center">
              Ganzkörper = 2 Tage (A/B) · bei 1×/Woche wechseln A und B automatisch
            </div>
          )}
        </div>

        {/* Körperdaten */}
        <div className="card mb-3">
          <h2 className="text-base font-medium text-white mb-1">Körperdaten</h2>
          <p className="text-xs text-faint mb-3">
            Grundlage für die Kalorienschätzung nach jeder Einheit (Grundumsatz nach Mifflin-St-Jeor).
          </p>

          <div className="space-y-2">
            {[
              { key: 'weightKg', label: 'Körpergewicht', unit: 'kg',    step: '0.5' },
              { key: 'heightCm', label: 'Größe',         unit: 'cm',    step: '1' },
              { key: 'age',      label: 'Alter',         unit: 'Jahre', step: '1' },
            ].map(({ key, label, unit, step }) => (
              <div key={key} className="flex items-center justify-between bg-raised rounded-xl px-3 py-2">
                <span className="text-sm text-white font-medium">{label}</span>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    value={bodyData[key] ?? ''}
                    onChange={e => updateBodyField(key, e.target.value)}
                    onBlur={() => saveBodyData()}
                    className="w-20 bg-surface-2 text-white text-right px-2 py-1 rounded-lg
                               border border-rule text-sm outline-none focus:border-white/40"
                    step={step}
                    min="0"
                  />
                  <span className="text-faint text-sm w-10">{unit}</span>
                </div>
              </div>
            ))}

            <div className="flex items-center justify-between bg-raised rounded-xl px-3 py-2">
              <span className="text-sm text-white font-medium">Geschlecht</span>
              <div className="flex gap-1 bg-surface-2 rounded-xl p-1">
                {[
                  { value: 'male',   label: 'Männlich' },
                  { value: 'female', label: 'Weiblich' },
                ].map(({ value, label }) => (
                  <button
                    key={value}
                    onClick={() => saveSex(value)}
                    className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all
                      ${bodyData.sex === value ? 'bg-white text-black' : 'text-muted'}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {calcBMR(bodyData) !== null && (
            <div className="mt-3 text-xs text-muted bg-raised rounded-xl px-3 py-2">
              Geschätzter Grundumsatz: <span className="text-white font-semibold">{Math.round(calcBMR(bodyData))} kcal/Tag</span>
            </div>
          )}
        </div>

        {/* ─── Hantelscheibenrechner ─── */}
        <div className="card mb-3">
          <h2 className="text-base font-medium text-white mb-1">Hantelscheibenrechner</h2>
          <p className="text-xs text-faint mb-3">
            Anzahl in Schritten von 2 (je Seite eine). Stangengewicht gilt für alle Übungen.
          </p>

          {/* Stangengewicht */}
          <div className="flex items-center justify-between bg-raised rounded-xl px-3 py-2 mb-3">
            <span className="text-sm text-white font-medium">Stangengewicht</span>
            <div className="flex items-center gap-2">
              <input
                type="number"
                value={barbellWeight}
                onChange={e => saveBarbellWeight(e.target.value)}
                className="w-16 bg-surface-2 text-white text-right px-2 py-1 rounded-lg
                           border border-rule text-sm outline-none focus:border-white/40"
                step="1"
                min="0"
              />
              <span className="text-faint text-sm">kg</span>
            </div>
          </div>

          {/* Scheiben */}
          <div className="space-y-2">
            {PLATE_SIZES.map(size => (
              <PlateRow
                key={size}
                size={size}
                count={plateCounts[size] ?? 0}
                onChange={count => savePlateCount(size, count)}
              />
            ))}
          </div>
        </div>

        {/* Pausentimer */}
        <div className="card mb-3">
          <h2 className="text-base font-medium text-white mb-3">Pausentimer</h2>

          {/* Toggle */}
          <div className="flex items-center justify-between mb-3">
            <div>
              <div className="text-sm text-white">Automatisch starten</div>
              <div className="text-xs text-faint">Startet nach jedem Arbeitssatz</div>
            </div>
            <button
              onClick={togglePauseEnabled}
              className={`w-12 h-6 rounded-full transition-all relative flex-shrink-0
                ${pauseEnabled ? 'bg-white' : 'bg-active'}`}
            >
              <div className={`absolute top-1 w-4 h-4 rounded-full transition-all
                ${pauseEnabled ? 'left-7 bg-black' : 'left-1 bg-muted'}`}
              />
            </button>
          </div>

          {/* Ton-Toggle */}
          <div className="flex items-center justify-between mb-3">
            <div>
              <div className="text-sm text-white">Ton bei Pausenende</div>
              <div className="text-xs text-faint">Zusätzlich zur Vibration (Handy nicht stumm)</div>
            </div>
            <button
              onClick={togglePauseSound}
              className={`w-12 h-6 rounded-full transition-all relative flex-shrink-0
                ${pauseSound ? 'bg-white' : 'bg-active'}`}
            >
              <div className={`absolute top-1 w-4 h-4 rounded-full transition-all
                ${pauseSound ? 'left-7 bg-black' : 'left-1 bg-muted'}`}
              />
            </button>
          </div>

          {/* Zeiten */}
          <div className="space-y-2">
            {[
              { key: 'main',      label: 'Haupthebungen',  hint: 'empf. 3–5 min' },
              { key: 'variation', label: 'Variationen',    hint: 'empf. 2–3 min' },
              { key: 'accessory', label: 'Accessories',    hint: 'empf. 1–2 min' },
            ].map(({ key, label, hint }) => (
              <div key={key} className="flex items-center justify-between bg-raised rounded-xl px-3 py-2">
                <div>
                  <div className="text-sm text-white">{label}</div>
                  <div className="text-xs text-faint">{hint}</div>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    value={pauseDurations[key]}
                    onChange={e => updatePauseDuration(key, e.target.value)}
                    onBlur={() => savePauseDurations()}
                    className="w-16 bg-surface-2 text-white text-right px-2 py-1 rounded-lg
                               border border-rule text-sm outline-none focus:border-white/40"
                    step="15"
                    min="0"
                  />
                  <span className="text-faint text-sm">s</span>
                </div>
              </div>
            ))}
          </div>

          <div className="text-xs text-faint mt-2 flex items-center justify-between gap-2">
            <span>Die Preset-Buttons im Training zeigen immer drei verschiedene Zeiten.</span>
            <button
              onClick={() => savePauseDurations(DEFAULT_PAUSE_DURATIONS)}
              className="px-3 py-1.5 rounded-lg bg-raised text-muted text-xs font-semibold active:scale-95 transition-all flex-shrink-0"
            >
              Standardwerte
            </button>
          </div>
        </div>

        {/* Kraftziele */}
        <div className="card mb-3">
          <h2 className="text-base font-medium text-white mb-1">Kraftziele</h2>
          <p className="text-xs text-faint mb-3">
            Ziel-e1RM pro Haupthebung. Der Fortschritt-Tab zeigt dir, wie nah du dran bist.
          </p>
          <div className="space-y-2">
            {mainExercises.map(ex => (
              <div key={ex.id} className="flex items-center justify-between bg-raised rounded-xl px-3 py-2">
                <span className="text-sm text-white font-medium">{ex.name}</span>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    value={liftGoals[ex.id] ?? ''}
                    onChange={e => updateLiftGoal(ex.id, e.target.value)}
                    onBlur={saveLiftGoals}
                    placeholder="–"
                    className="w-20 bg-surface-2 text-white text-right px-2 py-1 rounded-lg
                               border border-rule text-sm outline-none focus:border-white/40"
                    step="2.5"
                    min="0"
                  />
                  <span className="text-faint text-sm">kg</span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Training Maxes – Haupthebungen */}
        <div className="card mb-3">
          <h2 className="text-base font-medium text-white mb-3">Training Maxes — Haupthebungen</h2>
          <div className="space-y-2">
            {mainExercises.map(ex => (
              <TMInput key={`${ex.id}:${ex.trainingMax}`} frozen={isTmFrozen(rehabState, ex.id)} exercise={ex} onUpdate={() => setTick(t => t + 1)} />
            ))}
          </div>
        </div>

        {/* Training Maxes – Sonstige */}
        <div className="card mb-3">
          <h2 className="text-base font-medium text-white mb-3">Training Maxes — Hilfsübungen</h2>
          <div className="space-y-2">
            {otherExercises.map(ex => (
              <TMInput key={`${ex.id}:${ex.trainingMax}`} frozen={isTmFrozen(rehabState, ex.id)} exercise={ex} onUpdate={() => setTick(t => t + 1)} />
            ))}
          </div>
        </div>

        {/* Datensicherung */}
        <div className="card mb-3">
          <h2 className="text-base font-medium text-white mb-1">Datensicherung</h2>
          <p className="text-xs text-faint mb-3">
            {daysSince(lastBackupAt) === null
              ? 'Noch kein Backup exportiert.'
              : daysSince(lastBackupAt) === 0
                ? 'Letzter Export: heute.'
                : `Letzter Export: vor ${daysSince(lastBackupAt)} Tag${daysSince(lastBackupAt) > 1 ? 'en' : ''}.`}
            {lastLocalSnapshotAt != null && (
              <>
                <br />
                {daysSince(lastLocalSnapshotAt) === 0
                  ? 'Lokaler Stand im Browser: heute.'
                  : `Lokaler Stand im Browser: vor ${daysSince(lastLocalSnapshotAt)} Tag${daysSince(lastLocalSnapshotAt) > 1 ? 'en' : ''}.`}
              </>
            )}
          </p>

          {/* Auto-Backup Toggle */}
          <div className="flex items-center justify-between mb-3">
            <div>
              <div className="text-sm text-white">Lokaler Sicherungsstand</div>
              <div className="text-xs text-faint">Speichert nach jeder Einheit einen Stand im Browser — kein Download, ersetzt nicht den Export</div>
            </div>
            <button
              onClick={toggleAutoBackup}
              className={`w-12 h-6 rounded-full transition-all relative flex-shrink-0
                ${autoBackup ? 'bg-white' : 'bg-active'}`}
            >
              <div className={`absolute top-1 w-4 h-4 rounded-full transition-all
                ${autoBackup ? 'left-7 bg-black' : 'left-1 bg-muted'}`}
              />
            </button>
          </div>

          <div className="space-y-2">
            <button className="btn-primary flex items-center justify-center gap-2" onClick={handleExport}>
              <IconDownload size={15} /> Backup exportieren (JSON)
            </button>
            <button className="btn-secondary text-center cursor-pointer py-3 flex items-center justify-center gap-2 w-full" onClick={handleRestoreLocal}>
              <IconUpload size={15} /> Lokalen Stand wiederherstellen
            </button>
            <label className="block">
              <input type="file" accept=".json" className="hidden" onChange={importData} />
              <div className="btn-secondary text-center cursor-pointer py-3 flex items-center justify-center gap-2">
                <IconUpload size={15} /> Backup importieren (JSON)
              </div>
            </label>
          </div>
        </div>

        {/* Danger Zone */}
        <div className="card mb-3">
          <h2 className="text-base font-medium text-white mb-3">Gefahrenzone</h2>
          <button
            className="w-full h-11 text-negative font-medium text-sm active:opacity-70 transition-opacity"
            onClick={resetProgress}
          >
            Fortschritt zurücksetzen
          </button>
        </div>

        <div className="text-center text-faint text-xs py-4">
          SBS Linear Progression · Version {APP_VERSION.replace(/\.0$/, '')} · Fabian Schmidt · 2026
        </div>
      </div>
    </div>
  )
}
