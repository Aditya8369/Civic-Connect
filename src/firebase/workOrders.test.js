import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockState = vi.hoisted(() => ({
  docs: new Map(),
  writes: [],
  autoId: 0,
  lastQueryConstraints: [],
}))

vi.mock('./services', () => ({ db: { __mock: true } }))

vi.mock('firebase/firestore', () => ({
  collection: vi.fn((_db, path) => ({ type: 'collection', path })),
  doc: vi.fn((refOrDb, ...segments) => {
    if (refOrDb && refOrDb.type === 'collection') {
      mockState.autoId += 1
      return { type: 'doc', path: `${refOrDb.path}/auto-${mockState.autoId}`, id: `auto-${mockState.autoId}` }
    }
    const path = segments.join('/')
    const id = segments[segments.length - 1]
    return { type: 'doc', path, id }
  }),
  serverTimestamp: vi.fn(() => 'SERVER_TS'),
  limit: vi.fn((n) => ({ type: 'limit', value: n })),
  where: vi.fn((field, op, value) => ({ type: 'where', field, op, value })),
  orderBy: vi.fn((field, dir) => ({ type: 'orderBy', field, dir })),
  query: vi.fn((col, ...constraints) => {
    mockState.lastQueryConstraints = constraints
    return { type: 'query', col, constraints }
  }),
  onSnapshot: vi.fn((_q, onNext) => {
    onNext({ docs: [] })
    return () => {}
  }),
  updateDoc: vi.fn(async (ref, data) => {
    mockState.writes.push({ op: 'updateDoc', path: ref.path, data })
  }),
  writeBatch: vi.fn(() => {
    const ops = []
    return {
      update: (ref, data) => ops.push({ op: 'update', path: ref.path, data }),
      set: (ref, data) => ops.push({ op: 'set', path: ref.path, data }),
      commit: async () => mockState.writes.push(...ops),
    }
  }),
  runTransaction: vi.fn(async (_db, fn) => {
    const staged = []
    const tx = {
      get: async (ref) => {
        const value = mockState.docs.get(ref.path)
        return {
          exists: () => value !== undefined,
          data: () => value,
          id: ref.id,
        }
      },
      set: (ref, data) => staged.push({ op: 'set', path: ref.path, data }),
      update: (ref, data) => staged.push({ op: 'update', path: ref.path, data }),
    }
    const res = await fn(tx)
    mockState.writes.push(...staged)
    return res
  }),
}))

import {
  createWorkOrder,
  subscribeWorkOrders,
  subscribeOfficerWorkOrders,
  DEFAULT_WORK_ORDER_LIMIT,
} from './workOrders'

describe('workOrders atomic dispatch & bounded subscriptions', () => {
  beforeEach(() => {
    mockState.docs.clear()
    mockState.docs.set('officers/officer-9', { name: 'Crew Alpha', department: 'Roads', active: true })
    mockState.writes = []
    mockState.autoId = 0
    mockState.lastQueryConstraints = []
  })

  it('creates a Draft work order without requiring ticket mutations', async () => {
    const result = await createWorkOrder({
      wardId: 'WARD-02',
      department: 'Roads & Infrastructure',
      ticketIds: ['iss-1'],
    }, 'admin-1')

    expect(result.status).toBe('Draft')
    expect(mockState.writes.filter((w) => w.op === 'set' && w.path.startsWith('workOrders/'))).toHaveLength(1)
    expect(mockState.writes.filter((w) => w.op === 'update')).toHaveLength(0)
  })

  it('atomically dispatches valid tickets, emits audit events, and notifies officer & citizens', async () => {
    mockState.docs.set('issues/iss-1', { status: 'Pending', reportedBy: 'cit-1', complaintId: 'CMP-1' })
    mockState.docs.set('issues/iss-2', { status: 'Reopened', reportedBy: 'cit-2', complaintId: 'CMP-2' })

    const res = await createWorkOrder({
      wardId: 'WARD-01',
      department: 'Roads & Infrastructure',
      assignedCrewId: 'officer-9',
      assignedCrewName: 'Crew Alpha',
      ticketIds: ['iss-1', 'iss-2', 'iss-1'], // duplicate ID deduped
    }, 'admin-1')

    expect(res.dispatchedCount).toBe(2)
    expect(res.ticketIds).toEqual(['iss-1', 'iss-2'])
    expect(mockState.writes.filter((w) => w.op === 'set' && w.path.startsWith('workOrders/'))).toHaveLength(1)
    expect(mockState.writes.filter((w) => w.op === 'update' && w.path.startsWith('issues/'))).toHaveLength(2)
    expect(mockState.writes.filter((w) => w.op === 'set' && w.path.includes('/events/'))).toHaveLength(2)
    expect(mockState.writes.find((w) => w.path === 'officers/officer-9').data).toMatchObject({ activeComplaints: 2 })
    expect(mockState.writes.filter((w) => w.op === 'set' && w.path.startsWith('notifications/'))).toHaveLength(3)
  })

  it('aborts entire transaction when any ticket is missing or non-dispatchable', async () => {
    mockState.docs.set('issues/iss-1', { status: 'Pending', reportedBy: 'cit-1' })
    mockState.docs.set('issues/iss-2', { status: 'Resolved', reportedBy: 'cit-2' })

    await expect(
      createWorkOrder({
        assignedCrewId: 'officer-9',
        ticketIds: ['iss-1', 'iss-2', 'iss-missing'],
      }, 'admin-1')
    ).rejects.toThrow(/WORK_ORDER_DISPATCH_CONFLICT|ticket conflicts/i)

    expect(mockState.writes).toHaveLength(0)
  })

  it('bounds subscribeWorkOrders and subscribeOfficerWorkOrders with limit()', () => {
    subscribeWorkOrders(() => {}, () => {})
    expect(mockState.lastQueryConstraints).toContainEqual({ type: 'limit', value: DEFAULT_WORK_ORDER_LIMIT })

    subscribeOfficerWorkOrders('officer-9', () => {}, () => {}, undefined, { pageLimit: 25 })
    expect(mockState.lastQueryConstraints).toContainEqual({ type: 'limit', value: 25 })
  })

  it('clamps extreme pageLimit values safely', () => {
    subscribeWorkOrders(() => {}, () => {}, undefined, { pageLimit: 9999 })
    expect(mockState.lastQueryConstraints).toContainEqual({ type: 'limit', value: 200 })
  })
})
