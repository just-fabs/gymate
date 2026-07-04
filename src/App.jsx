import React, { useState, useEffect } from 'react'
import BottomNav from './components/BottomNav'
import Dashboard from './screens/Dashboard'
import Workout from './screens/Workout'
import Fortschritt from './screens/Fortschritt'
import Einstellungen from './screens/Einstellungen'
import { IconBarbell } from './components/Icons'
import { initDB } from './db/database'

export default function App() {
  const [screen, setScreen] = useState('dashboard')
  const [ready, setReady] = useState(false)

  useEffect(() => {
    initDB().then(() => setReady(true))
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
