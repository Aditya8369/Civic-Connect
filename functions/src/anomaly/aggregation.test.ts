import { describe, expect, it } from 'vitest'
import {
  aggregateComplaints,
  computeScanWindow,
  normalizeCategory,
  normalizeWardId,
  toAnomalyInputs,
  toDate,
  type ComplaintRecord,
  type ComplaintScan,
} from './aggregation.js'
import { createLocalCalendar } from './calendar.js'

const calendar = createLocalCalendar('Asia/Kolkata')
const NOW = new Date('2026-03-30T06:00:00Z')
const WINDOW = computeScanWindow(NOW, calendar, { historyWindowDays: 4, evaluationDays: 1 })

/** Noon in Kolkata on the given date. */
const noon = (date: string) => new Date(`${date}T06:30:00Z`)

function record(date: string, overrides: ComplaintRecord = {}): ComplaintRecord {
  return { createdAt: noon(date), category: 'Water Leakage', wardId: 'WARD-01', wardName: 'Central', ...overrides }
}

function aggregate(records: ComplaintRecord[], scan: Partial<ComplaintScan> = {}) {
  return aggregateComplaints(
    { records, newestUnreadAt: null, firstComplaintAt: noon('2025-01-01'), ...scan }, WINDOW, calendar)
}

describe('computeScanWindow', () => {
  it('excludes today and places the history before the target day', () => {
    expect(WINDOW).toEqual({ startDate: '2026-03-25', endDate: '2026-03-29', targetDates: ['2026-03-29'] })
  })

  it('uses the local date, not the UTC date, to decide what today is', () => {
    // 19:00 UTC on the 29th is already the 30th in Kolkata.
    expect(computeScanWindow(new Date('2026-03-29T19:00:00Z'), calendar, { historyWindowDays: 4, evaluationDays: 1 }))
      .toEqual(WINDOW)
  })

  it('gives the oldest of several target days its full history', () => {
    expect(computeScanWindow(NOW, calendar, { historyWindowDays: 28, evaluationDays: 3 })).toEqual({
      startDate: '2026-02-27', endDate: '2026-03-29', targetDates: ['2026-03-27', '2026-03-28', '2026-03-29'],
    })
  })
})

describe('field normalisation', () => {
  it('unifies ward IDs, falls back to the older field and never invents one', () => {
    expect(normalizeWardId({ wardId: ' ward-01 ' })).toBe('WARD-01')
    expect(normalizeWardId({ wardId: '', ward: 'WARD-02' })).toBe('WARD-02')
    expect(normalizeWardId({ wardId: null })).toBeNull()
    expect(normalizeWardId({ wardId: 7 })).toBeNull()
  })

  it('unifies category spelling and keeps unknown categories separate', () => {
    expect(normalizeCategory('  water   LEAKAGE ')).toBe('Water Leakage')
    expect(normalizeCategory('Drainage')).toBe('drainage')
    expect(normalizeCategory(' DRAINAGE')).toBe('drainage')
    expect(normalizeCategory('  ')).toBeNull()
    expect(normalizeCategory(undefined)).toBeNull()
  })

  it('accepts only values that produce a real date', () => {
    expect(toDate({ toDate: () => noon('2026-03-29') })).toEqual(noon('2026-03-29'))
    const throwing = { toDate: () => { throw new Error('corrupt') } }
    for (const bad of [null, undefined, '2026-03-29', 1774765800000, {}, throwing, new Date('nope')]) {
      expect(toDate(bad)).toBeNull()
    }
  })
})

