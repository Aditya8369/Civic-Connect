export const EMERGENCY_BANNER_DISMISS_KEY =
  'civic-connect:emergency-broadcast:dismissed'

/**
 * Every publish creates a new document, so the ID uniquely identifies one
 * alert. A newer alert therefore automatically re-appears after dismissal.
 */
export function getBroadcastDismissKey(broadcast) {
  if (!broadcast || typeof broadcast !== 'object') return ''
  if (typeof broadcast.id === 'string' && broadcast.id.trim()) {
    return broadcast.id.trim()
  }
  if (typeof broadcast.id === 'number' && Number.isFinite(broadcast.id)) {
    return String(broadcast.id)
  }
  const title = typeof broadcast.title === 'string' ? broadcast.title.trim() : ''
  const message = typeof broadcast.message === 'string' ? broadcast.message.trim() : ''
  if (!title && !message) return ''
  return `${title}:${message}`
}

export function readDismissedBroadcastKey() {
  if (typeof localStorage === 'undefined') return ''
  try {
    const val = localStorage.getItem(EMERGENCY_BANNER_DISMISS_KEY)
    return typeof val === 'string' ? val.trim() : ''
  } catch {
    return ''
  }
}

export function persistDismissedBroadcastKey(key) {
  if (typeof key !== 'string' || !key.trim()) return false
  if (typeof localStorage === 'undefined') return false
  try {
    localStorage.setItem(EMERGENCY_BANNER_DISMISS_KEY, key.trim())
    return true
  } catch {
    // Storage can be unavailable or quota-exceeded in private/sandboxed contexts.
    return false
  }
}
