import { describe, expect, it } from 'vitest'
import {
  clearLoginProtectionState,
  getLoginBackoffDelay,
  getLoginThrottleStorageKey,
  getRemainingLoginLockMs,
  isLoginTemporarilyLocked,
  loadLoginProtectionState,
  recordLoginFailure,
  recordLoginFailureAt,
  resetLoginProtection,
  saveLoginProtectionState,
  shouldShowLoginLockoutBanner,
} from './loginProtection'

describe('login protection', () => {
  it('applies progressive delays after the third failed attempt and caps at 16 seconds', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8].map(getLoginBackoffDelay)).toEqual([
      0, 0, 1_000, 2_000, 4_000, 8_000, 16_000, 16_000,
    ])
  })

  it('shows the lockout banner after five failed attempts', () => {
    expect(shouldShowLoginLockoutBanner(4)).toBe(false)
    expect(shouldShowLoginLockoutBanner(5)).toBe(true)
    expect(shouldShowLoginLockoutBanner(6)).toBe(true)
  })

  it('increments failures and returns the delay for the next retry', () => {
    const state = { failedAttempts: 2 }
    expect(recordLoginFailure(state)).toEqual({
      failedAttempts: 3,
      retryDelayMs: 1_000,
      showLockoutBanner: false,
    })
  })

  it('resets all protection state after a successful login', () => {
    expect(resetLoginProtection()).toEqual({
      failedAttempts: 0,
      retryDelayMs: 0,
      showLockoutBanner: false,
    })
    expect(recordLoginFailure(resetLoginProtection())).toMatchObject({
      failedAttempts: 1,
      retryDelayMs: 0,
      showLockoutBanner: false,
    })
  })

  it('persists reload-safe lockedUntil timestamps under non-PII hashed keys (#707)', () => {
    const backing = new Map()
    const storage = {
      getItem: (k) => (backing.has(k) ? backing.get(k) : null),
      setItem: (k, v) => backing.set(k, v),
      removeItem: (k) => backing.delete(k),
    }

    const email = 'citizen.secret@example.test'
    const key = getLoginThrottleStorageKey(email)
    expect(key).not.toContain('citizen.secret')
    expect(key).toBe(getLoginThrottleStorageKey('  CITIZEN.SECRET@EXAMPLE.TEST  '))

    const t0 = 10_000
    const next = recordLoginFailureAt({ failedAttempts: 3 }, t0)
    expect(next.lockedUntil).toBe(t0 + 2_000)
    saveLoginProtectionState(email, next, storage)

    const reloaded = loadLoginProtectionState(email, storage, t0 + 500)
    expect(reloaded.failedAttempts).toBe(4)
    expect(getRemainingLoginLockMs(reloaded, t0 + 500)).toBe(1_500)
    expect(isLoginTemporarilyLocked(reloaded, t0 + 500)).toBe(true)

    // Clock-skew clamping & expiry
    expect(getRemainingLoginLockMs({ lockedUntil: t0 + 999_999 }, t0)).toBe(16_000)
    expect(isLoginTemporarilyLocked(reloaded, t0 + 3_000)).toBe(false)

    // Account isolation & clear
    expect(loadLoginProtectionState('other@example.test', storage, t0).failedAttempts).toBe(0)
    clearLoginProtectionState(email, storage)
    expect(backing.size).toBe(0)
  })

  it('recovers safely from corrupted storage entries (#707)', () => {
    const storage = { getItem: () => '{bad-json', setItem: () => {}, removeItem: () => {} }
    expect(loadLoginProtectionState('a@b.com', storage)).toEqual({
      failedAttempts: 0,
      retryDelayMs: 0,
      showLockoutBanner: false,
      lockedUntil: 0,
    })
  })
})