describe('aggregateComplaints', () => {
  it('counts by local day and records real zeros for covered days', () => {
    const { series, ...rest } = aggregate([
      record('2026-03-29'), record('2026-03-29'), record('2026-03-27'),
    ])
    expect(series).toEqual([{
      wardId: 'WARD-01',
      wardName: 'Central',
      category: 'Water Leakage',
      days: [
        { date: '2026-03-25', count: 0 },
        { date: '2026-03-26', count: 0 },
        { date: '2026-03-27', count: 1 },
        { date: '2026-03-28', count: 0 },
        { date: '2026-03-29', count: 2 },
      ],
    }])
    expect(rest).toMatchObject({
      coverageStart: '2026-03-25', coverageEnd: '2026-03-29', truncated: false, uncoveredTargetDates: [], countedRecords: 3,
    })
  })

  it('splits complaints at local midnight', () => {
    const [{ days }] = aggregate([
      record('', { createdAt: new Date('2026-03-28T18:30:00Z') }),
      record('', { createdAt: new Date('2026-03-28T18:29:59Z') }),
    ]).series
    expect(days.slice(-2)).toEqual([{ date: '2026-03-28', count: 1 }, { date: '2026-03-29', count: 1 }])
  })

  it('skips and counts records with invalid timestamps, wards or categories', () => {
    const result = aggregate([
      record('2026-03-29'),
      record('2026-03-29', { createdAt: null }),
      record('2026-03-29', { createdAt: '2026-03-29' }),
      record('2026-03-29', { wardId: undefined }),
      record('2026-03-29', { category: ' ' }),
    ])
    expect(result.countedRecords).toBe(1)
    expect(result.skippedRecords).toEqual({ invalidTimestamp: 2, missingWard: 1, missingCategory: 1 })
    expect(result.series).toHaveLength(1)
  })

  it('ignores complaints from today and from before the window', () => {
    expect(aggregate([record('2026-03-30'), record('2026-03-24')])).toMatchObject({ countedRecords: 0, series: [] })
  })

  it('separates wards and categories, and merges spelling variants', () => {
    const { series } = aggregate([
      record('2026-03-29'),
      record('2026-03-29', { category: 'water leakage', wardId: 'ward-01' }),
      record('2026-03-29', { category: 'Other' }),
      record('2026-03-29', { wardId: 'WARD-02' }),
    ])
    expect(series.map(({ wardId, category, days }) => [wardId, category, days.at(-1)?.count])).toEqual([
      ['WARD-01', 'Other', 1], ['WARD-01', 'Water Leakage', 2], ['WARD-02', 'Water Leakage', 1],
    ])
  })

  it('uses the newest available ward name', () => {
    const { series } = aggregate([
      record('2026-03-29', { wardName: undefined }),
      record('2026-03-28', { wardName: 'New name' }),
      record('2026-03-27', { wardName: 'Old name' }),
    ])
    expect(series[0].wardName).toBe('New name')
  })

  it('treats days up to the first ever complaint as unknown, not zero', () => {
    const result = aggregate([record('2026-03-29')], { firstComplaintAt: noon('2026-03-26') })
    expect(result.coverageStart).toBe('2026-03-27')
    expect(result.series[0].days.map(day => day.date)).toEqual(['2026-03-27', '2026-03-28', '2026-03-29'])
  })

  it('drops the partly read day and everything before it when truncated', () => {
    const result = aggregate(
      [record('2026-03-29'), record('2026-03-28'), record('2026-03-27')],
      { newestUnreadAt: noon('2026-03-27') }
    )
    expect(result).toMatchObject({ truncated: true, coverageStart: '2026-03-28', countedRecords: 2 })
    expect(result.series[0].days).toEqual([{ date: '2026-03-28', count: 1 }, { date: '2026-03-29', count: 1 }])
  })

  it('refuses to judge a target day that was not read in full', () => {
    expect(aggregate([record('2026-03-29')], { newestUnreadAt: noon('2026-03-29') })).toMatchObject({
      truncated: true, coverageStart: null, coverageEnd: null, series: [], uncoveredTargetDates: ['2026-03-29'],
    })
  })

  it('returns no coverage when there are no complaints at all', () => {
    expect(aggregate([], { firstComplaintAt: null })).toMatchObject({
      coverageStart: null, truncated: false, series: [], uncoveredTargetDates: ['2026-03-29'],
    })
  })
})

describe('toAnomalyInputs', () => {
  it('pairs each covered target day with only the days before it', () => {
    const [series] = aggregate([record('2026-03-29'), record('2026-03-28')]).series
    const inputs = toAnomalyInputs(series, ['2026-03-20', '2026-03-28', '2026-03-29'])
    expect(inputs.map(({ targetDate, observedCount, history }) => [targetDate, observedCount, history.at(-1)?.date]))
      .toEqual([['2026-03-28', 1, '2026-03-27'], ['2026-03-29', 1, '2026-03-28']])
  })
})
