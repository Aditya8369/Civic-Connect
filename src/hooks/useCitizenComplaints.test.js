// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  onSnapshot: vi.fn(),
  unsub: vi.fn(),
  getReportQueryCache: vi.fn(),
  setReportQueryCache: vi.fn(),
}))

vi.mock('firebase/firestore', () => ({
  collection: vi.fn(() => 'issues-col'),
  query: vi.fn((c) => c),
  where: vi.fn(),
  onSnapshot: mocks.onSnapshot,
}))

vi.mock('@/firebase/services', () => ({ db: {} }))
vi.mock('@/utils/reportQueryCache', () => ({
  getReportQueryCache: mocks.getReportQueryCache,
  setReportQueryCache: mocks.setReportQueryCache,
}))

import { useCitizenComplaints } from './useCitizenComplaints'

describe('useCitizenComplaints cache reconciliation and timeout guardrails (Issue #900)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.getReportQueryCache.mockResolvedValue(null)
    mocks.setReportQueryCache.mockResolvedValue(undefined)
    mocks.onSnapshot.mockImplementation(() => mocks.unsub)
  })

  it('returns empty complaints and stops loading when user is null', () => {
    const { result } = renderHook(() => useCitizenComplaints(null))
    expect(result.current.complaints).toEqual([])
    expect(result.current.loading).toBe(false)
    expect(mocks.onSnapshot).not.toHaveBeenCalled()
  })

  it('reconciles cached reports with live Firestore snapshot and unsubscribes on unmount', async () => {
    mocks.getReportQueryCache.mockResolvedValue([{ id: 'cached-1', title: 'Cached' }])
    let onNextCb
    mocks.onSnapshot.mockImplementation((_q, _opts, onNext) => {
      onNextCb = onNext
      return mocks.unsub
    })

    const user = { uid: 'cit-1' }
    const options = { useCache: true }
    const { result, unmount } = renderHook(() => useCitizenComplaints(user, options))

    await waitFor(() => {
      expect(result.current.complaints).toEqual([{ id: 'cached-1', title: 'Cached' }])
    })

    act(() => {
      onNextCb({
        metadata: { fromCache: false },
        docs: [{ id: 'live-1', data: () => ({ title: 'Live', createdAt: 200 }) }],
      })
    })

    expect(result.current.complaints).toEqual([
      { id: 'live-1', title: 'Live', createdAt: 200 },
    ])
    expect(mocks.setReportQueryCache).toHaveBeenCalled()

    unmount()
    expect(mocks.unsub).toHaveBeenCalled()
  })
})
