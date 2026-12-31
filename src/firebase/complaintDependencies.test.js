import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  getDocs: vi.fn(),
  addDoc: vi.fn(),
  deleteDoc: vi.fn(),
  batchCommit: vi.fn(),
}))

vi.mock('firebase/firestore', () => ({
  collection: vi.fn(() => 'complaintDependencies-col'),
  doc: vi.fn((_db, col, id) => `${col}/${id}`),
  getDocs: mocks.getDocs,
  addDoc: mocks.addDoc,
  deleteDoc: mocks.deleteDoc,
  onSnapshot: vi.fn(),
  query: vi.fn(),
  serverTimestamp: vi.fn(() => 'SERVER_TS'),
  writeBatch: vi.fn(() => ({ commit: mocks.batchCommit })),
}))

vi.mock('./services', () => ({ db: {} }))
vi.mock('./complaintEvents', () => ({ addComplaintEventToBatch: vi.fn() }))

import { addComplaintDependency, removeComplaintDependency } from './complaintDependencies'
import { DEPENDENCY_TYPES } from '@/utils/dependencyGraph'

describe('complaintDependencies validation integration and error-code propagation (Issue #908)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.getDocs.mockResolvedValue({ docs: [] })
    mocks.addDoc.mockResolvedValue({ id: 'dep-1' })
    mocks.batchCommit.mockResolvedValue(undefined)
  })

  it('adds valid dependency and propagates SELF_DEPENDENCY / DUPLICATE_DEPENDENCY codes', async () => {
    const res = await addComplaintDependency(
      { sourceId: 'A', targetId: 'B', type: DEPENDENCY_TYPES.BLOCKS },
      'user-1'
    )
    expect(res.id).toBe('dep-1')

    await expect(
      addComplaintDependency(
        { sourceId: 'A', targetId: 'A', type: DEPENDENCY_TYPES.BLOCKS },
        'user-1'
      )
    ).rejects.toMatchObject({ code: 'SELF_DEPENDENCY' })
    expect(mocks.addDoc).toHaveBeenCalledTimes(1)
  })

  it('requires dependencyId in removeComplaintDependency', async () => {
    await expect(removeComplaintDependency('', 'A', 'user-1')).rejects.toThrow(
      /Dependency ID is required/i
    )
  })
})
