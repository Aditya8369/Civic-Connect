import { describe, expect, it } from 'vitest'
import { aggregateRecordsByDay } from './dateRangeAggregation'

describe('dateRangeAggregation (#869)', () => {
  it('groups records into daily buckets', () => {
    const records = [
      { id: 1, createdAt: '2026-12-30T08:00:00Z' },
      { id: 2, createdAt: '2026-12-30T12:00:00Z' },
      { id: 3, createdAt: '2026-12-31T08:00:00Z' },
    ]

    const result = aggregateRecordsByDay(records)

    expect(result.buckets.map(({ date, count }) => ({ date, count }))).toEqual([
      { date: '2026-12-30', count: 2 },
      { date: '2026-12-31', count: 1 },
    ])
    expect(result.totalRecords).toBe(3)
  })

  it('uses the configured timezone for daily boundaries', () => {
    const records = [
      { id: 1, createdAt: '2026-12-30T18:45:00Z' },
      { id: 2, createdAt: '2026-12-30T20:00:00Z' },
    ]

    const result = aggregateRecordsByDay(records, {
      timezone: 'Asia/Kolkata',
    })

    expect(result.buckets.map(({ date, count }) => ({ date, count }))).toEqual([
      { date: '2026-12-31', count: 2 },
    ])
  })

  it('supports inclusive date ranges', () => {
    const records = [
      { id: 1, createdAt: '2026-12-29T12:00:00Z' },
      { id: 2, createdAt: '2026-12-30T12:00:00Z' },
      { id: 3, createdAt: '2026-12-31T12:00:00Z' },
    ]

    const result = aggregateRecordsByDay(records, {
      startDate: '2026-12-30',
      endDate: '2026-12-30',
    })

    expect(result.totalRecords).toBe(1)
    expect(result.buckets[0].date).toBe('2026-12-30')
  })

  it('includes empty date buckets when requested', () => {
    const result = aggregateRecordsByDay(
      [{ id: 1, createdAt: '2026-12-30T10:00:00Z' }],
      {
        startDate: '2026-12-29',
        endDate: '2026-12-31',
        includeEmptyBuckets: true,
      }
    )

    expect(result.buckets.map(({ date, count }) => [date, count])).toEqual([
      ['2026-12-29', 0],
      ['2026-12-30', 1],
      ['2026-12-31', 0],
    ])
  })

  it('accepts Date objects and numeric timestamps', () => {
    const result = aggregateRecordsByDay([
      { id: 1, createdAt: new Date('2026-12-30T10:00:00Z') },
      { id: 2, createdAt: Date.parse('2026-12-30T12:00:00Z') },
    ])

    expect(result.totalRecords).toBe(2)
    expect(result.buckets[0].count).toBe(2)
  })

  it('excludes invalid timestamps and reports their count', () => {
    const result = aggregateRecordsByDay([
      { id: 1, createdAt: 'invalid-date' },
      { id: 2, createdAt: null },
      { id: 3, createdAt: '2026-12-30T10:00:00Z' },
    ])

    expect(result.totalRecords).toBe(1)
    expect(result.invalidTimestampCount).toBe(2)
  })

  it('returns empty buckets for an empty requested range', () => {
    const result = aggregateRecordsByDay([], {
      startDate: '2026-12-29',
      endDate: '2026-12-31',
      includeEmptyBuckets: true,
    })

    expect(result.buckets).toHaveLength(3)
    expect(result.buckets.every(({ count }) => count === 0)).toBe(true)
  })

  it('rejects invalid date ranges', () => {
    expect(() =>
      aggregateRecordsByDay([], {
        startDate: 'invalid',
        endDate: '2026-12-31',
      })
    ).toThrow(RangeError)

    expect(() =>
      aggregateRecordsByDay([], {
        startDate: '2026-12-31',
        endDate: '2026-12-29',
      })
    ).toThrow(RangeError)
  })

  it('rejects invalid timezones', () => {
    expect(() =>
      aggregateRecordsByDay([], { timezone: 'Invalid/Timezone' })
    ).toThrow(RangeError)
  })

  it('supports a configurable timestamp field', () => {
    const result = aggregateRecordsByDay(
      [{ id: 1, reportedAt: '2026-12-30T10:00:00Z' }],
      { timestampField: 'reportedAt' }
    )

    expect(result.totalRecords).toBe(1)
  })
})
