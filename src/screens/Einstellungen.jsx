import React, { useEffect, useState } from 'react'
import { db } from '../db/database'
import { useLiveQuery } from 'dexie-react-hooks'
import { PLATE_SIZES, PLATE_COLORS, DEFAULT_PLATE_COUNTS } from '../logic/plateCalculator'
import { calcBMR } from '../logic/calories'
import { IconCheck, IconAlert, IconDownload, IconUpload } from '../components/Icons'

function TMInput({ exercise, onUpdate }) {
  const [val, setVal] = useState(exercise.trainingMax)

  async function save() {
    const num = parseFloat(val)
    if (isNaN(num) || num <= 0) return
    await db.exercises.update(exercise.id, { trainingMax: num })
    onUpdate()
  }

  return (
    <div className="flex items-center justify-between bg-surface-3 rounded-xl px-3 py-2">
      <div>
        <div className="text-sm text-white font-medium">{exercise.name}</div>
        <div className="text-xs text-slate-500">{exercise.type}</div>
      </div>
      <div className="flex items-center gap-2">
        <input
          type="number"
          value={val}
          onChange={e => setVal(e.target.value)}
          onBlur={save}
          className="w-20 bg-surface-2 text-white text-right px-2 py-1 rounded-lg
                     border border-white/10 text-sm outline-none focus:border-primary/50"
          step="2.5"
          min="0"
        />
        <span className="text-slate-500 text-sm">kg</span>
      </div>
    </div>
  )
}

// ─── Scheiben-Zeile ───────────────────────────────────────────────────────────
function PlateRow({ size, count, onChange }) {
  const color = PLATE_COLORS[size]
  return (
    <div className="flex items-center justify-between bg-surface-3 rounded-xl px-3 py-2">
      <div className="flex items-center gap-3">
        {/* Scheiben-Vorschau */}
        <div
          className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold shadow"
          style={{ backgroundColor: color.bg, color: color.text }}
        >
          {color.label}
        </div>
        <span className="text-white font-medium text-sm">{size} kg</span>
      </div>
      {/* Stepper */}
      <div className="flex items-center gap-3">
        <button
          className="stepper-btn"
          onClick={() => onChange(Math.max(0, count - 2))}
        >−</button>
        <span className="text-white font-bold w-6 text-center">{count}</span>
        <button
          className="stepper-btn"
          onClick={() => onChange(count + 2)}
        >+</button>
      </div>
    </div>
  )
}

