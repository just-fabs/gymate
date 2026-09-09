import { describe, it, expect } from 'vitest'
import { EXERCISE_GUIDES } from '../../data/exerciseGuides'
import { PATTERN_NAMES } from '../../components/MovementLoop'

describe('exerciseGuides', () => {
  it('jede Übung referenziert ein existierendes Bewegungsmuster', () => {
    for (const [id, guide] of Object.entries(EXERCISE_GUIDES)) {
      expect(PATTERN_NAMES, `${id}: ${guide.pattern}`).toContain(guide.pattern)
    }
  })
})
