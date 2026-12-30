import { readFileSync } from 'node:fs'
import { Timestamp } from 'firebase-admin/firestore'
import { describe, expect, it } from 'vitest'
import { fakeAlertsDb } from '../../test-support/fakeAlertsDb.js'
import { AlertNotFoundError, InvalidStatusTransitionError, createAlertId, type AlertDraft } from './alerts.js'
import { ALERTS_COLLECTION, createFirestoreAlertStore } from './alertStore.js'

const FIRST_RUN = new Date('2026-03-30T06:00:00Z')
const SECOND_RUN = new Date('2026-03-30T09:00:00Z')
const REVIEW_TIME = new Date('2026-03-30T08:00:00Z')

function draft(overrides: Partial<AlertDraft> = {}): AlertDraft {
  const base: Omit<AlertDraft, 'id'> = {
    algorithmVersion: 'mad-1.0.0',
    wardId: 'WARD-01',
    wardName: 'Central',
    category: 'Water Leakage',
    targetDate: '2026-03-29',
    timeZone: 'Asia/Kolkata',
    severity: 'HIGH',
    observedCount: 15,
    baseline: { median: 3, mean: 3, mad: 1, sampleSize: 28, windowStart: '2026-03-01', windowEnd: '2026-03-28' },
    increase: 12,
    method: 'modified_z_score',
    score: 8.094,
    excludedObservations: 0,
    explanation: 'Flagged as HIGH.',
    ...overrides,
  }
  return { ...base, id: createAlertId(base.wardId, base.category, base.targetDate) }
}

function setup() {
  const fake = fakeAlertsDb()
  return { fake, store: createFirestoreAlertStore(fake.db) }
}

const ID = draft().id

describe('save', () => {
  it('stores the evidence, version and window with a new review status', async () => {
    const { fake, store } = setup()
    expect(await store.save([draft()], FIRST_RUN)).toEqual({ created: 1, updated: 0 })
    const { id: _id, ...detection } = draft()
    expect(fake.stored(ID)).toEqual({
      ...detection,
      status: 'new',
      firstDetectedAt: Timestamp.fromDate(FIRST_RUN),
      lastDetectedAt: Timestamp.fromDate(FIRST_RUN),
      reviewedBy: null,
      reviewedAt: null,
    })
  })

  it('refreshes an existing alert instead of duplicating it', async () => {
    const { fake, store } = setup()
    await store.save([draft()], FIRST_RUN)
    const changed = draft({ observedCount: 10, severity: 'LOW', score: 4.7215 })
    expect(await store.save([changed], SECOND_RUN)).toEqual({ created: 0, updated: 1 })
    expect(fake.size()).toBe(1)
    expect(await store.list({ limit: 10 })).toEqual([expect.objectContaining({
      id: ID, observedCount: 10, severity: 'LOW', status: 'new',
      firstDetectedAt: FIRST_RUN.toISOString(), lastDetectedAt: SECOND_RUN.toISOString(),
    })])
  })

  it.each(['acknowledged', 'resolved', 'dismissed'] as const)('keeps a %s decision when detection runs again', async status => {
    const { store } = setup()
    await store.save([draft()], FIRST_RUN)
    await store.review(ID, status, 'admin-1', REVIEW_TIME)
    await store.save([draft({ observedCount: 20 })], SECOND_RUN)
    expect(await store.list({ limit: 10 })).toEqual([expect.objectContaining({
      status, reviewedBy: 'admin-1', reviewedAt: REVIEW_TIME.toISOString(), observedCount: 20,
    })])
  })

  it('creates one alert when two runs happen at the same moment', async () => {
    const { fake, store } = setup()
    const results = await Promise.all([store.save([draft()], FIRST_RUN), store.save([draft()], SECOND_RUN)])
    expect(results.map(result => result.created).sort()).toEqual([0, 1])
    expect(fake.size()).toBe(1)
    // The losing run was retried, so the conflict really happened.
    expect(fake.stats).toEqual({ attempts: 3, commits: 2 })
  })

  it('keeps a decision made while detection is saving', async () => {
    const { fake, store } = setup()
    await store.save([draft()], FIRST_RUN)
    await Promise.all([
      store.save([draft({ observedCount: 20 })], SECOND_RUN),
      store.review(ID, 'dismissed', 'admin-1', REVIEW_TIME),
    ])
    expect(fake.stored(ID)).toMatchObject({ status: 'dismissed', reviewedBy: 'admin-1', observedCount: 20 })
  })

  it('separates days, wards and categories', async () => {
    const { store } = setup()
    const drafts = [
      draft(), draft({ targetDate: '2026-03-28' }), draft({ wardId: 'WARD-02' }), draft({ category: 'Other' }),
    ]
    expect(await store.save(drafts, FIRST_RUN)).toEqual({ created: 4, updated: 0 })
  })

  it('splits large runs into several transactions', async () => {
    const { fake, store } = setup()
    const drafts = Array.from({ length: 205 }, (_, index) => draft({ wardId: `WARD-${index}` }))
    expect(await store.save(drafts, FIRST_RUN)).toEqual({ created: 205, updated: 0 })
    expect(fake.stats.commits).toBe(3)
  })

  it('does nothing when there are no anomalies', async () => {
    const { fake, store } = setup()
    expect(await store.save([], FIRST_RUN)).toEqual({ created: 0, updated: 0 })
    expect(fake.stats.attempts).toBe(0)
  })

  it('reports a failed write and recovers on the next run', async () => {
    const { fake, store } = setup()
    const failure = new Error('unavailable')
    fake.failNextCommit(failure)
    await expect(store.save([draft()], FIRST_RUN)).rejects.toBe(failure)
    expect(fake.size()).toBe(0)
    expect(await store.save([draft()], SECOND_RUN)).toEqual({ created: 1, updated: 0 })
  })
})

