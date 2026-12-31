import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  addDoc: vi.fn(),
  collection: vi.fn(() => 'maintenanceSchedules-col'),
  serverTimestamp: vi.fn(() => 'SERVER_TS'),
}))

vi.mock('firebase/firestore', () => ({
  collection: mocks.collection,
  doc: vi.fn(),
  addDoc: mocks.addDoc,
  updateDoc: vi.fn(),
  onSnapshot: vi.fn(),
  query: vi.fn(),
  orderBy: vi.fn(),
  runTransaction: vi.fn(),
  serverTimestamp: mocks.serverTimestamp,
}))

vi.mock('./services', () => ({ db: {} }))

import { createMaintenanceSchedule } from './preventiveMaintenance'

describe('preventiveMaintenance schedule creation and interval clamping (Issue #912)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.addDoc.mockResolvedValue({ id: 'sched-1' })
  })

  it('rejects missing assetId without calling addDoc', async () => {
    await expect(createMaintenanceSchedule({}, 'user-1')).rejects.toThrow(/Asset is required/i)
    expect(mocks.addDoc).not.toHaveBeenCalled()
  })

  it('clamps intervalDays to [1, 3650] and defaults invalid/non-positive intervals to 90', async () => {
    const tooHigh = await createMaintenanceSchedule(
      { assetId: 'ast-1', intervalDays: 99999, nextDueDate: '2026-06-01' },
      'user-1'
    )
    expect(tooHigh.intervalDays).toBe(3650)

    const nonPositive = await createMaintenanceSchedule(
      { assetId: 'ast-1', intervalDays: -5, nextDueDate: '2026-06-01' },
      'user-1'
    )
    expect(nonPositive.intervalDays).toBe(90)
  })
})
