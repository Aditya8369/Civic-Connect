import { describe, expect, it } from 'vitest'
import {
  ALERT_STATUSES, InvalidStatusTransitionError, REVIEW_STATUSES, createAlertId, isAlertId, requiresStatusChange,
} from './alerts.js'

describe('createAlertId', () => {
  const id = createAlertId('WARD-01', 'Water Leakage', '2026-03-29')

  it('is stable and valid, even for values that are unsafe in a document path', () => {
    expect(createAlertId('WARD-01', 'Water Leakage', '2026-03-29')).toBe(id)
    expect(isAlertId(id)).toBe(true)
    expect(isAlertId(createAlertId('../a/b', '__x__', '2026-03-29'))).toBe(true)
  })

  it('changes with the ward, category or day, and has no separator collisions', () => {
    const others = [
      createAlertId('WARD-02', 'Water Leakage', '2026-03-29'),
      createAlertId('WARD-01', 'Other', '2026-03-29'),
      createAlertId('WARD-01', 'Water Leakage', '2026-03-28'),
      createAlertId('A,B', 'C', '2026-03-29'),
      createAlertId('A', 'B,C', '2026-03-29'),
    ]
    expect(new Set([id, ...others]).size).toBe(6)
  })

  it.each(['', 'abc', id.toUpperCase().replace(/\d/g, 'A'), `${id}0`, `${id}\n`, null, 42])('rejects %j as an ID', value => {
    expect(isAlertId(value)).toBe(false)
  })
})

describe('requiresStatusChange', () => {
  const allowed = new Set([
    'new>acknowledged', 'new>resolved', 'new>dismissed', 'acknowledged>resolved', 'acknowledged>dismissed',
    'resolved>acknowledged', 'dismissed>acknowledged',
  ])
  const pairs = ALERT_STATUSES.flatMap(from => REVIEW_STATUSES.map(to => [from, to] as const))

  it.each(pairs)('handles %s to %s', (from, to) => {
    if (from === to) expect(requiresStatusChange(from, to)).toBe(false)
    else if (allowed.has(`${from}>${to}`)) expect(requiresStatusChange(from, to)).toBe(true)
    else expect(() => requiresStatusChange(from, to)).toThrow(InvalidStatusTransitionError)
  })
})
