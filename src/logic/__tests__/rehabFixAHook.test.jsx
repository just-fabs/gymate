process.env.TZ = 'Europe/Berlin'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { db } from '../../db/database'
import { resetFakeDb } from './fakeDb'

// useLiveQuery wird abgefangen: die Abfragefunktion und ihre Abhängigkeiten werden festgehalten und gezielt ausgeführt.
const captured = []
vi.mock('dexie-react-hooks', () => ({ useLiveQuery: (fn, deps) => { captured.push({ fn, deps }); return undefined } }))
vi.mock('../../db/database', async importOriginal => (await import('./fakeDb')).mockDatabase(importOriginal))

const { useRehabCheck } = await import('../../components/RehabCheck')

const rehab = { active: true, protocol: 'biceps_lhb', phase: 2, side: 'right', startedAt: 1, phaseStartedAt: 1, frozenTMs: {} }
function Probe(props) { useRehabCheck(props); return null }

beforeEach(() => { captured.length = 0; resetFakeDb(db) })

describe('K1 useRehabCheck liest bei SBS/PPL und ohne aktive Reha nichts', () => {
  async function run(props) {
    const spies = [db.workoutLogs, db.rehabLogs, db.exercises].map(t => vi.spyOn(t, 'toArray'))
    renderToStaticMarkup(<Probe {...props} />)
    const out = await captured.at(-1).fn()
    return { out, reads: spies.map(s => s.mock.calls.length), deps: captured.at(-1).deps }
  }
  it.each(['sbs', 'ppl'])('Programm %s: früh null, kein Lesen aller Logs/Übungen', async program => {
    const { out, reads } = await run({ program, rehab })
    expect(out).toBeNull()
    expect(reads).toEqual([0, 0, 0])
  })
  it('gk mit ausgeschalteter Reha: null, kein Lesen', async () => {
    const { out, reads } = await run({ program: 'gk', rehab: { ...rehab, active: false } })
    expect(out).toBeNull()
    expect(reads).toEqual([0, 0, 0])
  })
  it('gk mit aktiver Reha: liest (Gegenprobe), Abhängigkeit trennt beide Fälle', async () => {
    const on = await run({ program: 'gk', rehab })
    expect(on.out).toMatchObject({ workoutLogs: [], rehabLogs: [] })
    expect(on.reads).toEqual([1, 1, 1])
    const off = await run({ program: 'sbs', rehab })
    expect(on.deps).not.toEqual(off.deps)
  })
})
