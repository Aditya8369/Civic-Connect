// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useMediaQuery } from './useMediaQuery'

describe('useMediaQuery SSR safety and listener cleanup (Issue #903)', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('returns false safely when window.matchMedia is unavailable', () => {
    const originalMatchMedia = window.matchMedia
    Object.defineProperty(window, 'matchMedia', { configurable: true, value: undefined })

    const { result } = renderHook(() => useMediaQuery('(min-width: 768px)'))
    expect(result.current).toBe(false)

    Object.defineProperty(window, 'matchMedia', { configurable: true, value: originalMatchMedia })
  })

  it('subscribes to change events, updates state, and removes listener on unmount', () => {
    let listener
    const addEventListener = vi.fn((_ev, fn) => {
      listener = fn
    })
    const removeEventListener = vi.fn()

    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: vi.fn(() => ({
        matches: true,
        addEventListener,
        removeEventListener,
      })),
    })

    const { result, unmount } = renderHook(() => useMediaQuery('(min-width: 768px)'))
    expect(result.current).toBe(true)
    expect(addEventListener).toHaveBeenCalledWith('change', expect.any(Function))

    act(() => {
      listener({ matches: false })
    })
    expect(result.current).toBe(false)

    unmount()
    expect(removeEventListener).toHaveBeenCalledWith('change', listener)
  })
})
