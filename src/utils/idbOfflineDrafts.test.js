// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as idbKeyval from 'idb-keyval'
import {
  getOfflineDraftsWithIdb,
  getSavedComplaintDrafts,
  pruneStaleComplaintDrafts,
  removeOfflineDraftWithIdb,
  saveComplaintDraft,
} from './idbOfflineDrafts'

const storeMap = vi.hoisted(() => new Map())

vi.mock('idb-keyval', () => ({
  createStore: vi.fn(() => 'mock-store'),
  entries: vi.fn(async () => Array.from(storeMap.entries())),
  set: vi.fn(async (key, val) => {
    storeMap.set(key, val)
  }),
  del: vi.fn(async (key) => {
    storeMap.delete(key)
  }),
}))

async function clearAllDrafts() {
  storeMap.clear()
}

describe('idbOfflineDrafts quota recovery, pruning, and persistence integrity (Issue #768)', () => {
  beforeEach(async () => {
    vi.useRealTimers()
    await clearAllDrafts()
    vi.restoreAllMocks()
  })

  afterEach(async () => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    await clearAllDrafts()
  })

  describe('A. Draft lifecycle', () => {
    it('saves, retrieves, updates, and removes complaint drafts with user isolation', async () => {
      const saved1 = await saveComplaintDraft({
        userId: 'user-a',
        title: 'Pothole',
        category: 'Roads',
      })
      const saved2 = await saveComplaintDraft({
        userId: 'user-b',
        title: 'Water Leak',
        category: 'Water',
      })

      expect(saved1.localId).toBeTruthy()
      expect(await getSavedComplaintDrafts('user-a')).toHaveLength(1)
      expect(await getSavedComplaintDrafts('user-b')).toHaveLength(1)

      const updated = await saveComplaintDraft({
        userId: 'user-a',
        localId: saved1.localId,
        title: 'Pothole Updated',
      })
      expect(updated.title).toBe('Pothole Updated')
      expect(await getSavedComplaintDrafts('user-a')).toHaveLength(1)

      await removeOfflineDraftWithIdb(saved1.localId)
      expect(await getSavedComplaintDrafts('user-a')).toHaveLength(0)
      expect(await getSavedComplaintDrafts('user-b')).toHaveLength(1)
      await removeOfflineDraftWithIdb(saved2.localId)
    })

    it('requires a signed-in userId to save a draft', async () => {
      await expect(saveComplaintDraft({ title: 'No User' })).rejects.toThrow(
        /signed-in user is required/i
      )
    })
  })

  describe('B. Stale-draft pruning', () => {
    it('removes drafts older than maxAgeMs for the specified user only', async () => {
      vi.useFakeTimers()
      const baseTime = new Date('2026-01-10T12:00:00.000Z')
      vi.setSystemTime(baseTime)

      const oldDraft = await saveComplaintDraft({ userId: 'user-a', title: 'Old Draft' })
      const otherUserOld = await saveComplaintDraft({ userId: 'user-b', title: 'Other User Old' })

      vi.setSystemTime(new Date(baseTime.getTime() + 10_000))
      const freshDraft = await saveComplaintDraft({ userId: 'user-a', title: 'Fresh Draft' })

      const result = await pruneStaleComplaintDrafts('user-a', 5_000)
      expect(result).toEqual({ removedCount: 1 })

      const remainingA = await getSavedComplaintDrafts('user-a')
      expect(remainingA.map((d) => d.localId)).toEqual([freshDraft.localId])

      const remainingB = await getSavedComplaintDrafts('user-b')
      expect(remainingB.map((d) => d.localId)).toEqual([otherUserOld.localId])
      expect(remainingA.find((d) => d.localId === oldDraft.localId)).toBeUndefined()
    })

    it('validates userId and maxAgeMs', async () => {
      await expect(pruneStaleComplaintDrafts('', 1000)).rejects.toThrow(/valid userId/i)
      await expect(pruneStaleComplaintDrafts(null, 1000)).rejects.toThrow(/valid userId/i)
      await expect(pruneStaleComplaintDrafts('user-a', -1)).rejects.toThrow(/non-negative/i)
      await expect(pruneStaleComplaintDrafts('user-a', Number.NaN)).rejects.toThrow(/non-negative/i)
    })
  })

  describe('C. Error recovery and event dispatching', () => {
    it('surfaces QuotaExceededError with actionable message and does not dispatch change event', async () => {
      const dispatchSpy = vi.spyOn(window, 'dispatchEvent')
      const quotaErr = new DOMException('Quota exceeded', 'QuotaExceededError')
      vi.spyOn(idbKeyval, 'set').mockRejectedValueOnce(quotaErr)

      await expect(
        saveComplaintDraft({ userId: 'user-a', title: 'Large Draft' })
      ).rejects.toThrow(/quota exceeded/i)

      expect(dispatchSpy).not.toHaveBeenCalled()
    })

    it('surfaces read and delete failures without dispatching change events', async () => {
      const dispatchSpy = vi.spyOn(window, 'dispatchEvent')
      vi.spyOn(idbKeyval, 'entries').mockRejectedValueOnce(new Error('Transaction aborted'))

      await expect(getOfflineDraftsWithIdb('user-a')).rejects.toThrow(/IndexedDB read failed/i)

      vi.spyOn(idbKeyval, 'del').mockRejectedValueOnce(new Error('Delete failed'))
      await expect(removeOfflineDraftWithIdb('some-id')).rejects.toThrow(/IndexedDB delete failed/i)

      expect(dispatchSpy).not.toHaveBeenCalled()
    })

    it('dispatches civic-offline-queue-changed on successful save, delete, and non-zero prune', async () => {
      const events = []
      const listener = () => events.push('changed')
      window.addEventListener('civic-offline-queue-changed', listener)

      const saved = await saveComplaintDraft({ userId: 'user-a', title: 'Event Draft' })
      expect(events).toHaveLength(1)

      await getSavedComplaintDrafts('user-a')
      expect(events).toHaveLength(1)

      const pruneNone = await pruneStaleComplaintDrafts('user-a', 60_000)
      expect(pruneNone).toEqual({ removedCount: 0 })
      expect(events).toHaveLength(1)

      await removeOfflineDraftWithIdb(saved.localId)
      expect(events).toHaveLength(2)

      window.removeEventListener('civic-offline-queue-changed', listener)
    })
  })
})
