// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  onSnapshot: vi.fn(),
  unsub: vi.fn(),
  useAuth: vi.fn(() => ({ user: { uid: 'cit-1', role: 'citizen' } })),
}))

vi.mock('firebase/firestore', () => ({
  collection: vi.fn(() => 'issues-col'),
  query: vi.fn((c) => c),
  where: vi.fn(),
  onSnapshot: mocks.onSnapshot,
}))

vi.mock('@/firebase/services', () => ({ db: {} }))
vi.mock('@/hooks/useAuth', () => ({ useAuth: mocks.useAuth }))

import { useSpotlightReports } from './useSpotlightReports'

describe('useSpotlightReports subscription lifecycle and retry recovery (Issue #904)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.useAuth.mockReturnValue({ user: { uid: 'cit-1', role: 'citizen' } })
  })

  it('subscribes when enabled, handles errors, recovers on retry, and unsubscribes on unmount', () => {
    let onErrorCb
    let onNextCb
    mocks.onSnapshot.mockImplementation((_q, _opts, onNext, onError) => {
      onNextCb = onNext
      onErrorCb = onError
      return mocks.unsub
    })

    const { result, unmount } = renderHook(() => useSpotlightReports({ enabled: true }))
    expect(result.current.loading).toBe(true)

    act(() => {
      onErrorCb(new Error('Permission denied'))
    })
    expect(result.current.error).toBe(true)
    expect(result.current.loading).toBe(false)

    act(() => {
      result.current.retry()
    })
    expect(mocks.onSnapshot).toHaveBeenCalledTimes(2)

    act(() => {
      onNextCb({
        metadata: { fromCache: false },
        docs: [{ id: '1', data: () => ({ title: 'Pothole', createdAt: 100 }) }],
      })
    })
    expect(result.current.error).toBe(false)
    expect(result.current.reports).toHaveLength(1)

    unmount()
    expect(mocks.unsub).toHaveBeenCalled()
  })

  it('returns overrideReports directly without subscribing', () => {
    const override = [{ id: 'o-1', title: 'Override' }]
    const { result } = renderHook(() =>
      useSpotlightReports({ enabled: true, overrideReports: override })
    )
    expect(result.current.reports).toEqual(override)
    expect(mocks.onSnapshot).not.toHaveBeenCalled()
  })
})