describe('review', () => {
  it('records who decided and when, and leaves the evidence alone', async () => {
    const { fake, store } = setup()
    await store.save([draft()], FIRST_RUN)
    const before = fake.stored(ID)
    const alert = await store.review(ID, 'acknowledged', 'admin-1', REVIEW_TIME)
    expect(alert).toMatchObject({ status: 'acknowledged', reviewedBy: 'admin-1', reviewedAt: REVIEW_TIME.toISOString() })
    expect(fake.stored(ID)).toEqual({
      ...before, status: 'acknowledged', reviewedBy: 'admin-1', reviewedAt: Timestamp.fromDate(REVIEW_TIME),
    })
    expect(await store.list({ limit: 1 })).toEqual([alert])
  })

  it('keeps the original reviewer when a decision is repeated', async () => {
    const { store } = setup()
    await store.save([draft()], FIRST_RUN)
    const first = await store.review(ID, 'resolved', 'admin-1', REVIEW_TIME)
    expect(await store.review(ID, 'resolved', 'admin-2', SECOND_RUN)).toEqual(first)
  })

  it('rejects a disallowed change without writing', async () => {
    const { fake, store } = setup()
    await store.save([draft()], FIRST_RUN)
    await store.review(ID, 'resolved', 'admin-1', REVIEW_TIME)
    const before = fake.stored(ID)
    await expect(store.review(ID, 'dismissed', 'admin-2', SECOND_RUN)).rejects.toThrow(InvalidStatusTransitionError)
    expect(fake.stored(ID)).toEqual(before)
  })

  it('lets only one of two conflicting decisions win', async () => {
    const { store } = setup()
    await store.save([draft()], FIRST_RUN)
    const results = await Promise.allSettled([
      store.review(ID, 'resolved', 'admin-1', REVIEW_TIME),
      store.review(ID, 'dismissed', 'admin-2', REVIEW_TIME),
    ])
    expect(results.map(result => result.status).sort()).toEqual(['fulfilled', 'rejected'])
    expect(results.find(result => result.status === 'rejected')).toMatchObject({
      reason: expect.any(InvalidStatusTransitionError),
    })
  })

  it('does not create an alert that was never detected', async () => {
    const { fake, store } = setup()
    await expect(store.review(ID, 'resolved', 'admin-1', REVIEW_TIME)).rejects.toThrow(AlertNotFoundError)
    expect(fake.size()).toBe(0)
  })
})

describe('list and countActive', () => {
  async function populated() {
    const context = setup()
    const drafts = [
      draft({ targetDate: '2026-03-27', severity: 'LOW' }),
      draft({ targetDate: '2026-03-29' }),
      draft({ targetDate: '2026-03-28', severity: 'MEDIUM' }),
      draft({ targetDate: '2026-03-26' }),
    ]
    await context.store.save(drafts, FIRST_RUN)
    await context.store.review(drafts[2].id, 'acknowledged', 'admin-1', REVIEW_TIME)
    await context.store.review(drafts[3].id, 'resolved', 'admin-1', REVIEW_TIME)
    return context
  }

  it('lists the newest days first, within the limit', async () => {
    const { store } = await populated()
    expect((await store.list({ limit: 3 })).map(alert => alert.targetDate)).toEqual(['2026-03-29', '2026-03-28', '2026-03-27'])
  })

  it('filters by status with a query that has a declared index', async () => {
    const { fake, store } = await populated()
    expect((await store.list({ status: 'new', limit: 10 })).map(alert => alert.targetDate)).toEqual(['2026-03-29', '2026-03-27'])
    expect(fake.queries).toEqual(['status ==, sort targetDate'])

    const { indexes } = JSON.parse(readFileSync(new URL('../../../firestore.indexes.json', import.meta.url), 'utf8'))
    expect(indexes).toContainEqual({
      collectionGroup: ALERTS_COLLECTION,
      queryScope: 'COLLECTION',
      fields: [{ fieldPath: 'status', order: 'ASCENDING' }, { fieldPath: 'targetDate', order: 'DESCENDING' }],
    })
  })

  it('counts new and acknowledged alerts by severity', async () => {
    const { store } = await populated()
    expect(await store.countActive()).toEqual({ HIGH: 1, MEDIUM: 1, LOW: 1, total: 3 })
  })
})
