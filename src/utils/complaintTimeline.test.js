import { describe, it, expect } from 'vitest'
import {
  normalizeTimelineTimestamp,
  sortAndDeduplicateTimelineEvents,
} from './complaintTimeline'

describe('normalizeTimelineTimestamp', () => {
  it('normalizes JavaScript Date values', () => {
    const date = new Date('2026-12-31T08:00:00Z')
    expect(normalizeTimelineTimestamp(date)).toBe(date.getTime())
  })

  it('normalizes numeric timestamps', () => {
    expect(normalizeTimelineTimestamp(1767168000000)).toBe(1767168000000)
  })

  it('normalizes ISO timestamp strings', () => {
    expect(normalizeTimelineTimestamp('2026-12-31T08:00:00Z'))
      .toBe(Date.parse('2026-12-31T08:00:00Z'))
  })

  it('normalizes Firestore-like timestamps', () => {
    expect(normalizeTimelineTimestamp({
      toMillis: () => 1767168000000,
    })).toBe(1767168000000)
  })

  it('returns null for invalid timestamps', () => {
    expect(normalizeTimelineTimestamp('invalid-date')).toBeNull()
    expect(normalizeTimelineTimestamp(null)).toBeNull()
  })
})

describe('sortAndDeduplicateTimelineEvents', () => {
  it('sorts events chronologically', () => {
    const events = [
      { id: '3', timestamp: 3000 },
      { id: '1', timestamp: 1000 },
      { id: '2', timestamp: 2000 },
    ]

    expect(sortAndDeduplicateTimelineEvents(events).map(e => e.id))
      .toEqual(['1', '2', '3'])
  })

  it('removes duplicate event identifiers', () => {
    const events = [
      { id: 'event-1', timestamp: 1000, message: 'Original' },
      { id: 'event-1', timestamp: 2000, message: 'Duplicate' },
      { id: 'event-2', timestamp: 3000 },
    ]

    const result = sortAndDeduplicateTimelineEvents(events)

    expect(result).toHaveLength(2)
    expect(result[0].message).toBe('Original')
  })

  it('places invalid timestamps after valid timestamps', () => {
    const events = [
      { id: 'invalid', timestamp: 'bad' },
      { id: 'valid', timestamp: 1000 },
    ]

    expect(sortAndDeduplicateTimelineEvents(events).map(e => e.id))
      .toEqual(['valid', 'invalid'])
  })

  it('uses deterministic ordering for equal timestamps', () => {
    const events = [
      { id: 'event-b', timestamp: 1000 },
      { id: 'event-a', timestamp: 1000 },
    ]

    expect(sortAndDeduplicateTimelineEvents(events).map(e => e.id))
      .toEqual(['event-a', 'event-b'])
  })

  it('supports createdAt and updatedAt timestamps', () => {
    const events = [
      { id: 'b', createdAt: '2026-12-31T09:00:00Z' },
      { id: 'a', updatedAt: new Date('2026-12-31T08:00:00Z') },
    ]

    expect(sortAndDeduplicateTimelineEvents(events).map(e => e.id))
      .toEqual(['a', 'b'])
  })

  it('preserves original event information', () => {
    const event = {
      id: 'event-1',
      timestamp: 1000,
      message: 'Complaint submitted',
      extra: { source: 'citizen' },
    }

    expect(sortAndDeduplicateTimelineEvents([event])[0]).toBe(event)
  })

  it('does not mutate the original array', () => {
    const events = [
      { id: 'b', timestamp: 2000 },
      { id: 'a', timestamp: 1000 },
    ]

    const original = [...events]

    sortAndDeduplicateTimelineEvents(events)

    expect(events).toEqual(original)
  })

  it('handles empty and invalid input safely', () => {
    expect(sortAndDeduplicateTimelineEvents([])).toEqual([])
    expect(sortAndDeduplicateTimelineEvents(null)).toEqual([])
  })
})
