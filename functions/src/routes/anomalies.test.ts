import express from 'express'
import type { Firestore } from 'firebase-admin/firestore'
import request from 'supertest'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { verifyIdToken, getAdminFirestore } = vi.hoisted(() => ({
  verifyIdToken: vi.fn(),
  getAdminFirestore: vi.fn(),
}))

vi.mock('../admin.js', () => ({ getAdminAuth: () => ({ verifyIdToken }), getAdminFirestore }))

import { NOW, complaints, fakeFirestore } from '../../test-support/fakeFirestore.js'
import { fakeAlertsDb } from '../../test-support/fakeAlertsDb.js'
import { createAlertId, type AnomalyAlertStore } from '../anomaly/alerts.js'
import { createFirestoreAlertStore } from '../anomaly/alertStore.js'
import { app, errorHandler } from '../app.js'
import { createAnomaliesRouter } from './anomalies.js'

const PATH = '/api/v1/anomalies'
const SPIKE_ID = createAlertId('WARD-01', 'Water Leakage', '2026-03-29')
const ENDPOINTS = [
  ['get', PATH],
  ['post', `${PATH}/detect`],
  ['patch', `${PATH}/${SPIKE_ID}/status`],
] as const

const createStore = () => createFirestoreAlertStore(fakeAlertsDb().db)

const steadyHistory = Array.from({ length: 30 }, (_, index) => complaints(index + 2, 2 + (index % 3))).flat()
const spikeData = [...steadyHistory, ...complaints(1, 15)]

function createClient({ db = fakeFirestore(spikeData).db, store = createStore() }: {
  db?: Firestore
  store?: AnomalyAlertStore
} = {}) {
  const testApp = express()
  testApp.use(express.json())
  testApp.use(PATH, createAnomaliesRouter({ getDb: () => db, getStore: () => store, now: () => NOW }))
  testApp.use(errorHandler)
  const send = (method: 'get' | 'post' | 'patch', path: string) =>
    request(testApp)[method](path).set('authorization', 'Bearer valid-token')
  return {
    list: (query = '') => send('get', `${PATH}${query}`),
    detect: (body?: object) => send('post', `${PATH}/detect`).send(body),
    review: (id: string, body?: object) => send('patch', `${PATH}/${id}/status`).send(body),
  }
}

