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
import { runAutoFinish, AUTO_FINISH_CHECK_MS } from './logic/autoFinish'
import RehabPlayer from './components/RehabPlayer'
import RehabPhase from './components/RehabPhase'
import LoadBlock from './components/LoadBlock'
import { getState } from './db/database'
import { rehabInEffect, getRehabView } from './logic/rehab'
import { rehabDay } from './logic/rehabStats'
import { closeStale, resolveShortcut, getLogs, loadSession } from './logic/rehabStore'

function PatternDebug() {
  const patterns = [
    ['squat', {}], ['squat', { barFront: true }], ['hinge', {}], ['bench', {}],
    ['press', {}], ['row', {}], ['bentraise', {}], ['pulldown', {}],
    ['pullup', {}], ['dip', {}], ['curl', {}], ['pushdown', {}],
    ['ohext', {}], ['raise', {}], ['calfraise', {}], ['facepull', {}],
    ['crunch', {}], ['legraise', {}],
  ]
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, padding: 12, background: '#05070f', overflow: 'auto', height: '100%' }}>
      {patterns.map(([p, extra], i) => (
        <div key={i} data-pattern={`${p}${extra.barFront ? '-front' : ''}`} style={{ background: '#0a111d', borderRadius: 8, padding: 4 }}>
          <div style={{ color: '#64748B', fontSize: 12, textAlign: 'center' }}>{p}{extra.barFront ? ' (front)' : ''}</div>
          <div style={{ display: 'flex' }}>
            <MovementLoop pattern={p} {...extra} frozen={0} width={120} />
            <MovementLoop pattern={p} {...extra} frozen={1} width={120} />
          </div>
        </div>
      ))}
    </div>
  )
}

/** Ansichten mit einer einzigen Aufgabe bleiben auch am großen Bildschirm schmal. */
function Focus({ children }) {
  return <div className="h-full wide:max-w-[640px] wide:mx-auto">{children}</div>
}

export default function App() {
  const [screen, setScreen] = useState('dashboard')
  const [rehabMode, setRehabMode] = useState('start') // start | ready | resume
  const [phaseProtocol, setPhaseProtocol] = useState(null) // welche Therapie der Phasen-Screen zeigt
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

  // Navigation; der Reha-Player ist ein Vollbild-Screen ohne untere Nav (Modus als Argument)
  function navigate(next, arg) {
    if (next === 'rehab') setRehabMode(arg?.mode ?? 'start')
    if (next === 'phase' || next === 'loadblock') setPhaseProtocol(arg?.protocol ?? null)
    setScreen(next)
  }

  // Reha täglich: Stand von gestern (nach 04:00) zu „teilweise“ umschreiben — beim Start und beim Zurückkehren
  useEffect(() => {
    if (!ready || initError) return
    const close = () => closeStale().catch(err => console.error('Reha-Stand schließen fehlgeschlagen:', err))
    const onVisible = () => { if (document.visibilityState === 'visible') close() }
    close()
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [ready, initError])

  // App-Shortcut „Reha heute“ (/?reha=today): Player öffnen — nur bei aktivem Reha-Modus (sonst Startseite)
  useEffect(() => {
    if (!ready || initError) return
    const params = new URLSearchParams(window.location.search)
    if (params.get('reha') !== 'today') return
    window.history.replaceState(null, '', window.location.pathname) // kein erneutes Auslösen beim Neuladen
    ;(async () => {
      await closeStale()
      const target = resolveShortcut({
        program: (await getState('program')) ?? 'sbs', rehab: (await getRehabView()) ?? null,
        logs: await getLogs(), session: await loadSession(), today: rehabDay(),
      })
      if (target !== 'dashboard') navigate('rehab', { mode: target })
    })().catch(err => console.error('Shortcut fehlgeschlagen:', err))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, initError])

  // Auto-Ende (> 120 min): beim Start, bei Rückkehr in die App und per Intervall.
  // Eine PWA im Hintergrund läuft nicht zuverlässig — daher alle drei Auslöser.
  useEffect(() => {
    if (!ready || initError) return
    let alive = true
    const check = () => runAutoFinish().then(done => {
      // Lief gerade der Trainings-Screen der beendeten Einheit → zurück aufs Dashboard.
      if (alive && done.length) setScreen(s => (s === 'workout' ? 'dashboard' : s))
    }).catch(err => console.error('Auto-Ende fehlgeschlagen:', err))
    const onVisible = () => { if (document.visibilityState === 'visible') check() }
    check()
    document.addEventListener('visibilitychange', onVisible)
    const timer = setInterval(check, AUTO_FINISH_CHECK_MS)
    return () => { alive = false; document.removeEventListener('visibilitychange', onVisible); clearInterval(timer) }
  }, [ready, initError])

  if (!ready) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-center">
          <div className="text-primary mb-3 flex justify-center"><IconBarbell size={40} /></div>
          <div className="text-muted">Lade Gymate...</div>
        </div>
      </div>
    )
  }

  if (initError) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-center px-8">
          <div className="text-negative mb-3 flex justify-center"><IconBarbell size={40} /></div>
          <h2 className="text-lg font-bold text-white mb-2">Start fehlgeschlagen</h2>
          <p className="text-muted text-sm mb-1">Deine gespeicherten Daten sind unangetastet.</p>
          <p className="text-faint text-xs mb-4">{String(initError?.message ?? initError)}</p>
          <p className="text-muted text-xs mb-3">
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
    <div className="flex flex-col h-full max-w-lg wide:max-w-[1232px] mx-auto relative">
      <main className="flex-1 overflow-hidden">
        {screen === 'dashboard'     && <Dashboard onNavigate={navigate} />}
        {screen === 'workout'       && <Focus><Workout onNavigate={navigate} /></Focus>}
        {screen === 'fortschritt'   && <Fortschritt onNavigate={navigate} />}
        {screen === 'einstellungen' && <Einstellungen onNavigate={navigate} />}
        {screen === 'phase'         && <Focus><RehabPhase protocol={phaseProtocol} onBack={() => setScreen('dashboard')} /></Focus>}
        {screen === 'loadblock'     && <Focus><LoadBlock protocol={phaseProtocol} onBack={() => setScreen('dashboard')} /></Focus>}
      </main>

      {screen === 'rehab'
        ? <RehabPlayer key={rehabMode} mode={rehabMode} onExit={() => setScreen('dashboard')} />
        : <BottomNav active={screen === 'phase' || screen === 'loadblock' ? 'dashboard' : screen} onChange={setScreen} />}
    </div>
  )
}
