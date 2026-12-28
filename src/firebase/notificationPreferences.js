
import {
  doc,
  getDoc,
  setDoc,
  serverTimestamp,
} from 'firebase/firestore'
import { db } from './services'

export const DEFAULT_NOTIFICATION_PREFERENCES = {
  sound: true,
  push: false,
  emailDigest: true,
}

function getStorageKey(uid) {
  return `civic-connect-notification-preferences-${uid}`
}

function getSyncMetaKey(uid) {
  return `civic-connect-notification-preferences-meta-${uid}`
}

function readSyncMeta(uid) {
  try {
    const raw = localStorage.getItem(getSyncMetaKey(uid))
    return raw ? JSON.parse(raw) : { pendingSync: false, updatedAtMs: 0 }
  } catch {
    return { pendingSync: false, updatedAtMs: 0 }
  }
}

function saveSyncMeta(uid, meta) {
  try {
    localStorage.setItem(getSyncMetaKey(uid), JSON.stringify(meta))
  } catch {
    // Ignore storage quota errors
  }
}

function normalizePreferences(preferences = {}) {
  return {
    sound:
      typeof preferences.sound === 'boolean'
        ? preferences.sound
        : DEFAULT_NOTIFICATION_PREFERENCES.sound,
    push:
      typeof preferences.push === 'boolean'
        ? preferences.push
        : DEFAULT_NOTIFICATION_PREFERENCES.push,
    emailDigest:
      typeof preferences.emailDigest === 'boolean'
        ? preferences.emailDigest
        : DEFAULT_NOTIFICATION_PREFERENCES.emailDigest,
  }
}

function readLocalPreferences(uid) {
  try {
    const saved = localStorage.getItem(getStorageKey(uid))
    return saved ? normalizePreferences(JSON.parse(saved)) : null
  } catch (error) {
    console.warn('Could not read local notification preferences:', error)
    return null
  }
}

function saveLocalPreferences(uid, preferences) {
  try {
    localStorage.setItem(
      getStorageKey(uid),
      JSON.stringify(preferences)
    )
  } catch (error) {
    console.warn('Could not save notification preferences locally:', error)
  }
}

export async function loadNotificationPreferences(uid) {
  if (!uid) {
    return { ...DEFAULT_NOTIFICATION_PREFERENCES }
  }

  // Preserve dirty local edits so offline toggles are never silently clobbered by stale server data.
  const localMeta = readSyncMeta(uid)
  const localPrefs = readLocalPreferences(uid)
  if (localMeta.pendingSync && localPrefs) {
    return localPrefs
  }

  try {
    const snapshot = await getDoc(doc(db, 'users', uid))

    if (snapshot.exists()) {
      const data = snapshot.data()
      const saved = data.notificationPreferences

      if (saved) {
        const preferences = normalizePreferences(saved)
        saveLocalPreferences(uid, preferences)
        saveSyncMeta(uid, { pendingSync: false, updatedAtMs: Date.now() })
        return preferences
      }

      if (data.pushNotificationsEnabled === true) {
        const preferences = normalizePreferences({ push: true })
        saveLocalPreferences(uid, preferences)
        saveSyncMeta(uid, { pendingSync: false, updatedAtMs: Date.now() })
        return preferences
      }
    }
  } catch (error) {
    console.warn(
      'Could not load notification preferences from Firestore:',
      error
    )
  }

  return (
    localPrefs || {
      ...DEFAULT_NOTIFICATION_PREFERENCES,
    }
  )
}

export async function saveNotificationPreferences(uid, updates, { currentPreferences = null } = {}) {
  if (!uid) {
    throw new Error('A signed-in user is required')
  }

  // Reuse explicit or locally cached state to avoid a redundant Firestore getDoc on every toggle.
  const current = currentPreferences
    ? normalizePreferences(currentPreferences)
    : readLocalPreferences(uid) || (await loadNotificationPreferences(uid))

  const preferences = normalizePreferences({
    ...current,
    ...updates,
  })

  // Save locally first and mark pendingSync until Firestore confirms write.
  saveLocalPreferences(uid, preferences)
  saveSyncMeta(uid, { pendingSync: true, updatedAtMs: Date.now() })

  try {
    await setDoc(
      doc(db, 'users', uid),
      {
        notificationPreferences: preferences,
        ...(typeof updates.push === 'boolean'
          ? { pushNotificationsEnabled: updates.push }
          : {}),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    )
    saveSyncMeta(uid, { pendingSync: false, updatedAtMs: Date.now() })
  } catch (error) {
    console.warn(
      'Could not save notification preferences to Firestore:',
      error
    )
    // Local preferences remain available with pendingSync=true for reconciliation.
  }

  return preferences
}

/**
 * Reconciles dirty offline notification preferences back to Firestore when connectivity returns.
 */
export async function flushPendingNotificationPreferences(uid) {
  if (!uid) return { flushed: false, reason: 'no_uid' }
  const meta = readSyncMeta(uid)
  const localPrefs = readLocalPreferences(uid)
  if (!meta.pendingSync || !localPrefs) {
    return { flushed: false, reason: 'clean' }
  }

  try {
    await setDoc(
      doc(db, 'users', uid),
      {
        notificationPreferences: localPrefs,
        pushNotificationsEnabled: Boolean(localPrefs.push),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    )
    saveSyncMeta(uid, { pendingSync: false, updatedAtMs: Date.now() })
    return { flushed: true, preferences: localPrefs }
  } catch (error) {
    return { flushed: false, reason: 'write_failed', error: error?.message || 'unknown' }
  }
}

/**
 * Subscribes to cross-tab localStorage updates for a user's notification preferences.
 */
export function subscribeNotificationPreferences(uid, onChange) {
  if (!uid || typeof onChange !== 'function' || typeof window === 'undefined' || !window.addEventListener) {
    return () => {}
  }
  const key = getStorageKey(uid)
  const handler = (event) => {
    if (event.key !== key || !event.newValue) return
    try {
      onChange(normalizePreferences(JSON.parse(event.newValue)))
    } catch {
      // Ignore malformed cross-tab values
    }
  }
  window.addEventListener('storage', handler)
  return () => window.removeEventListener('storage', handler)
}
