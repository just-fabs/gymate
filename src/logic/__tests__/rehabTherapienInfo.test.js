// Jede Reha-Übung der neuen Therapien hat Text (Ausführung aus der Vorlage); Bewegungs-Animationen gibt es im Reha-Player nicht.
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import { REHAB_PROTOCOLS } from '../../data/rehabProtocols'
import { buildPlan } from '../rehabBlock'
import { loadBlockPlan } from '../rehabLoad'

const NEW = ['lower_back', 'neck', 'infraspinatus', 'tennis_elbow']
const keysOf = pid => {
  const p = REHAB_PROTOCOLS[pid]
  const out = new Set()
  for (let phase = 1; phase <= (p.maxPhase ?? 3); phase++) {
    const weeks = phase === 4 ? p.phase4Weeks : 1
    for (let w = 1; w <= (weeks ?? 1); w++) {
      const state = { active: true, protocol: pid, phase, side: 'right', phaseStartedAt: Date.now() - (w - 1) * 7 * 86400000, startedAt: 1 }
      for (const e of buildPlan(state, null, null)) out.add(e.key)
      for (const e of loadBlockPlan(state) ?? []) out.add(e.key ?? e.id)
    }
  }
  return [...out].filter(Boolean)
}

describe('Anleitungstexte der neuen Reha-Übungen', () => {
  it.each(NEW)('%s: jede Übung hat Name und Ausführung (Hinweis aus der Vorlage)', pid => {
    const info = { ...(REHAB_PROTOCOLS[pid].exerciseInfo ?? {}), ...(REHAB_PROTOCOLS[pid].loadExerciseInfo ?? {}) }
    const keys = keysOf(pid)
    expect(keys.length).toBeGreaterThan(0)
    const missing = keys.filter(k => !info[k]?.name || !info[k]?.hint)
    expect(missing, `${pid}: ohne Text`).toEqual([])
  })

  it('der Reha-Player kennt keine Bewegungs-Animationen (neue Übungen: nur Text)', () => {
    for (const f of ['RehabPlayer.jsx', 'RehabPlayerViews.jsx', 'RehabSheets.jsx']) {
      expect(fs.readFileSync(new URL(`../../components/${f}`, import.meta.url), 'utf8')).not.toMatch(/MovementLoop/)
    }
  })
})

describe('Anleitung ohne „how“/„mistake“/Link (neue Übungen)', () => {
  it('Sheet und Intro zeigen den Vorlagen-Text und blenden Leeres aus', async () => {
    const React = (await import('react')).default
    const { renderToStaticMarkup } = await import('react-dom/server')
    const { GuideSheet } = await import('../../components/RehabSheets')
    const { IntroSurface } = await import('../../components/RehabPlayerViews')
    const info = { name: 'Beckenkippen', hint: 'Rückenlage, Knie angewinkelt, Becken langsam kippen.', attention: 'Kein Schwindel.' }
    const sheet = renderToStaticMarkup(React.createElement(GuideSheet, { info, onClose: () => {} }))
    expect(sheet).toContain('Rückenlage, Knie angewinkelt')
    expect(sheet).not.toContain('Typischer Fehler')
    expect(sheet).not.toContain('Anleitung im Browser öffnen')
    expect(sheet).toContain('Achtung')
    const intro = renderToStaticMarkup(React.createElement(IntroSurface, { info }))
    expect(intro).toContain('Rückenlage, Knie angewinkelt')
    expect(intro).toContain('Kein Schwindel.')
    expect(intro).not.toContain('Typischer Fehler')
  })
})
