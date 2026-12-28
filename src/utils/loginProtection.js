/**
 * Client-side login throttling helpers.
 *
 * The first two failed attempts are immediate. After the third failure,
 * subsequent retries are delayed progressively: 1s, 2s, 4s, 8s, then 16s
 * (capped). This is a UX safeguard, not a replacement for server-side limits.
 */
export const LOGIN_BACKOFF_BASE_ATTEMPT = 3
export const LOGIN_BACKOFF_MAX_MS = 16_000
export const LOGIN_LOCKOUT_BANNER_ATTEMPTS = 5

export function getLoginBackoffDelay(failedAttempts) {
  if (!Number.isInteger(failedAttempts) || failedAttempts < LOGIN_BACKOFF_BASE_ATTEMPT) {
    return 0
  }

  const exponent = failedAttempts - LOGIN_BACKOFF_BASE_ATTEMPT
  return Math.min(1_000 * (2 ** exponent), LOGIN_BACKOFF_MAX_MS)
}

export function shouldShowLoginLockoutBanner(failedAttempts) {
  return failedAttempts >= LOGIN_LOCKOUT_BANNER_ATTEMPTS
}

export function recordLoginFailure(state) {
  const failedAttempts = state.failedAttempts + 1
  return {
    failedAttempts,
    retryDelayMs: getLoginBackoffDelay(failedAttempts),
    showLockoutBanner: shouldShowLoginLockoutBanner(failedAttempts),
  }
}

export function resetLoginProtection() {
  return {
    failedAttempts: 0,
    retryDelayMs: 0,
    showLockoutBanner: false,
  }
}

export const LOGIN_THROTTLE_KEY_PREFIX = 'civic_login_throttle_v1:'

/**
 * Deterministic non-PII FNV-1a hex hash so raw email addresses are never stored in browser storage.
 */
export function getLoginThrottleStorageKey(identifier) {
  const normalized = String(identifier || 'default').trim().toLowerCase()
  let hash = 0x811c9dc5
  for (let i = 0; i < normalized.length; i++) {
    hash ^= normalized.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return `${LOGIN_THROTTLE_KEY_PREFIX}${(hash >>> 0).toString(16).padStart(8, '0')}`
}

/**
 * Records a login failure along with an absolute `lockedUntil` timestamp for reload persistence.
 */
export function recordLoginFailureAt(state = resetLoginProtection(), nowMs = Date.now()) {
  const next = recordLoginFailure(state)
  const lockedUntil = next.retryDelayMs > 0 ? nowMs + next.retryDelayMs : 0
  return {
    ...next,
    lockedUntil,
  }
}

/**
 * Computes remaining lockout milliseconds while clamping corrupted or backward-skewed clocks.
 */
export function getRemainingLoginLockMs(state, nowMs = Date.now()) {
  const lockedUntil = Number(state?.lockedUntil || 0)
  if (!Number.isFinite(lockedUntil) || lockedUntil <= 0) return 0
  return Math.max(0, Math.min(LOGIN_BACKOFF_MAX_MS, lockedUntil - nowMs))
}

export function isLoginTemporarilyLocked(state, nowMs = Date.now()) {
  return getRemainingLoginLockMs(state, nowMs) > 0
}

function getDefaultStorage() {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null
  } catch {
    return null
  }
}

export function saveLoginProtectionState(identifier, state, storage = getDefaultStorage()) {
  if (!storage || !state) return
  try {
    const key = getLoginThrottleStorageKey(identifier)
    storage.setItem(key, JSON.stringify(state))
  } catch {
    // Ignore quota or disabled storage errors
  }
}

export function loadLoginProtectionState(identifier, storage = getDefaultStorage(), nowMs = Date.now()) {
  if (!storage) return { ...resetLoginProtection(), lockedUntil: 0 }
  try {
    const key = getLoginThrottleStorageKey(identifier)
    const raw = storage.getItem(key)
    if (!raw) return { ...resetLoginProtection(), lockedUntil: 0 }
    const parsed = JSON.parse(raw)
    const failedAttempts = Math.max(0, Number.parseInt(parsed?.failedAttempts, 10) || 0)
    const remainingMs = getRemainingLoginLockMs(parsed, nowMs)
    return {
      failedAttempts,
      retryDelayMs: remainingMs > 0 ? remainingMs : getLoginBackoffDelay(failedAttempts),
      showLockoutBanner: shouldShowLoginLockoutBanner(failedAttempts),
      lockedUntil: remainingMs > 0 ? nowMs + remainingMs : 0,
    }
  } catch {
    return { ...resetLoginProtection(), lockedUntil: 0 }
  }
}

export function clearLoginProtectionState(identifier, storage = getDefaultStorage()) {
  if (!storage) return
  try {
    storage.removeItem(getLoginThrottleStorageKey(identifier))
  } catch {
    // Ignore cleanup errors
  }
}
