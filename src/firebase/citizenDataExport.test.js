import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  auth: { currentUser: { uid: 'cit-1' } },
  getDocs: vi.fn(),
  addDoc: vi.fn(),
}))

vi.mock('firebase/firestore', () => ({
  collection: vi.fn((_db, ...segs) => segs.join('/')),
  query: vi.fn((c) => c),
  where: vi.fn(),
  getDocs: mocks.getDocs,
  addDoc: mocks.addDoc,
  serverTimestamp: vi.fn(() => 'SERVER_TS'),
}))

vi.mock('./services', () => ({ auth: mocks.auth, db: {} }))

import { getCitizenComplaintExport, recordCitizenDataExport } from './citizenDataExport'

describe('citizenDataExport session integrity and timestamp normalization (Issue #906)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.auth.currentUser = { uid: 'cit-1' }
  })

  it('rejects missing or mismatched sessions', async () => {
    await expect(getCitizenComplaintExport('cit-2')).rejects.toThrow(/signed in/i)
    mocks.auth.currentUser = null
    await expect(getCitizenComplaintExport('cit-1')).rejects.toThrow(/signed in/i)
  })

  it('normalizes Firestore, Date, string, and null timestamps on export', async () => {
    mocks.getDocs.mockResolvedValue({
      docs: [
        {
          id: 'doc-1',
          data: () => ({
            complaintId: 'CMP-1',
            title: 'Pothole',
            createdAt: { toDate: () => new Date('2026-01-01T00:00:00.000Z') },
            updatedAt: new Date('2026-01-02T00:00:00.000Z'),
            resolvedAt: null,
          }),
        },
      ],
    })

    const rows = await getCitizenComplaintExport('cit-1')
    expect(rows).toEqual([
      {
        id: 'doc-1',
        complaintId: 'CMP-1',
        title: 'Pothole',
        description: '',
        category: '',
        status: '',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-02T00:00:00.000Z',
        resolvedAt: null,
      },
    ])
  })

  it('validates recordCount in recordCitizenDataExport', async () => {
    await expect(recordCitizenDataExport('cit-1', -1)).rejects.toThrow(/Invalid export/i)
    await expect(recordCitizenDataExport('cit-1', 5)).resolves.toBeUndefined()
    expect(mocks.addDoc).toHaveBeenCalledTimes(1)
  })
})
