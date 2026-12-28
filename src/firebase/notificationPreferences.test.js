
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { doc, getDoc, setDoc, serverTimestamp } from 'firebase/firestore'
import { db } from './services'
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  flushPendingNotificationPreferences,
  loadNotificationPreferences,
  saveNotificationPreferences,
  subscribeNotificationPreferences,
} from './notificationPreferences'

vi.mock('firebase/firestore', () => ({
  doc: vi.fn(),
  getDoc: vi.fn(),
  setDoc: vi.fn(),
  serverTimestamp: vi.fn(() => 'SERVER_TIMESTAMP'),
}))

vi.mock('./services', () => ({
  db: {},
}))

function createStorageMock() {
  const store = new Map()
  return {
    get length() {
      return store.size
    },
    clear: () => store.clear(),
    getItem: (key) => (store.has(String(key)) ? store.get(String(key)) : null),
    key: (index) => Array.from(store.keys())[index] ?? null,
    removeItem: (key) => store.delete(String(key)),
    setItem: (key, value) => {
      store.set(String(key), String(value))
    },
  }
}

describe('notification preferences', () => {
  const uid = 'test-user-123'
  const storageKey = `civic-connect-notification-preferences-${uid}`

  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('localStorage', createStorageMock())
    localStorage.clear()

    doc.mockReturnValue('user-document')
    serverTimestamp.mockReturnValue('SERVER_TIMESTAMP')
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('returns default preferences when no user is signed in', async () => {
    const result = await loadNotificationPreferences(null)

    expect(result).toEqual(DEFAULT_NOTIFICATION_PREFERENCES)
    expect(getDoc).not.toHaveBeenCalled()
  })

  it('loads saved preferences from Firestore', async () => {
    const savedPreferences = {
      sound: false,
      push: true,
      emailDigest: false,
    }

    getDoc.mockResolvedValue({
      exists: () => true,
      data: () => ({
        notificationPreferences: savedPreferences,
      }),
    })

    const result = await loadNotificationPreferences(uid)

    expect(doc).toHaveBeenCalledWith(db, 'users', uid)
    expect(result).toEqual(savedPreferences)
    expect(JSON.parse(localStorage.getItem(storageKey))).toEqual(savedPreferences)
  })

  it('uses defaults when Firestore has no saved preferences', async () => {
    getDoc.mockResolvedValue({
      exists: () => true,
      data: () => ({}),
    })

    const result = await loadNotificationPreferences(uid)

    expect(result).toEqual(DEFAULT_NOTIFICATION_PREFERENCES)
  })

  it('enables push when legacy pushNotificationsEnabled is true and notificationPreferences is absent', async () => {
    getDoc.mockResolvedValue({
      exists: () => true,
      data: () => ({
        pushNotificationsEnabled: true,
      }),
    })

    const result = await loadNotificationPreferences(uid)

    expect(result).toEqual({
      ...DEFAULT_NOTIFICATION_PREFERENCES,
      push: true,
    })
    expect(JSON.parse(localStorage.getItem(storageKey))).toEqual({
      ...DEFAULT_NOTIFICATION_PREFERENCES,
      push: true,
    })
  })

  it('uses localStorage when Firestore cannot be reached', async () => {
    const localPreferences = {
      sound: false,
      push: true,
      emailDigest: false,
    }

    localStorage.setItem(storageKey, JSON.stringify(localPreferences))
    getDoc.mockRejectedValue(new Error('Network unavailable'))

    const result = await loadNotificationPreferences(uid)

    expect(result).toEqual(localPreferences)
  })

  it('fills in missing preference values with defaults', async () => {
    getDoc.mockResolvedValue({
      exists: () => true,
      data: () => ({
        notificationPreferences: { sound: false },
      }),
    })

    const result = await loadNotificationPreferences(uid)

    expect(result).toEqual({
      sound: false,
      push: false,
      emailDigest: true,
    })
  })

  it('saves updated preferences to Firestore and localStorage', async () => {
    getDoc.mockResolvedValue({
      exists: () => true,
      data: () => ({
        notificationPreferences: DEFAULT_NOTIFICATION_PREFERENCES,
      }),
    })
    setDoc.mockResolvedValue(undefined)

    const result = await saveNotificationPreferences(uid, {
      sound: false,
    })

    const expected = {
      sound: false,
      push: false,
      emailDigest: true,
    }

    expect(result).toEqual(expected)
    expect(setDoc).toHaveBeenCalledWith(
      'user-document',
      {
        notificationPreferences: expected,
        updatedAt: 'SERVER_TIMESTAMP',
      },
      { merge: true }
    )
    expect(JSON.parse(localStorage.getItem(storageKey))).toEqual(expected)
  })

  it('keeps local preferences when the Firestore save fails', async () => {
    getDoc.mockResolvedValue({
      exists: () => false,
      data: () => ({}),
    })
    setDoc.mockRejectedValue(new Error('Network unavailable'))

    const result = await saveNotificationPreferences(uid, {
      sound: false,
    })

    expect(result.sound).toBe(false)
    expect(JSON.parse(localStorage.getItem(storageKey))).toEqual(result)
  })

  it('rejects saving when no user is signed in', async () => {
    await expect(
      saveNotificationPreferences(null, { sound: false })
    ).rejects.toThrow('A signed-in user is required')
  })

  it('marks pendingSync on offline save, prevents stale server overwrite, and flushes later (#712)', async () => {
    localStorage.setItem(storageKey, JSON.stringify({ sound: true, push: false, emailDigest: true }))
    setDoc.mockRejectedValueOnce(new Error('offline'))

    // Reuses localStorage -> zero redundant getDoc() call
    const saved = await saveNotificationPreferences(uid, { sound: false })
    expect(getDoc).not.toHaveBeenCalled()
    expect(saved.sound).toBe(false)

    // Subsequent load preserves dirty local value instead of overwriting with stale server value
    getDoc.mockResolvedValue({
      exists: () => true,
      data: () => ({ notificationPreferences: { sound: true, push: false, emailDigest: true } }),
    })
    const loaded = await loadNotificationPreferences(uid)
    expect(loaded.sound).toBe(false)
    expect(getDoc).not.toHaveBeenCalled()

    // Flush clears pendingSync on success
    setDoc.mockResolvedValueOnce(undefined)
    const flushed = await flushPendingNotificationPreferences(uid)
    expect(flushed).toMatchObject({ flushed: true, preferences: { sound: false, push: false, emailDigest: true } })

    const secondFlush = await flushPendingNotificationPreferences(uid)
    expect(secondFlush).toEqual({ flushed: false, reason: 'clean' })
  })

  it('propagates cross-tab storage updates via subscribeNotificationPreferences (#712)', () => {
    const listeners = new Map()
    vi.stubGlobal('window', {
      addEventListener: (ev, fn) => listeners.set(ev, fn),
      removeEventListener: (ev) => listeners.delete(ev),
    })

    const onChange = vi.fn()
    const unsubscribe = subscribeNotificationPreferences(uid, onChange)
    listeners.get('storage')({ key: storageKey, newValue: JSON.stringify({ sound: false, push: true, emailDigest: false }) })
    expect(onChange).toHaveBeenCalledWith({ sound: false, push: true, emailDigest: false })

    unsubscribe()
    expect(listeners.size).toBe(0)
  })
})