beforeEach(() => {
  verifyIdToken.mockReset().mockResolvedValue({ uid: 'admin-1', role: 'admin' })
  getAdminFirestore.mockReset().mockImplementation(() => fakeAlertsDb().db)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('access control on the deployed app', () => {
  describe.each(ENDPOINTS)('%s %s', (method, path) => {
    it('rejects a missing token', async () => {
      const response = await request(app)[method](path).expect(401)
      expect(response.body.error.code).toBe('unauthenticated')
      expect(verifyIdToken).not.toHaveBeenCalled()
    })

    it('rejects an invalid token without exposing details', async () => {
      verifyIdToken.mockRejectedValue(new Error('private verifier details'))
      const response = await request(app)[method](path).set('authorization', 'Bearer bad').expect(401)
      expect(response.text).not.toContain('private')
    })

    it.each(['citizen', 'officer', undefined])('rejects the role %s even if the request claims admin', async role => {
      verifyIdToken.mockResolvedValue({ uid: 'user-1', role })
      const response = await request(app)[method](path)
        .set('authorization', 'Bearer valid-token').set('x-role', 'admin').query({ role: 'admin' }).expect(403)
      expect(response.body.error.code).toBe('permission_denied')
      expect(getAdminFirestore).not.toHaveBeenCalled()
    })

    it('checks for token revocation', async () => {
      await request(app)[method](path).set('authorization', 'Bearer valid-token')
      expect(verifyIdToken).toHaveBeenCalledWith('valid-token', true)
    })
  })

  it('detects, lists and reviews through one Firestore database', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW })
    try {
      const issues = fakeFirestore(spikeData).db
      const alerts = fakeAlertsDb().db
      getAdminFirestore.mockReturnValue({
        collection: (name: string) => (name === 'issues' ? issues : alerts).collection(name),
        runTransaction: alerts.runTransaction,
      })
      // A separate user keeps this test's detection quota independent of the others.
      verifyIdToken.mockResolvedValue({ uid: 'admin-e2e', role: 'admin' })
      const send = (method: 'get' | 'post' | 'patch', path: string) =>
        request(app)[method](path).set('authorization', 'Bearer valid-token')

      const detected = await send('post', `${PATH}/detect`).expect(200)
      expect(detected.body.data).toMatchObject({ alertsCreated: 1, alertsUpdated: 0 })
      await send('patch', `${PATH}/${SPIKE_ID}/status`).send({ status: 'acknowledged' }).expect(200)
      const listed = await send('get', `${PATH}?status=acknowledged`).expect(200)
      expect(listed.body.data).toMatchObject({
        alerts: [{ id: SPIKE_ID, status: 'acknowledged', reviewedBy: 'admin-e2e' }],
        activeCounts: { HIGH: 1, total: 1 },
      })
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('POST /detect', () => {
  it('detects a spike, stores it and reports what was checked', async () => {
    const client = createClient()
    const { body } = await client.detect().expect(200)
    expect(body).toEqual({
      success: true,
      data: {
        algorithmVersion: 'mad-1.0.0',
        timeZone: 'Asia/Kolkata',
        targetDates: ['2026-03-29'],
        uncoveredTargetDates: [],
        coverageStart: '2026-03-01',
        coverageEnd: '2026-03-29',
        truncated: false,
        countedComplaints: expect.any(Number),
        skippedComplaints: { invalidTimestamp: 0, missingWard: 0, missingCategory: 0 },
        outcomes: { anomaly: 1, normal: 0, insufficient_history: 0, invalid_input: 0 },
        alertsCreated: 1,
        alertsUpdated: 0,
      },
    })
    const { body: listed } = await client.list().expect(200)
    expect(listed.data.activeCounts).toEqual({ HIGH: 1, MEDIUM: 0, LOW: 0, total: 1 })
    expect(listed.data.alerts).toEqual([expect.objectContaining({
      id: SPIKE_ID, wardId: 'WARD-01', wardName: 'Central', category: 'Water Leakage', severity: 'HIGH',
      observedCount: 15, status: 'new', firstDetectedAt: NOW.toISOString(),
      explanation: expect.stringContaining('Flagged as HIGH'),
    })])
  })

  it('does not duplicate alerts or lose a review when run again', async () => {
    const client = createClient()
    await client.detect().expect(200)
    await client.review(SPIKE_ID, { status: 'dismissed' }).expect(200)
    const { body } = await client.detect().expect(200)
    expect(body.data).toMatchObject({ alertsCreated: 0, alertsUpdated: 1 })
    const { body: listed } = await client.list().expect(200)
    expect(listed.data.alerts).toHaveLength(1)
    expect(listed.data.alerts[0]).toMatchObject({ status: 'dismissed', reviewedBy: 'admin-1' })
  })

  it('judges several completed days when asked', async () => {
    const { body } = await createClient().detect({ evaluationDays: 3 }).expect(200)
    expect(body.data.targetDates).toEqual(['2026-03-27', '2026-03-28', '2026-03-29'])
    expect(body.data.outcomes).toMatchObject({ anomaly: 1, normal: 2 })
  })

  it('reports insufficient history instead of raising an alert', async () => {
    const db = fakeFirestore([...complaints(5, 1), ...complaints(1, 40)]).db
    const { body } = await createClient({ db }).detect().expect(200)
    expect(body.data).toMatchObject({ outcomes: { anomaly: 0, insufficient_history: 1 }, alertsCreated: 0 })
  })

  it.each([
    { evaluationDays: 0 }, { evaluationDays: 8 }, { evaluationDays: 1.5 }, { evaluationDays: '3' },
    { evaluationDays: null }, { minObservedCount: 1 }, [],
  ])('rejects the body %j before reading anything', async body => {
    const { db, log } = fakeFirestore(spikeData)
    const response = await createClient({ db }).detect(body).expect(400)
    expect(response.body.error.code).toBe('invalid_request')
    expect(log).toEqual([])
  })

  it('hides Firestore failures', async () => {
    const db = fakeFirestore([], new Error('private database details')).db
    const response = await createClient({ db }).detect().expect(500)
    expect(response.body).toEqual({
      success: false, error: { code: 'internal_error', message: 'An unexpected error occurred.' },
    })
  })

  it('does not report success when saving fails', async () => {
    const store = { ...createStore(), save: vi.fn().mockRejectedValue(new Error('private write failure')) }
    const response = await createClient({ store }).detect().expect(500)
    expect(response.body.success).toBe(false)
    expect(response.text).not.toContain('private')
  })

  it('limits runs per administrator', async () => {
    const client = createClient({ db: fakeFirestore([]).db })
    for (let run = 0; run < 5; run += 1) await client.detect().expect(200)
    const limited = await client.detect().expect(429)
    expect(limited.body.error.code).toBe('rate_limit_exceeded')
    await client.list().expect(200)

    verifyIdToken.mockResolvedValue({ uid: 'admin-2', role: 'admin' })
    await client.detect().expect(200)
  })
})

describe('GET /', () => {
  it('returns an empty result when there are no alerts', async () => {
    const { body } = await createClient().list().expect(200)
    expect(body).toEqual({
      success: true, data: { alerts: [], activeCounts: { HIGH: 0, MEDIUM: 0, LOW: 0, total: 0 } },
    })
  })

  it('passes the status and limit to the store, with a default limit', async () => {
    const store = createStore()
    const list = vi.spyOn(store, 'list')
    const client = createClient({ store })
    await client.list('?status=resolved&limit=100').expect(200)
    expect(list).toHaveBeenLastCalledWith({ status: 'resolved', limit: 100 })
    await client.list().expect(200)
    expect(list).toHaveBeenLastCalledWith({ status: undefined, limit: 50 })
  })

  it.each([
    '?status=open', '?status=', '?status=new&status=resolved', '?limit=0', '?limit=101', '?limit=-1',
    '?limit=abc', '?limit=1.5', '?limit=5&limit=6',
  ])('rejects %s', async query => {
    const response = await createClient().list(query).expect(400)
    expect(response.body.error.code).toBe('invalid_request')
  })

  it('hides Firestore failures', async () => {
    const store = { ...createStore(), list: vi.fn().mockRejectedValue(new Error('private index URL')) }
    const response = await createClient({ store }).list().expect(500)
    expect(response.text).not.toContain('private')
  })
})

describe('PATCH /:id/status', () => {
  async function clientWithAlert() {
    const client = createClient()
    await client.detect().expect(200)
    return client
  }

  it('records the review under the verified user', async () => {
    const client = await clientWithAlert()
    const { body } = await client.review(SPIKE_ID, { status: 'acknowledged' }).expect(200)
    expect(body.data.alert).toMatchObject({
      id: SPIKE_ID, status: 'acknowledged', reviewedBy: 'admin-1', reviewedAt: NOW.toISOString(),
    })
  })

  it('accepts a repeated request', async () => {
    const client = await clientWithAlert()
    await client.review(SPIKE_ID, { status: 'resolved' }).expect(200)
    await client.review(SPIKE_ID, { status: 'resolved' }).expect(200)
  })

  it('rejects a transition that is not allowed', async () => {
    const client = await clientWithAlert()
    await client.review(SPIKE_ID, { status: 'resolved' }).expect(200)
    const response = await client.review(SPIKE_ID, { status: 'dismissed' }).expect(409)
    expect(response.body.error).toEqual({
      code: 'invalid_status_transition', message: 'An alert cannot change from resolved to dismissed.',
    })
  })

  it('returns 404 for an unknown alert', async () => {
    const response = await createClient().review(SPIKE_ID, { status: 'resolved' }).expect(404)
    expect(response.body.error.code).toBe('anomaly_not_found')
  })

  it.each(['abc', 'g'.repeat(40), '..%2Fissues', '__proto__'])('rejects the ID %s', async id => {
    const response = await createClient().review(id, { status: 'resolved' }).expect(400)
    expect(response.body.error.code).toBe('invalid_request')
  })

  it.each([
    undefined, {}, { status: 'new' }, { status: 'closed' }, { status: ['resolved'] },
    { status: 'resolved', reviewedBy: 'someone-else' },
  ])('rejects the body %j', async body => {
    const client = await clientWithAlert()
    const response = await client.review(SPIKE_ID, body).expect(400)
    expect(response.body.error.code).toBe('invalid_request')
  })

  it('hides Firestore failures', async () => {
    const store = { ...createStore(), review: vi.fn().mockRejectedValue(new Error('private write failure')) }
    const response = await createClient({ store }).review(SPIKE_ID, { status: 'resolved' }).expect(500)
    expect(response.text).not.toContain('private')
  })
})
