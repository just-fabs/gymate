import React, { useState, useEffect } from 'react'
import BottomNav from './components/BottomNav'
import Dashboard from './screens/Dashboard'
import Workout from './screens/Workout'
import Fortschritt from './screens/Fortschritt'
import Einstellungen from './screens/Einstellungen'
import { IconBarbell, IconDownload } from './components/Icons'
import { exportBackup } from './logic/backup'
import { initDB } from './db/database'
import { normalizeSchedule } from './logic/program'
import MovementLoop from './components/MovementLoop'

function PatternDebug() {
  const patterns = [
    ['squat', {}], ['squat', { barFront: true }], ['hinge', {}], ['bench', {}],
    ['press', {}], ['row', {}], ['bentraise', {}], ['pulldown', {}],
    ['pullup', {}], ['dip', {}], ['curl', {}], ['pushdown', {}],
    ['ohext', {}], ['raise', {}], ['calfraise', {}], ['facepull', {}],
    ['crunch', {}], ['legraise', {}],
  ]
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, padding: 12, background: '#0B1220', overflow: 'auto', height: '100%' }}>
      {patterns.map(([p, extra], i) => (
        <div key={i} data-pattern={`${p}${extra.barFront ? '-front' : ''}`} style={{ background: '#151D30', borderRadius: 8, padding: 4 }}>
          <div style={{ color: '#64748B', fontSize: 10, textAlign: 'center' }}>{p}{extra.barFront ? ' (front)' : ''}</div>
          <div style={{ display: 'flex' }}>
            <MovementLoop pattern={p} {...extra} frozen={0} width={120} />
            <MovementLoop pattern={p} {...extra} frozen={1} width={120} />
          </div>
        </div>
      ))}
    </div>
  )
}

export default function App() {
  const [screen, setScreen] = useState('dashboard')
  const [ready, setReady] = useState(false)
  const [initError, setInitError] = useState(null)

  // Temporärer Debug-Harness für Bewegungsmuster (nur im Dev-Build): /?debug=patterns
  if (import.meta.env.DEV && typeof window !== 'undefined' && window.location.search.includes('debug=patterns')) {
    return <PatternDebug />
  }

  useEffect(() => {
    initDB()
      .then(normalizeSchedule)
      .then(() => setReady(true))
      .catch(err => {
        // Nie unsichtbar hängen bleiben: auch bei einem Fehler weiterlaufen,
        // damit vorhandene Trainingsdaten erreichbar bleiben (z.B. für Backup/Export).
        console.error('initDB() fehlgeschlagen:', err)
        setInitError(err)
        setReady(true)
      })
  }, [])

  if (!ready) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-center">
          <div className="text-primary mb-3 animate-bounce flex justify-center"><IconBarbell size={40} /></div>
          <div className="text-slate-400">Lade SBS Training...</div>
        </div>
      </div>
    )
  }

  if (initError) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-center px-8">
          <div className="text-red-400 mb-3 flex justify-center"><IconBarbell size={40} /></div>
          <h2 className="text-lg font-bold text-white mb-2">Start fehlgeschlagen</h2>
          <p className="text-slate-400 text-sm mb-1">Deine gespeicherten Daten sind unangetastet.</p>
          <p className="text-slate-600 text-xs mb-4">{String(initError?.message ?? initError)}</p>
          <p className="text-slate-400 text-xs mb-3">
            Du kannst deine Daten trotzdem als JSON-Datei sichern — sie bleiben auf deinem Gerät.
          </p>
          <button
            className="btn-secondary flex items-center justify-center gap-2"
            onClick={() => exportBackup().catch(err => alert('Export fehlgeschlagen: ' + err.message))}
          >
            <IconDownload size={14} /> Backup exportieren
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="flex flex-col h-full max-w-lg mx-auto relative">
      <main className="flex-1 overflow-hidden">
        {screen === 'dashboard'     && <Dashboard onNavigate={setScreen} />}
        {screen === 'workout'       && <Workout onNavigate={setScreen} />}
        {screen === 'fortschritt'   && <Fortschritt />}
        {screen === 'einstellungen' && <Einstellungen />}
      </main>

      <BottomNav active={screen} onChange={setScreen} />
    </div>
  )
}
