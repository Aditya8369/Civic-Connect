import type { Firestore } from 'firebase-admin/firestore'
import { describe, expect, it } from 'vitest'
import { NOW, complaints, fakeFirestore } from '../../test-support/fakeFirestore.js'
import { toAnomalyInputs } from './aggregation.js'
import { loadComplaintHistory } from './complaintSource.js'
import { AnomalyConfigError } from './config.js'
import { detectAnomaly } from './engine.js'

const load = (db: Firestore, config = {}, historyWindowDays = 28) =>
  loadComplaintHistory(db, { now: NOW, historyWindowDays, config })

describe('loadComplaintHistory', () => {
  it('produces input from which the engine detects a real spike', async () => {
    const history = Array.from({ length: 30 }, (_, index) => complaints(index + 2, 2 + (index % 3))).flat()
    const { db } = fakeFirestore([...history, ...complaints(1, 15), ...complaints(0, 50)])
    const result = await load(db)

    expect(result).toMatchObject({ timeZone: 'Asia/Kolkata', coverageStart: '2026-03-01', coverageEnd: '2026-03-29' })
    const [input] = toAnomalyInputs(result.series[0], result.window.targetDates)
    expect(input).toMatchObject({ observedCount: 15, targetDate: '2026-03-29' })
    expect(detectAnomaly(input)).toMatchObject({ status: 'anomaly', severity: 'HIGH', baseline: { median: 3, sampleSize: 28 } })
  })

  it('pages without losing or repeating complaints that share a timestamp', async () => {
    const { db, log } = fakeFirestore([...complaints(1, 7), ...complaints(2, 4), ...complaints(60, 1)])
    const result = await load(db, { pageSize: 3 })
    expect(result.countedRecords).toBe(11)
    expect(result.series[0].days.slice(-2).map(day => day.count)).toEqual([4, 7])
    expect(log.filter(entry => entry.limit === 3).map(entry => entry.returned)).toEqual([3, 3, 3, 2])
  })

  it('requests only the fields it needs', async () => {
    const { db, log } = fakeFirestore(complaints(1, 1))
    await load(db)
    expect(new Set(log.flatMap(entry => entry.fields))).toEqual(
      new Set(['createdAt', 'category', 'wardId', 'ward', 'wardName']))
  })

  it('stops at the document limit and discards the partly read day', async () => {
    const { db, log } = fakeFirestore([...complaints(1, 4), ...complaints(2, 4), ...complaints(3, 100)])
    const result = await load(db, { pageSize: 5, maxDocuments: 10 })
    expect(result).toMatchObject({ truncated: true, coverageStart: '2026-03-28', countedRecords: 8 })
    // Ten allowed, one to detect truncation, and one for the first-complaint lookup.
    expect(log.reduce((total, entry) => total + entry.returned, 0)).toBe(12)
  })

  it('is not truncated when the data exactly fills the limit', async () => {
    const { db } = fakeFirestore([...complaints(1, 9), ...complaints(5, 1), ...complaints(60, 1)])
    expect(await load(db, { pageSize: 5, maxDocuments: 10 })).toMatchObject({ truncated: false, countedRecords: 10 })
  })

  it('ignores missing and non-Timestamp creation times, including for the first complaint', async () => {
    const { db } = fakeFirestore([
      ...complaints(1, 2),
      ...complaints(10, 1),
      ...[undefined, null, 0, '2020-01-01'].flatMap(createdAt => complaints(1, 1, { createdAt })),
    ])
    // The first complaint is on 2026-03-20, a day that may be only partly recorded.
    expect(await load(db)).toMatchObject({ countedRecords: 2, coverageStart: '2026-03-21' })
  })

  it('counts complaints without a ward as skipped', async () => {
    const { db } = fakeFirestore([...complaints(1, 1), ...complaints(1, 2, { wardId: null }), ...complaints(60, 1)])
    expect(await load(db)).toMatchObject({ countedRecords: 1, skippedRecords: { missingWard: 2 } })
  })

  it('handles an empty collection', async () => {
    expect(await load(fakeFirestore([]).db)).toMatchObject({
      coverageStart: null, series: [], uncoveredTargetDates: ['2026-03-29'],
    })
  })

  it('passes Firestore failures to the caller', async () => {
    const failure = new Error('unavailable')
    await expect(load(fakeFirestore([], failure).db)).rejects.toBe(failure)
  })

  it.each([
    { evaluationDays: 0 }, { evaluationDays: 8 }, { pageSize: 0 }, { pageSize: 10_001 },
    { maxDocuments: 1.5 }, { timeZone: 'Mars/Olympus' },
  ])('rejects invalid configuration %o before reading anything', async config => {
    const { db, log } = fakeFirestore(complaints(1, 1))
    await expect(load(db, config)).rejects.toThrow(AnomalyConfigError)
    expect(log).toEqual([])
  })
})
