// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { renderHook } from '@testing-library/react'
import { OfflineSyncContext, useSyncStatus } from './useSyncStatus'

describe('useSyncStatus provider boundary enforcement (Issue #905)', () => {
  it('throws when called outside OfflineSyncContext.Provider', () => {
    expect(() => renderHook(() => useSyncStatus())).toThrow(
      'useSyncStatus requires OfflineSyncProvider'
    )
  })

  it('returns the context value when called inside OfflineSyncContext.Provider', () => {
    const value = { isOnline: true, pendingCount: 2 }
    const wrapper = ({ children }) => (
      <OfflineSyncContext.Provider value={value}>{children}</OfflineSyncContext.Provider>
    )

    const { result } = renderHook(() => useSyncStatus(), { wrapper })
    expect(result.current).toBe(value)
  })
})
