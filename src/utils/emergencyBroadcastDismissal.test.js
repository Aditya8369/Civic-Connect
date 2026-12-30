// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  EMERGENCY_BANNER_DISMISS_KEY,
  getBroadcastDismissKey,
  persistDismissedBroadcastKey,
  readDismissedBroadcastKey,
} from './emergencyBroadcastDismissal'

describe('emergencyBroadcastDismissal persistence and quota guardrails (Issue #874)', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.restoreAllMocks()
  })

  afterEach(() => {
    localStorage.clear()
    vi.restoreAllMocks()
  })

  it('derives dismiss key from id or title:message and handles empty/invalid broadcasts', () => {
    expect(getBroadcastDismissKey({ id: '  alert-1  ' })).toBe('alert-1')
    expect(getBroadcastDismissKey({ title: 'Flood', message: 'Evacuate' })).toBe('Flood:Evacuate')
    expect(getBroadcastDismissKey({})).toBe('')
    expect(getBroadcastDismissKey(null)).toBe('')
  })

  it('persists and reads dismissal key reliably', () => {
    expect(persistDismissedBroadcastKey('alert-1')).toBe(true)
    expect(readDismissedBroadcastKey()).toBe('alert-1')
    expect(localStorage.getItem(EMERGENCY_BANNER_DISMISS_KEY)).toBe('alert-1')
  })

  it('handles storage quota errors and unavailable storage gracefully', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError')
    })
    expect(persistDismissedBroadcastKey('alert-2')).toBe(false)

    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('Storage disabled')
    })
    expect(readDismissedBroadcastKey()).toBe('')
  })

  it('ignores empty or whitespace-only keys', () => {
    expect(persistDismissedBroadcastKey('')).toBe(false)
    expect(persistDismissedBroadcastKey('   ')).toBe(false)
    expect(persistDismissedBroadcastKey(null)).toBe(false)
  })
})
