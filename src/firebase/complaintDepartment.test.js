import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  auth: { currentUser: { uid: 'admin-1' } },
  runTransaction: vi.fn(),
  txUpdate: vi.fn(),
}))

vi.mock('firebase/firestore', () => ({
  doc: vi.fn((_db, col, id) => `${col}/${id}`),
  runTransaction: mocks.runTransaction,
  serverTimestamp: vi.fn(() => 'SERVER_TS'),
}))

vi.mock('./services', () => ({ auth: mocks.auth, db: {} }))
vi.mock('./complaintEvents', () => ({
  stageChainedComplaintEvent: vi.fn(async () => ({
    auditEventCount: 2,
    auditChainHeadHash: 'hash-2',
  })),
}))
vi.mock('./notifications', () => ({ addNotificationToBatch: vi.fn() }))

import { assignComplaintDepartment } from './complaintDepartment'

describe('complaintDepartment assignment transaction guardrails (Issue #907)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.auth.currentUser = { uid: 'admin-1' }
  })

  it('assigns department and returns true, and returns false idempotently when already assigned', async () => {
    mocks.runTransaction.mockImplementationOnce(async (_db, fn) =>
      fn({
        get: async () => ({
          data: () => ({ status: 'Pending', department: 'Water', reportedBy: 'cit-1' }),
        }),
        update: mocks.txUpdate,
      })
    )

    expect(await assignComplaintDepartment('cmp-1', 'Roads', 'admin-1')).toBe(true)
    expect(mocks.txUpdate).toHaveBeenCalledWith(
      'issues/cmp-1',
      expect.objectContaining({ department: 'Roads' })
    )

    mocks.txUpdate.mockClear()
    mocks.runTransaction.mockImplementationOnce(async (_db, fn) =>
      fn({
        get: async () => ({ data: () => ({ status: 'Pending', department: 'Roads' }) }),
        update: mocks.txUpdate,
      })
    )

    expect(await assignComplaintDepartment('cmp-1', 'Roads', 'admin-1')).toBe(false)
    expect(mocks.txUpdate).not.toHaveBeenCalled()
  })
})