export default function Einstellungen() {
  const [frequency, setFrequency]         = useState(3)
  const [barbellWeight, setBarbellWeight] = useState(20)
  const [plateCounts, setPlateCounts]     = useState(DEFAULT_PLATE_COUNTS)
  const [pauseEnabled, setPauseEnabled]   = useState(true)
  const [pauseDurations, setPauseDurations] = useState({ main: 180, variation: 150, accessory: 90 })
  const [bodyData, setBodyData] = useState({ weightKg: null, age: null, heightCm: null, sex: 'male' })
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
      if (f)  setFrequency(f.value)
      if (bw) setBarbellWeight(bw.value)
      if (pc) setPlateCounts(pc.value)
      if (pe) setPauseEnabled(pe.value)
      if (pd) setPauseDurations(pd.value)
      if (bd) setBodyData({ sex: 'male', ...bd.value })
    }
    load()
  }, [])

  const exercises = useLiveQuery(() => db.exercises.toArray(), [tick])
  const mainExercises  = exercises?.filter(e => e.type === 'main') ?? []
  const otherExercises = exercises?.filter(e => e.type !== 'main') ?? []

  function flash() {
    setSaved(true)
    setTimeout(() => setSaved(false), 1500)
  }

  async function saveFrequency(val) {
    setFrequency(val)
    await db.appState.put({ key: 'frequency', value: val })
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

  function updatePauseDuration(key, rawVal) {
    const num = parseInt(rawVal)
    if (isNaN(num) || num < 0) return
    setPauseDurations(prev => ({ ...prev, [key]: num }))
  }

  async function savePauseDurations() {
    await db.appState.put({ key: 'pauseTimerDurations', value: pauseDurations })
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

  // ─── Export ──────────────────────────────────────────────────────────────
  async function exportData() {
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
  }

  // ─── Import ──────────────────────────────────────────────────────────────
  async function importData(e) {
    const file = e.target.files?.[0]
    if (!file) return
    const text = await file.text()
    try {
      const data = JSON.parse(text)
      if (!data.exercises || !data.logs) throw new Error('Invalid format')
      await db.exercises.clear()
      await db.workoutLogs.clear()
      await db.appState.clear()
      await db.exercises.bulkAdd(data.exercises)
      await db.workoutLogs.bulkAdd(data.logs)
      await db.appState.bulkAdd(data.state)
      setTick(t => t + 1)
      alert('Import erfolgreich!')
    } catch (err) {
      alert('Import fehlgeschlagen: ' + err.message)
    }
  }

  // ─── Reset ───────────────────────────────────────────────────────────────
  async function resetProgress() {
    if (!confirm('Gesamten Trainingsfortschritt löschen? Kann nicht rückgängig gemacht werden.')) return
    await db.workoutLogs.clear()
    await db.appState.put({ key: 'currentWeek', value: 1 })
    await db.appState.put({ key: 'currentDay', value: 1 })
    alert('Fortschritt wurde zurückgesetzt.')
  }

  return (
    <div className="screen">
      <div className="screen-content">
        <div className="flex justify-between items-center mb-4">
          <h1 className="text-xl font-bold text-white">Einstellungen</h1>
          {saved && (
            <span className="text-green-400 text-sm animate-pulse flex items-center gap-1">
              <IconCheck size={13} /> Gespeichert
            </span>
          )}
        </div>

        {/* Trainingsfrequenz */}
        <div className="card mb-3">
          <h2 className="text-sm font-semibold text-slate-300 mb-3">Trainingsfrequenz</h2>
          <div className="grid grid-cols-4 gap-2">
            {[3, 4, 5, 6].map(f => (
              <button
                key={f}
                onClick={() => saveFrequency(f)}
                className={`py-2 rounded-xl font-bold text-sm transition-all
                  ${frequency === f
                    ? 'bg-primary text-white shadow-lg'
                    : 'bg-surface-3 text-slate-400'}`}
              >
                {f}×
              </button>
            ))}
          </div>
        </div>

        {/* Körperdaten */}
        <div className="card mb-3">
          <h2 className="text-sm font-semibold text-slate-300 mb-1">Körperdaten</h2>
          <p className="text-xs text-slate-500 mb-3">
            Grundlage für die Kalorienschätzung nach jeder Einheit (Grundumsatz nach Mifflin-St-Jeor).
          </p>

          <div className="space-y-2">
            {[
              { key: 'weightKg', label: 'Körpergewicht', unit: 'kg',    step: '0.5' },
              { key: 'heightCm', label: 'Größe',         unit: 'cm',    step: '1' },
              { key: 'age',      label: 'Alter',         unit: 'Jahre', step: '1' },
            ].map(({ key, label, unit, step }) => (
              <div key={key} className="flex items-center justify-between bg-surface-3 rounded-xl px-3 py-2">
                <span className="text-sm text-white font-medium">{label}</span>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    value={bodyData[key] ?? ''}
                    onChange={e => updateBodyField(key, e.target.value)}
                    onBlur={() => saveBodyData()}
                    className="w-20 bg-surface-2 text-white text-right px-2 py-1 rounded-lg
                               border border-white/10 text-sm outline-none focus:border-primary/50"
                    step={step}
                    min="0"
                  />
                  <span className="text-slate-500 text-sm w-10">{unit}</span>
                </div>
              </div>
            ))}

            <div className="flex items-center justify-between bg-surface-3 rounded-xl px-3 py-2">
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
                      ${bodyData.sex === value ? 'bg-primary text-white' : 'text-slate-400'}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {calcBMR(bodyData) !== null && (
            <div className="mt-3 text-xs text-slate-400 bg-surface-3 rounded-xl px-3 py-2">
              Geschätzter Grundumsatz: <span className="text-white font-semibold">{Math.round(calcBMR(bodyData))} kcal/Tag</span>
            </div>
          )}
        </div>

        {/* ─── Hantelscheibenrechner ─── */}
        <div className="card mb-3">
          <h2 className="text-sm font-semibold text-slate-300 mb-1">Hantelscheibenrechner</h2>
          <p className="text-xs text-slate-500 mb-3">
            Anzahl in Schritten von 2 (je Seite eine). Stangengewicht gilt für alle Übungen.
          </p>

          {/* Stangengewicht */}
          <div className="flex items-center justify-between bg-surface-3 rounded-xl px-3 py-2 mb-3">
            <span className="text-sm text-white font-medium">Stangengewicht</span>
            <div className="flex items-center gap-2">
              <input
                type="number"
                value={barbellWeight}
                onChange={e => saveBarbellWeight(e.target.value)}
                className="w-16 bg-surface-2 text-white text-right px-2 py-1 rounded-lg
                           border border-white/10 text-sm outline-none focus:border-primary/50"
                step="1"
                min="0"
              />
              <span className="text-slate-500 text-sm">kg</span>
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
          <h2 className="text-sm font-semibold text-slate-300 mb-3">Pausentimer</h2>

          {/* Toggle */}
          <div className="flex items-center justify-between mb-3">
            <div>
              <div className="text-sm text-white">Automatisch starten</div>
              <div className="text-xs text-slate-500">Startet nach jedem Arbeitssatz</div>
            </div>
            <button
              onClick={togglePauseEnabled}
              className={`w-12 h-6 rounded-full transition-all relative flex-shrink-0
                ${pauseEnabled ? 'bg-primary' : 'bg-surface-3'}`}
            >
              <div className={`absolute top-1 w-4 h-4 rounded-full bg-white transition-all
                ${pauseEnabled ? 'left-7' : 'left-1'}`}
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
              <div key={key} className="flex items-center justify-between bg-surface-3 rounded-xl px-3 py-2">
                <div>
                  <div className="text-sm text-white">{label}</div>
                  <div className="text-xs text-slate-500">{hint}</div>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    value={pauseDurations[key]}
                    onChange={e => updatePauseDuration(key, e.target.value)}
                    onBlur={savePauseDurations}
                    className="w-16 bg-surface-2 text-white text-right px-2 py-1 rounded-lg
                               border border-white/10 text-sm outline-none focus:border-primary/50"
                    step="15"
                    min="0"
                  />
                  <span className="text-slate-500 text-sm">s</span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Training Maxes – Haupthebungen */}
        <div className="card mb-3">
          <h2 className="text-sm font-semibold text-slate-300 mb-3">Training Maxes — Haupthebungen</h2>
          <div className="space-y-2">
            {mainExercises.map(ex => (
              <TMInput key={ex.id} exercise={ex} onUpdate={() => setTick(t => t + 1)} />
            ))}
          </div>
        </div>

        {/* Training Maxes – Sonstige */}
        <div className="card mb-3">
          <h2 className="text-sm font-semibold text-slate-300 mb-3">Training Maxes — Hilfsübungen</h2>
          <div className="space-y-2">
            {otherExercises.map(ex => (
              <TMInput key={ex.id} exercise={ex} onUpdate={() => setTick(t => t + 1)} />
            ))}
          </div>
        </div>

        {/* Datensicherung */}
        <div className="card mb-3">
          <h2 className="text-sm font-semibold text-slate-300 mb-3">Datensicherung</h2>
          <div className="space-y-2">
            <button className="btn-primary flex items-center justify-center gap-2" onClick={exportData}>
              <IconDownload size={15} /> Backup exportieren (JSON)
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
        <div className="card border border-red-900/50 mb-3">
          <h2 className="text-sm font-semibold text-red-400 mb-3 flex items-center gap-2"><IconAlert size={15} /> Gefahrenzone</h2>
          <button
            className="w-full py-3 bg-red-900/30 text-red-400 rounded-xl font-semibold
                       active:bg-red-900/50 transition-all"
            onClick={resetProgress}
          >
            Fortschritt zurücksetzen
          </button>
        </div>

        <div className="text-center text-slate-600 text-xs py-4">
          SBS Linear Progression v1.0 · Fabian Schmidt · 2026
        </div>
      </div>
    </div>
  )
}
