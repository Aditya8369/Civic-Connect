import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  addDoc: vi.fn(),
  collection: vi.fn(() => 'shiftHandovers-col'),
  doc: vi.fn((_db, col, id) => `${col}/${id}`),
  runTransaction: vi.fn(),
  serverTimestamp: vi.fn(() => 'SERVER_TS'),
}))

vi.mock('firebase/firestore', () => ({
  collection: mocks.collection,
  doc: mocks.doc,
  addDoc: mocks.addDoc,
  onSnapshot: vi.fn(),
  query: vi.fn(),
  orderBy: vi.fn(),
  runTransaction: mocks.runTransaction,
  serverTimestamp: mocks.serverTimestamp,
}))

vi.mock('./services', () => ({ db: {} }))

import { createShiftHandover, respondToShiftHandover } from './shiftHandovers'
import { HANDOVER_STATUSES } from '@/utils/shiftHandover'

describe('shiftHandovers creation validation and transition enforcement (Issue #913)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.addDoc.mockResolvedValue({ id: 'ho-1' })
  })

  it('creates a handover for valid input and rejects invalid input', async () => {
    await expect(createShiftHandover({ outgoingOfficerId: '' })).rejects.toThrow()
    expect(mocks.addDoc).not.toHaveBeenCalled()

    const res = await createShiftHandover({
      outgoingOfficerId: 'off-1',
      receivingOfficerId: 'off-2',
      workOrderIds: ['wo-1'],
      progressSummary: 'All clear',
    })
    expect(res.id).toBe('ho-1')
    expect(mocks.addDoc).toHaveBeenCalledTimes(1)
  })

  it('enforces valid status transitions and rejects conflicts', async () => {
    await expect(respondToShiftHandover('', HANDOVER_STATUSES.ACCEPTED)).rejects.toThrow(
      /Handover ID is required/i
    )

    const txUpdate = vi.fn()
    mocks.runTransaction.mockImplementation(async (_db, fn) =>
      fn({
        get: async () => ({
          exists: () => true,
          data: () => ({
            status: HANDOVER_STATUSES.ACCEPTED,
            receivingOfficerId: 'off-2',
            workOrderIds: ['wo-1'],
          }),
        }),
        update: txUpdate,
      })
    )

    await expect(
      respondToShiftHandover('ho-1', HANDOVER_STATUSES.REJECTED)
    ).rejects.toMatchObject({ code: 'HANDOVER_CONFLICT' })
    expect(txUpdate).not.toHaveBeenCalled()
  })
})
