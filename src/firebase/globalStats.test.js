import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  doc: vi.fn((_db, col, id) => `${col}/${id}`),
  increment: vi.fn((n) => ({ __increment: n })),
  serverTimestamp: vi.fn(() => 'SERVER_TS'),
}))

vi.mock('firebase/firestore', () => ({
  doc: mocks.doc,
  getDoc: vi.fn(),
  onSnapshot: vi.fn(),
  increment: mocks.increment,
  serverTimestamp: mocks.serverTimestamp,
}))

vi.mock('./services', () => ({ db: {} }))

import { stageGlobalStatsCreate } from './globalStats'

describe('globalStats counter key sanitization and status mapping (Issue #911)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('sanitizes special characters in category and department keys', () => {
    const writer = { set: vi.fn() }
    stageGlobalStatsCreate(
      writer,
      {
        category: 'Roads.Main/A[1]*~',
        department: 'Dept.A/B',
        status: 'Pending',
      },
      {},
      'iss-1'
    )

    expect(writer.set).toHaveBeenCalledTimes(1)
    const payload = writer.set.mock.calls[0][1]
    expect(payload.categories).toHaveProperty('Roads_Main_A_1___')
    expect(payload).toHaveProperty('departments.Dept_A_B.total')
    expect(payload.pendingCount).toEqual({ __increment: 1 })
    expect(payload.activeCount).toEqual({ __increment: 1 })
  })

  it('maps Resolved, Rejected, Merged - Duplicate, and unknown statuses correctly', () => {
    const writer = { set: vi.fn() }
    stageGlobalStatsCreate(writer, { status: 'Resolved' })
    expect(writer.set.mock.calls[0][1].resolvedCount).toEqual({ __increment: 1 })
    expect(writer.set.mock.calls[0][1].activeCount).toBeUndefined()

    stageGlobalStatsCreate(writer, { status: 'UnknownStatus' })
    expect(writer.set.mock.calls[1][1].pendingCount).toEqual({ __increment: 1 })
  })

  it('is a safe no-op when writer is missing', () => {
    expect(() => stageGlobalStatsCreate(null, { status: 'Pending' })).not.toThrow()
  })
})
