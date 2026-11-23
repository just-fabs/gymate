import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolveShortcut } from '../rehabStore'

const root = f => new URL(`../../../${f}`, import.meta.url)
const REHAB_ON = { active: true, protocol: 'biceps_lhb', phase: 1, side: 'right' }
const T = '2026-11-26'
const done = { block: 'daily', date: T, status: 'done', items: [] }

describe('PWA-Shortcut „Reha heute“', () => {
  it('Manifest enthält genau einen Shortcut auf /?reha=today mit Icon', () => {
    const m = JSON.parse(readFileSync(root('public/manifest.json'), 'utf8'))
    expect(m.shortcuts).toHaveLength(1)
    expect(m.shortcuts[0]).toMatchObject({ name: 'Reha heute', url: '/?reha=today' })
    // Ziel liegt im Scope (start_url „/“), braucht also keinen Netlify-Redirect
    expect(m.scope).toBe('/')
    expect(m.shortcuts[0].url.startsWith(m.scope)).toBe(true)
    const icon = m.shortcuts[0].icons[0].src
    expect(() => readFileSync(root('public' + icon))).not.toThrow()
  })

  it('Service Worker: Navigation mit Query fällt offline auf die gecachte Shell zurück, Icon in der Shell', () => {
    const sw = readFileSync(root('public/sw.js'), 'utf8')
    expect(sw).toMatch(/request\.mode === 'navigate'/)
    expect(sw).toMatch(/caches\.match\('\/index\.html'\)/) // fester Schlüssel, unabhängig von ?reha=today
    expect(sw).toMatch(/icon-reha-96\.png/)
  })

  it('Netlify: kein Redirect für Query-Parameter auf / nötig (es gibt keine SPA-Redirect-Regeln)', () => {
    expect(readFileSync(root('netlify.toml'), 'utf8')).not.toMatch(/\[\[redirects\]\]/)
  })

  it('Reha an, Block offen → „Bereit“', () => {
    expect(resolveShortcut({ program: 'gk', rehab: REHAB_ON, logs: [], session: null, today: T })).toBe('ready')
  })
  it('angefangen (Stand von heute) → „Pausiert“-Ansicht', () => {
    expect(resolveShortcut({ program: 'gk', rehab: REHAB_ON, logs: [], session: { date: T }, today: T })).toBe('resume')
  })
  it('heute schon erledigt → Startseite', () => {
    expect(resolveShortcut({ program: 'gk', rehab: REHAB_ON, logs: [done], session: null, today: T })).toBe('dashboard')
  })
  it('Reha aus oder Programm ≠ gk → Startseite, ohne Fehler', () => {
    expect(resolveShortcut({ program: 'gk', rehab: { ...REHAB_ON, active: false }, logs: [], session: null, today: T })).toBe('dashboard')
    expect(resolveShortcut({ program: 'gk', rehab: null, logs: [], session: null, today: T })).toBe('dashboard')
    expect(resolveShortcut({ program: 'sbs', rehab: REHAB_ON, logs: [], session: null, today: T })).toBe('dashboard')
  })
})
