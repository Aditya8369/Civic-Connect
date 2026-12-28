import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  withOfflineSyncLock,
  isWebLocksSupported,
  OFFLINE_SYNC_LOCK_NAME,
} from './syncLock'

describe('syncLock (Web Locks cross-tab mutex)', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  describe('isWebLocksSupported', () => {
    it('returns true when navigator.locks.request is available', () => {
      vi.stubGlobal('navigator', {
        locks: { request: vi.fn() },
      })
      expect(isWebLocksSupported()).toBe(true)
    })

    it('returns false when navigator.locks is missing', () => {
      vi.stubGlobal('navigator', {})
      expect(isWebLocksSupported()).toBe(false)
    })

    it('returns false when navigator is undefined', () => {
      vi.stubGlobal('navigator', undefined)
      expect(isWebLocksSupported()).toBe(false)
    })
  })

  describe('withOfflineSyncLock', () => {
    it('acquires lock, executes callback, and returns result when lock is available', async () => {
      const mockRequest = vi.fn(async (name, options, callback) => {
        expect(name).toBe(OFFLINE_SYNC_LOCK_NAME)
        expect(options).toEqual({ ifAvailable: true })
        return await callback({ name })
      })

      vi.stubGlobal('navigator', {
        locks: { request: mockRequest },
      })

      const work = vi.fn(async () => 'completed')
      const result = await withOfflineSyncLock(work)

      expect(result).toBe('completed')
      expect(work).toHaveBeenCalledTimes(1)
      expect(mockRequest).toHaveBeenCalledTimes(1)
    })

    it('returns false and skips callback when lock is unavailable (held by another tab)', async () => {
      const mockRequest = vi.fn(async (name, options, callback) => {
        // Lock unavailable in Web Locks API delivers null
        return await callback(null)
      })

      vi.stubGlobal('navigator', {
        locks: { request: mockRequest },
      })

      const work = vi.fn(async () => 'should-not-run')
      const result = await withOfflineSyncLock(work)

      expect(result).toBe(false)
      expect(work).not.toHaveBeenCalled()
    })

    it('supports custom lock names', async () => {
      const mockRequest = vi.fn(async (name, options, callback) => {
        return await callback({ name })
      })

      vi.stubGlobal('navigator', {
        locks: { request: mockRequest },
      })

      const work = vi.fn(async () => 'ok')
      await withOfflineSyncLock(work, 'custom_lock_name')

      expect(mockRequest).toHaveBeenCalledWith(
        'custom_lock_name',
        { ifAvailable: true },
        expect.any(Function)
      )
    })

    it('propagates errors thrown inside the callback and releases lock', async () => {
      const mockRequest = vi.fn(async (name, options, callback) => {
        return await callback({ name })
      })

      vi.stubGlobal('navigator', {
        locks: { request: mockRequest },
      })

      const failingWork = vi.fn(async () => {
        throw new Error('Sync upload error')
      })

      await expect(withOfflineSyncLock(failingWork)).rejects.toThrow('Sync upload error')
      expect(failingWork).toHaveBeenCalledTimes(1)
    })

    it('falls back to executing callback directly when Web Locks is unsupported', async () => {
      vi.stubGlobal('navigator', {})

      const work = vi.fn(async () => 'fallback-result')
      const result = await withOfflineSyncLock(work)

      expect(result).toBe('fallback-result')
      expect(work).toHaveBeenCalledTimes(1)
    })

    it('prevents overlapping same-tab executions even when Web Locks is unsupported (#706)', async () => {
      vi.stubGlobal('navigator', {})
      let releaseFirst
      const firstPromise = withOfflineSyncLock(
        () => new Promise((resolve) => { releaseFirst = () => resolve('first') }),
        'same_tab_test'
      )
      const secondResult = await withOfflineSyncLock(() => 'second', 'same_tab_test')
      expect(secondResult).toBe(false)
      releaseFirst()
      expect(await firstPromise).toBe('first')
    })

    it('enforces localStorage lease contention and reclaims expired stale leases (#706)', async () => {
      vi.stubGlobal('navigator', {})
      const backing = new Map()
      const storage = {
        getItem: (k) => (backing.has(k) ? backing.get(k) : null),
        setItem: (k, v) => backing.set(k, v),
        removeItem: (k) => backing.delete(k),
      }
      let now = 1_000
      backing.set('civic_lock:lease_test', JSON.stringify({ ownerId: 'other-tab', expiresAt: 5_000 }))

      expect(await withOfflineSyncLock(() => 'blocked', 'lease_test', { storage, nowFn: () => now })).toBe(false)

      // Advance past expiry -> stale lease reclaimed
      now = 6_000
      expect(await withOfflineSyncLock(() => 'reclaimed', 'lease_test', { storage, nowFn: () => now })).toBe('reclaimed')
      expect(backing.has('civic_lock:lease_test')).toBe(false)
    })

    it('returns false immediately when AbortSignal is already aborted (#706)', async () => {
      const controller = new AbortController()
      controller.abort()
      const work = vi.fn()
      expect(await withOfflineSyncLock(work, 'abort_test', { signal: controller.signal })).toBe(false)
      expect(work).not.toHaveBeenCalled()
    })
  })
})
