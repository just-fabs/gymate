process.env.TZ = 'Europe/Berlin'
// Fix C: ux Runde 2 (R2-1 … R2-5)
import fs from 'node:fs'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, it, expect } from 'vitest'
import { PhaseView } from '../../components/RehabPhase'
import { GkPainCardView } from '../../components/RehabCheck'

const src = f => fs.readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8')
const at = (y, m, d, h = 10) => new Date(y, m - 1, d, h).getTime()
const rehab = { active: true, protocol: 'biceps_lhb', phase: 2, side: 'right', startedAt: at(2026, 11, 22), phaseStartedAt: at(2026, 12, 1), frozenTMs: {} }

describe('Fix C ux Runde 2', () => {
  it('R2-1: „Aufheben“ ist eine 48-px-Pille mit Rahmen, kein Textlink', () => {
    const html = renderToStaticMarkup(<PhaseView rehab={rehab} reductions={[{ id: 'squat', name: 'Squat', pct: 10, since: 1 }]} />)
    const btn = html.match(/<button[^>]*data-testid="reha-reduction-clear"[^>]*>Aufheben<\/button>/)?.[0]
    expect(btn).toBeTruthy()
    expect(btn).toContain('min-h-[48px]')
    expect(btn).toContain('rounded-full')
    expect(btn).toContain('border-control')
    expect(btn).not.toContain('underline')
  })

  it('R2-2: Schmerz über der Grenze nennt den Folgesatz, darunter nicht', () => {
    const view = value => renderToStaticMarkup(<GkPainCardView value={value} limit={3} />)
    expect(view(6)).toContain('Danach schlägt die App eine Stufe zurück vor.')
    expect(view(3)).not.toContain('Danach schlägt die App')
    expect(view(null)).not.toContain('Danach schlägt die App')
  })

  it('R2-3: Hinweis im Training sagt „aufheben im Phasen-Screen“', () => {
    expect(src('components/ExerciseView.jsx')).toContain('(Rückstufung) · aufheben im Phasen-Screen')
    expect(src('components/ExerciseView.jsx')).not.toContain('aufheben unter Phase')
  })

  it('R2-4: unter „Block abschließen“ steht „Der Schmerzwert kommt am Ende.“', () => {
    expect(src('components/LoadBlockView.jsx')).toMatch(/Block abschließen[\s\S]*Der Schmerzwert kommt am Ende\./)
  })

  it('R2-5: zum Ändern des Schmerzwerts gibt es nur ein Bedienelement (Pille solange das Fenster läuft, danach der Textknopf)', () => {
    expect(src('components/LoadBlock.jsx')).toMatch(/undoLeft > 0 \? <span \/> : <button[\s\S]*?Schmerzwert ändern<\/button>/)
  })
})
