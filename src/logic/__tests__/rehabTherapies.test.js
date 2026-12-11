import { describe, it, expect } from 'vitest'
import { REHAB_PROTOCOLS, THERAPY_ORDER } from '../../data/rehabProtocols'
import { EXERCISES_SEED } from '../../db/database'

// Punkt 1: Protokolle als Daten — Aufbau und Verweise auf die Seed-IDs stimmen.
const NEW = ['lower_back', 'neck', 'infraspinatus', 'tennis_elbow']
const seedIds = new Set(EXERCISES_SEED.map(e => e.id))
const gkSlots = EXERCISES_SEED.filter(e => e.gkDays).flatMap(e => e.gkDays.map(day => ({ id: e.id, day, order: e.gkOrder })))

const tableIds = table => Object.values(table ?? {}).flatMap(v => (Array.isArray(v) ? v : Object.keys(v)))

describe('Reha-Therapien: Protokolldaten', () => {
  it('fünf Therapien in Fabians Reihenfolge, Bizepssehne bleibt Vorgabe', () => {
    expect(THERAPY_ORDER).toEqual(['lower_back', 'neck', 'biceps_lhb', 'infraspinatus', 'tennis_elbow'])
    expect(Object.keys(REHAB_PROTOCOLS)).toEqual(THERAPY_ORDER)
    expect(REHAB_PROTOCOLS.lower_back.label).toBe('Unterer Rücken')
    expect(REHAB_PROTOCOLS.tennis_elbow.label).toBe('Ellenbogen (Tennisarm)')
    expect(REHAB_PROTOCOLS.tennis_elbow.shortLabel).toBe('Tennisarm')
  })

  it.each(NEW)('%s: alle IDs in Sperrliste, Overrides und Lastregeln gibt es im Seed', pid => {
    const p = REHAB_PROTOCOLS[pid]
    const ids = [
      ...tableIds(p.blocked), ...tableIds(p.loadRules),
      ...Object.values(p.gkOverrides ?? {}).flat().flatMap(o => [o.replaces, o.use].filter(Boolean)),
    ]
    for (const id of ids) expect(seedIds.has(id), `${pid}: ${id} fehlt im Seed`).toBe(true)
  })

  it.each(NEW)('%s: jeder Override trifft einen echten Ganzkörper-Slot (Tag, Position, Übung)', pid => {
    for (const o of Object.values(REHAB_PROTOCOLS[pid].gkOverrides ?? {}).flat()) {
      expect(gkSlots.some(s => s.id === o.replaces && s.day === o.day && s.order === o.order), `${pid}: ${o.replaces}`).toBe(true)
    }
  })

  it.each(NEW)('%s: Wechselkriterien je Phase, Phasennamen, Körperstelle, Warnzeichen', pid => {
    const p = REHAB_PROTOCOLS[pid]
    expect(p.maxPhase).toBe(4)
    for (const ph of [1, 2, 3, 4]) {
      expect(p.phaseLabels[ph], `${pid} Phase ${ph}`).toBeTruthy()
      expect(p.phaseCriteria[ph]).toHaveLength(1)
    }
    expect(p.bodyPart).toBeTruthy()
    expect(p.warnings.length).toBeGreaterThan(0)
  })

  it.each(NEW)('%s: jede Übung des Tagesblocks hat Text, Klasse und Dosis', pid => {
    const p = REHAB_PROTOCOLS[pid]
    for (const [phase, block] of Object.entries(p.dailyBlock)) {
      for (const it of block.items) {
        expect(p.exerciseInfo[it.id], `${pid} P${phase} ${it.id}`).toBeTruthy()
        expect(['core', 'mobil', 'stretch']).toContain(it.cls)
        expect(it.sets).toBeGreaterThan(0)
        expect(it.dose).toBeTruthy()
      }
    }
    for (const items of Object.values(p.loadBlock?.itemsByPhase ?? {})) {
      for (const it of items) expect(p.loadExerciseInfo[it.id], `${pid} ${it.id}`).toBeTruthy()
    }
  })

  it('Phase 4 hat Wochen: Rücken 4, die anderen 3; Wochenschlüssel nur dort, wo die Vorlage nach Wochen trennt', () => {
    expect(REHAB_PROTOCOLS.lower_back.phase4Weeks).toBe(4)
    for (const pid of ['neck', 'infraspinatus', 'tennis_elbow']) expect(REHAB_PROTOCOLS[pid].phase4Weeks).toBe(3)
    expect(Object.keys(REHAB_PROTOCOLS.lower_back.blocked).filter(k => k.startsWith('4.'))).toEqual(['4.1', '4.2', '4.3', '4.4'])
    expect(Object.keys(REHAB_PROTOCOLS.neck.blocked).filter(k => k.startsWith('4.'))).toEqual(['4.1', '4.2', '4.3'])
  })

  it('Vorlage-Wortlaut: Schmerzregel Rücken, Zusatz Nacken/Infraspinatus/Tennisarm', () => {
    expect(REHAB_PROTOCOLS.lower_back.painRule).toContain('rot über 5 oder Ziehen ins Bein (sofort abbrechen)')
    expect(REHAB_PROTOCOLS.neck.painRuleExtra).toBe('Kein Schwindel, kein Kribbeln und keine Ausstrahlung in den Arm. Sonst abbrechen.')
    expect(REHAB_PROTOCOLS.infraspinatus.painRuleExtra).toBe('Isometrie: Schmerz darf von Satz zu Satz nicht zunehmen, sonst Kraft senken.')
    expect(REHAB_PROTOCOLS.tennis_elbow.painRuleExtra).toBe('Morgensteifigkeit am Ellenbogen darf nicht zunehmen.')
  })

  it('Tennisarm ohne Flexbar: kein Tyler Twist, nirgends', () => {
    expect(JSON.stringify(REHAB_PROTOCOLS.tennis_elbow).toLowerCase()).not.toMatch(/tyler|flexbar/)
  })

  it('Seite: Rücken/Nacken keine, Bizepssehne links/rechts, Infraspinatus/Tennisarm links/rechts/beide, Vorbelegung rechts', () => {
    expect(REHAB_PROTOCOLS.lower_back.sideMode).toBe('none')
    expect(REHAB_PROTOCOLS.neck.sideMode).toBe('none')
    expect(REHAB_PROTOCOLS.biceps_lhb.sideMode).toBe('lr')
    expect(REHAB_PROTOCOLS.infraspinatus.sideMode).toBe('lrb')
    expect(REHAB_PROTOCOLS.tennis_elbow.sideMode).toBe('lrb')
    expect(REHAB_PROTOCOLS.infraspinatus.sideDefault).toBe('right')
    expect(REHAB_PROTOCOLS.tennis_elbow.sideDefault).toBe('right')
  })

  it('Unterer Rücken sperrt Cable Crunch in Phase 1 und 2 (und sonst nicht)', () => {
    const b = REHAB_PROTOCOLS.lower_back.blocked
    expect(b[1]).toContain('cable_crunch')
    expect(b[2]).toContain('cable_crunch')
    expect(b[3]).not.toContain('cable_crunch')
  })
})
