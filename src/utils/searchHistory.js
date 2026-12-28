/**
 * Utility functions for managing Spotlight recent search history in localStorage.
 * Supports user isolation, deduplication, safe JSON parsing, and history caps.
 */

export const RECENT_SEARCHES_KEY_PREFIX = 'civic_spotlight_recent_searches'
export const MAX_RECENT_SEARCHES = 8
export const MAX_SEARCH_QUERY_LENGTH = 120

const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/gi
const AADHAAR_SSN_REGEX = /\b\d{4}[-\s]?\d{4}[-\s]?\d{4}\b|\b\d{3}[-\s]?\d{2}[-\s]?\d{4}\b/g
const PHONE_REGEX = /(\+?\d{1,3}[-.\s]?)?\(?\d{3,5}\)?[-.\s]?\d{3,5}[-.\s]?\d{3,5}/g

/**
 * Redacts PII (emails, national IDs, 7+ digit phone numbers) and clamps length before storing.
 */
export function sanitizeSearchQuery(query) {
  if (!query || typeof query !== 'string') return ''
  let out = query.trim().slice(0, MAX_SEARCH_QUERY_LENGTH)
  if (!out) return ''
  if (out.includes('@')) {
    out = out.replace(EMAIL_REGEX, '[REDACTED_EMAIL]')
  }
  return out
    .replace(AADHAAR_SSN_REGEX, '[REDACTED_ID]')
    .replace(PHONE_REGEX, (match) => {
      const digits = match.replace(/\D/g, '')
      return digits.length >= 7 ? '[REDACTED_PHONE]' : match
    })
    .trim()
}

/**
 * Returns the localStorage key scoped to the sanitized user identifier.
 * @param {string|null|undefined} userId
 * @returns {string}
 */
export function getStorageKey(userId) {
  const raw = userId && typeof userId === 'string' && userId.trim() ? userId.trim() : 'anonymous'
  const safeId = raw.replace(/[^a-zA-Z0-9_-]/g, '_') || 'anonymous'
  return `${RECENT_SEARCHES_KEY_PREFIX}_${safeId}`
}

/**
 * Retrieves recent search queries from localStorage safely.
 * @param {string|null|undefined} userId
 * @returns {string[]}
 */
export function getRecentSearches(userId) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return []
    }
    const raw = window.localStorage.getItem(getStorageKey(userId))
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((item) => typeof item === 'string' && item.trim().length > 0)
  } catch (error) {
    console.warn('Failed to parse recent searches from localStorage:', error)
    return []
  }
}

/**
 * Saves a successful search query to localStorage.
 * Removes case-insensitive duplicates, places the latest search on top, and caps size.
 * @param {string|null|undefined} userId
 * @param {string} query
 * @returns {string[]} Updated list of recent searches
 */
export function saveRecentSearch(userId, query) {
  if (!query || typeof query !== 'string') return getRecentSearches(userId)
  const sanitized = sanitizeSearchQuery(query)
  if (!sanitized) return getRecentSearches(userId)

  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return []
    }
    const current = getRecentSearches(userId)
    // Filter out existing duplicates case-insensitively
    const deduplicated = current.filter((item) => item.toLowerCase() !== sanitized.toLowerCase())
    const updated = [sanitized, ...deduplicated].slice(0, MAX_RECENT_SEARCHES)
    window.localStorage.setItem(getStorageKey(userId), JSON.stringify(updated))
    return updated
  } catch (error) {
    console.warn('Failed to save recent search to localStorage:', error)
    return []
  }
}

/**
 * Removes a specific search term from localStorage.
 * @param {string|null|undefined} userId
 * @param {string} queryToRemove
 * @returns {string[]} Updated list of recent searches
 */
export function removeRecentSearch(userId, queryToRemove) {
  if (!queryToRemove || typeof queryToRemove !== 'string') return getRecentSearches(userId)
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return []
    }
    const current = getRecentSearches(userId)
    const target = queryToRemove.toLowerCase()
    const updated = current.filter((item) => item.toLowerCase() !== target)
    window.localStorage.setItem(getStorageKey(userId), JSON.stringify(updated))
    return updated
  } catch (error) {
    console.warn('Failed to remove recent search from localStorage:', error)
    return []
  }
}

/**
 * Clears all recent searches for a user from localStorage.
 * @param {string|null|undefined} userId
 * @returns {string[]} Empty array
 */
export function clearRecentSearches(userId) {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      // Persist an explicit empty list so callers never observe stale history
      // if a browser storage shim does not implement removeItem correctly.
      window.localStorage.setItem(getStorageKey(userId), JSON.stringify([]))
    }
    return []
  } catch (error) {
    console.warn('Failed to clear recent searches from localStorage:', error)
    return []
  }
}



/**
 * Subscribes to cross-tab localStorage updates/clears for a user's recent search history.
 */
export function subscribeRecentSearches(userId, onChange) {
  if (typeof window === 'undefined' || !window.addEventListener || typeof onChange !== 'function') {
    return () => {}
  }
  const key = getStorageKey(userId)
  const handler = (event) => {
    if (event.key !== key) return
    onChange(getRecentSearches(userId))
  }
  window.addEventListener('storage', handler)
  return () => window.removeEventListener('storage', handler)
}
