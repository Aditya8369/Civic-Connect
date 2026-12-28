export const OFFLINE_SYNC_LOCK_NAME = 'civic_connect_offline_sync_lock'
export const DEFAULT_SYNC_LEASE_MS = 30_000

const activeSameTabLocks = new Set()

function getDefaultStorage() {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null
  } catch {
    return null
  }
}

function generateOwnerId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `owner-${Date.now()}-${Math.floor(Math.random() * 1e9)}`
}

function tryAcquireStorageLease(storage, lockName, ownerId, leaseMs, nowMs) {
  if (!storage) return true
  const storageKey = `civic_lock:${lockName}`
  try {
    const raw = storage.getItem(storageKey)
    if (raw) {
      const existing = JSON.parse(raw)
      if (existing && Number(existing.expiresAt) > nowMs && existing.ownerId !== ownerId) {
        return false
      }
    }
    const lease = { ownerId, acquiredAt: nowMs, expiresAt: nowMs + leaseMs }
    storage.setItem(storageKey, JSON.stringify(lease))
    const verify = JSON.parse(storage.getItem(storageKey) || 'null')
    return verify?.ownerId === ownerId
  } catch {
    return true
  }
}

function releaseStorageLease(storage, lockName, ownerId) {
  if (!storage) return
  const storageKey = `civic_lock:${lockName}`
  try {
    const raw = storage.getItem(storageKey)
    if (!raw) return
    const existing = JSON.parse(raw)
    if (existing?.ownerId === ownerId) {
      storage.removeItem(storageKey)
    }
  } catch {
    // Ignore storage cleanup errors
  }
}

/**
 * Checks if the Web Locks API is available in the current environment.
 * @returns {boolean}
 */
export function isWebLocksSupported() {
  return typeof navigator !== 'undefined' && Boolean(navigator.locks?.request)
}

/**
 * Executes a callback within a same-tab + cross-tab synchronization lock.
 * Uses the Web Locks API when available, and falls back to an in-memory mutex +
 * owner-verified localStorage lease with stale-lease reclamation otherwise.
 */
export async function withOfflineSyncLock(
  callback,
  lockName = OFFLINE_SYNC_LOCK_NAME,
  {
    leaseMs = DEFAULT_SYNC_LEASE_MS,
    signal = null,
    storage = getDefaultStorage(),
    nowFn = () => Date.now(),
  } = {}
) {
  if (signal?.aborted) return false
  if (activeSameTabLocks.has(lockName)) return false

  activeSameTabLocks.add(lockName)
  try {
    if (isWebLocksSupported()) {
      return await navigator.locks.request(lockName, { ifAvailable: true }, async (lock) => {
        if (!lock || signal?.aborted) {
          return false
        }
        return await callback()
      })
    }

    const ownerId = generateOwnerId()
    const acquired = tryAcquireStorageLease(storage, lockName, ownerId, leaseMs, nowFn())
    if (!acquired) return false

    try {
      return await callback()
    } finally {
      releaseStorageLease(storage, lockName, ownerId)
    }
  } finally {
    activeSameTabLocks.delete(lockName)
  }
}
