import { describe, expect, it } from 'vitest'
import {
  DEPENDENCY_TYPES,
  buildBlockingAdjacency,
  canReach,
  validateNewDependency,
} from './dependencyGraph'

describe('dependencyGraph cycle detection and self-loop guardrails (Issue #818)', () => {
  it('accepts valid acyclic dependencies and related_to edges', () => {
    const existing = [
      { sourceId: 'A', targetId: 'B', type: DEPENDENCY_TYPES.BLOCKS },
    ]
    expect(
      validateNewDependency(existing, {
        sourceId: 'B',
        targetId: 'C',
        type: DEPENDENCY_TYPES.BLOCKS,
      })
    ).toEqual({ valid: true })

    expect(
      validateNewDependency(existing, {
        sourceId: 'C',
        targetId: 'A',
        type: DEPENDENCY_TYPES.RELATED_TO,
      })
    ).toEqual({ valid: true })
  })

  it('rejects self-loops, duplicate edges, invalid nodes, and invalid types', () => {
    const existing = [
      { sourceId: 'A', targetId: 'B', type: DEPENDENCY_TYPES.BLOCKS },
    ]
    expect(
      validateNewDependency(existing, {
        sourceId: 'A',
        targetId: 'A',
        type: DEPENDENCY_TYPES.BLOCKS,
      }).code
    ).toBe('SELF_DEPENDENCY')

    expect(
      validateNewDependency(existing, {
        sourceId: 'A',
        targetId: 'B',
        type: DEPENDENCY_TYPES.BLOCKS,
      }).code
    ).toBe('DUPLICATE_DEPENDENCY')

    expect(
      validateNewDependency(existing, {
        sourceId: '',
        targetId: 'B',
        type: DEPENDENCY_TYPES.BLOCKS,
      }).code
    ).toBe('INVALID_NODES')

    expect(
      validateNewDependency(existing, {
        sourceId: 'A',
        targetId: 'C',
        type: 'unknown_type',
      }).code
    ).toBe('INVALID_TYPE')
  })

  it('detects direct and multi-hop cycles', () => {
    const existing = [
      { sourceId: 'A', targetId: 'B', type: DEPENDENCY_TYPES.BLOCKS },
      { sourceId: 'B', targetId: 'C', type: DEPENDENCY_TYPES.BLOCKS },
    ]
    const result = validateNewDependency(existing, {
      sourceId: 'C',
      targetId: 'A',
      type: DEPENDENCY_TYPES.BLOCKS,
    })
    expect(result.valid).toBe(false)
  })

  it('handles empty and malformed edge lists safely in buildBlockingAdjacency', () => {
    const { prereqToDependents } = buildBlockingAdjacency([null, {}, { sourceId: 'A' }])
    expect(prereqToDependents.size).toBe(0)
    expect(canReach(prereqToDependents, 'A', 'B')).toBe(false)
  })
})
