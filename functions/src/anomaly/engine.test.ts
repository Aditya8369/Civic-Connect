import { describe, expect, it } from 'vitest'
import { ALGORITHM_VERSION, AnomalyConfigError, DEFAULT_ANOMALY_CONFIG, resolveAnomalyConfig } from './config.js'
import { detectAnomaly, median, medianAbsoluteDeviation, modifiedZScore } from './engine.js'
import type { AnomalyConfig, AnomalyInput, DailyCount } from './types.js'

const TARGET = '2026-03-29'

/** The date `days` before the target day. */
function daysBefore(days: number): string {
  return new Date(Date.parse(`${TARGET}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10)
}

/** Lays counts on consecutive days, with the last count on the day before the target. */
function historyOf(counts: number[]): DailyCount[] {
  return counts.map((count, index) => ({ date: daysBefore(counts.length - index), count }))
}

function repeat(pattern: number[], length: number): number[] {
  return Array.from({ length }, (_, index) => pattern[index % pattern.length])
}

function detect(observedCount: number, history: DailyCount[], config: Partial<AnomalyConfig> = {}, input: Partial<AnomalyInput> = {}) {
  return detectAnomaly(
    { wardId: 'WARD-01', category: 'Water Leakage', targetDate: TARGET, observedCount, history, ...input },
    config
  )
}

// Median 3, MAD 1: each extra complaint adds 0.6745 to the score.
const STEADY = historyOf(repeat([2, 3, 4], 27))

describe('statistics', () => {
  it('computes the median of odd, even and unsorted input without mutating it', () => {
    const values = [9, 1, 5]
    expect(median(values)).toBe(5)
    expect(values).toEqual([9, 1, 5])
    expect(median([10, 2, 3, 1])).toBe(2.5)
  })

  it('rejects an empty median', () => {
    expect(() => median([])).toThrow(RangeError)
  })

  it('computes MAD, which one outlier barely moves', () => {
    expect(medianAbsoluteDeviation([2, 3, 2, 3])).toBe(0.5)
    expect(medianAbsoluteDeviation([1, 2, 3, 4, 5])).toBe(1)
    expect(medianAbsoluteDeviation([1, 2, 3, 4, 500])).toBe(1)
  })

  it('computes the modified Z-score and leaves it undefined for zero MAD', () => {
    expect(modifiedZScore(12, 2.5, 0.5)).toBe(12.8155)
    expect(modifiedZScore(12, 2, 0)).toBeNull()
  })
})

describe('detectAnomaly', () => {
  it('treats usual activity as normal', () => {
    expect(detect(3, STEADY)).toMatchObject({ status: 'normal', reason: 'no_increase', increase: 0, score: 0 })
  })

  it('flags the example from issue #823 when its short history is explicitly allowed', () => {
    const history = historyOf([2, 3, 2, 3])
    expect(detect(12, history, { minHistoryDays: 4 })).toMatchObject({
      status: 'anomaly',
      severity: 'HIGH',
      method: 'modified_z_score',
      score: 12.8155,
      increase: 9.5,
      baseline: { median: 2.5, mean: 2.5, mad: 0.5, sampleSize: 4 },
    })
    expect(detect(12, history).status).toBe('insufficient_history')
  })

  it.each([
    [8, 'normal', undefined],
    [9, 'anomaly', 'LOW'],
    [10, 'anomaly', 'LOW'],
    [11, 'anomaly', 'MEDIUM'],
    [14, 'anomaly', 'MEDIUM'],
    [15, 'anomaly', 'HIGH'],
  ])('classifies %i complaints against a median of 3 as %s %s', (observed, status, severity) => {
    const result = detect(observed, STEADY)
    expect(result.status).toBe(status)
    expect('severity' in result ? result.severity : undefined).toBe(severity)
  })

  it('does not flag a high score when the increase is too small to matter', () => {
    const tightTiers = DEFAULT_ANOMALY_CONFIG.severityTiers.map(tier => ({ ...tier, minScore: 1 }))
    expect(detect(5, STEADY, { severityTiers: tightTiers })).toMatchObject({
      status: 'normal', reason: 'below_thresholds', score: 1.349, increase: 2,
    })
  })

  it('caps severity by the increase even when the score is extreme', () => {
    // Median 2.5 and MAD 0.5, so 7 complaints score 6.07 with an increase of 4.5.
    expect(detect(7, historyOf(repeat([2, 3], 28)))).toMatchObject({ severity: 'LOW', score: 6.0705 })
  })

  it('does not flag a count below the minimum', () => {
    expect(detect(4, historyOf(repeat([0, 1], 28)))).toMatchObject({
      status: 'normal', reason: 'below_minimum_count',
    })
  })

  it('never flags a drop in complaints', () => {
    expect(detect(0, historyOf(repeat([19, 20, 21], 27)))).toMatchObject({ status: 'normal', reason: 'no_increase' })
  })

  describe('zero MAD', () => {
    const constant = historyOf(repeat([2], 28))

    it.each([
      [6, undefined],
      [7, 'LOW'],
      [10, 'MEDIUM'],
      [14, 'HIGH'],
    ])('uses the increase alone: %i complaints against a constant 2 gives %s', (observed, severity) => {
      const result = detect(observed, constant)
      expect(result).toMatchObject({ method: 'zero_mad_fallback', score: null, baseline: { mad: 0 } })
      expect('severity' in result ? result.severity : undefined).toBe(severity)
    })

    it('handles all-zero history', () => {
      const zeros = historyOf(repeat([0], 28))
      expect(detect(0, zeros)).toMatchObject({ status: 'normal', reason: 'no_increase' })
      expect(detect(1, zeros)).toMatchObject({ status: 'normal', reason: 'below_minimum_count' })
      expect(detect(5, zeros)).toMatchObject({ status: 'anomaly', severity: 'LOW', score: null })
    })
  })

  describe('history quality', () => {
    it('requires the minimum number of days, inclusive', () => {
      expect(detect(30, historyOf(repeat([2, 3], 13)))).toMatchObject({
        status: 'insufficient_history', sampleSize: 13, requiredSampleSize: 14,
      })
      expect(detect(30, historyOf(repeat([2, 3], 14))).status).toBe('anomaly')
    })

    it('reports empty history as insufficient', () => {
      expect(detect(30, [])).toMatchObject({ status: 'insufficient_history', sampleSize: 0 })
    })

    it('does not fill missing dates with zeros', () => {
      const everyOtherDay = historyOf(repeat([4], 28)).filter((_, index) => index % 2 === 0)
      expect(detect(4, everyOtherDay)).toMatchObject({ baseline: { sampleSize: 14, median: 4 } })
    })

    it('excludes and counts malformed, negative and fractional observations', () => {
      const bad = [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, '4' as unknown as number]
        .map((count, index) => ({ date: daysBefore(28 - index), count }))
      const badDates = ['2026-02-30', '29/03/2026', undefined as unknown as string].map(date => ({ date, count: 500 }))
      expect(detect(3, [...historyOf(repeat([2, 3, 4], 21)), ...bad, ...badDates])).toMatchObject({
        status: 'normal', excludedObservations: 8, baseline: { sampleSize: 21, median: 3 },
      })
    })

    it('drops every copy of a duplicated date, whatever the order', () => {
      const duplicate = { date: STEADY[0].date, count: 900 }
      const expected = { excludedObservations: 2, baseline: { sampleSize: 26 } }
      expect(detect(3, [...STEADY, duplicate])).toMatchObject(expected)
      expect(detect(3, [duplicate, ...STEADY])).toMatchObject(expected)
    })

    it('ignores the target day, later days and days before the window', () => {
      const outside = [daysBefore(0), daysBefore(-1), daysBefore(29)].map(date => ({ date, count: 1000 }))
      expect(detect(12, [...STEADY, ...outside])).toEqual(detect(12, STEADY))
    })

    it('includes the first and last day of the window', () => {
      expect(detect(3, historyOf(repeat([3], 28)))).toMatchObject({
        baseline: { sampleSize: 28, windowStart: daysBefore(28), windowEnd: daysBefore(1) },
      })
    })
  })

  it.each([-1, 2.5, Number.NaN, Number.POSITIVE_INFINITY, '12' as unknown as number])(
    'rejects an invalid observed count (%s)', observed => {
      expect(detect(observed, STEADY)).toMatchObject({ status: 'invalid_input', reason: 'invalid_observed_count' })
    })

  it.each(['2026-02-30', '2026-3-1', 'yesterday', ''])('rejects an invalid target date (%s)', targetDate => {
    expect(detect(12, STEADY, {}, { targetDate })).toMatchObject({ status: 'invalid_input', reason: 'invalid_target_date' })
  })

  it('judges wards with different baselines independently', () => {
    const busy = historyOf(repeat([10, 12, 14], 27))
    expect(detect(12, STEADY, {}, { wardId: 'WARD-01' })).toMatchObject({ wardId: 'WARD-01', status: 'anomaly' })
    expect(detect(12, busy, {}, { wardId: 'WARD-02' })).toMatchObject({ wardId: 'WARD-02', status: 'normal' })
  })

  it('judges categories independently', () => {
    const garbage = historyOf(repeat([8, 10, 12], 27))
    expect(detect(12, STEADY)).toMatchObject({ category: 'Water Leakage', status: 'anomaly' })
    expect(detect(12, garbage, {}, { category: 'Garbage & Sanitation' })).toMatchObject({
      category: 'Garbage & Sanitation', status: 'normal',
    })
  })

  it('is deterministic, order independent and does not mutate its input', () => {
    const history = STEADY.map(entry => Object.freeze({ ...entry }))
    const first = detect(12, Object.freeze(history) as DailyCount[])
    expect(detect(12, history)).toEqual(first)
    expect(detect(12, [...history].reverse())).toEqual(first)
  })

  it('treats thresholds as inclusive', () => {
    const tiersWithLowScore = (minScore: number) => DEFAULT_ANOMALY_CONFIG.severityTiers.map(
      tier => tier.severity === 'LOW' ? { ...tier, minScore } : tier)
    // 7 complaints score exactly 0.6745 * 4 = 2.698.
    expect(detect(7, STEADY, { severityTiers: tiersWithLowScore(2.698) }).status).toBe('anomaly')
    expect(detect(7, STEADY, { severityTiers: tiersWithLowScore(2.6981) }).status).toBe('normal')
  })

  it('explains results with the figures behind them', () => {
    expect(detect(12, STEADY)).toMatchObject({
      algorithmVersion: ALGORITHM_VERSION,
      explanation: '12 complaints received, against a median of 3 per day over 27 observed days (+9). ' +
        'The modified Z-score is 6.07 (MAD 1). Flagged as MEDIUM.',
    })
    expect(detect(14, historyOf(repeat([2], 28))).explanation).toContain('MAD is 0')
    expect(detect(1, []).explanation).toContain('14 are required')
  })
})

describe('resolveAnomalyConfig', () => {
  const [low, medium, high] = DEFAULT_ANOMALY_CONFIG.severityTiers

  it('accepts the defaults and partial overrides', () => {
    expect(resolveAnomalyConfig()).toEqual(DEFAULT_ANOMALY_CONFIG)
    expect(resolveAnomalyConfig({ historyWindowDays: 56 })).toMatchObject({ historyWindowDays: 56, minHistoryDays: 14 })
  })

  it.each<[string, Partial<AnomalyConfig>]>([
    ['zero window', { historyWindowDays: 0 }],
    ['fractional window', { historyWindowDays: 14.5 }],
    ['NaN minimum history', { minHistoryDays: Number.NaN }],
    ['minimum history longer than the window', { historyWindowDays: 7, minHistoryDays: 8 }],
    ['negative minimum count', { minObservedCount: -1 }],
    ['missing tier', { severityTiers: [low, medium] }],
    ['tiers out of order', { severityTiers: [high, medium, low] }],
    ['zero threshold', { severityTiers: [{ ...low, minIncrease: 0 }, medium, high] }],
    ['threshold that falls as severity rises', { severityTiers: [low, medium, { ...high, minScore: 4 }] }],
  ])('rejects %s', (_name, overrides) => {
    expect(() => resolveAnomalyConfig(overrides)).toThrow(AnomalyConfigError)
    expect(() => detect(12, STEADY, overrides)).toThrow(AnomalyConfigError)
  })
})
