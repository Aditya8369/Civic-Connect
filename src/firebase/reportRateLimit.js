import { serverTimestamp } from 'firebase/firestore'

export const REPORT_SUBMISSION_COOLDOWN_MS = 60_000

export function getRemainingReportCooldownMs(lastSubmittedAt, now = Date.now()) {
  if (!lastSubmittedAt) return 0

  let lastSubmittedAtMs
  if (typeof lastSubmittedAt.toMillis === 'function') {
    lastSubmittedAtMs = lastSubmittedAt.toMillis()
  } else if (lastSubmittedAt instanceof Date) {
    lastSubmittedAtMs = lastSubmittedAt.getTime()
  } else if (typeof lastSubmittedAt === 'number') {
    lastSubmittedAtMs = lastSubmittedAt
  } else {
    return 0
  }

  if (!Number.isFinite(lastSubmittedAtMs)) return 0
  return Math.max(0, lastSubmittedAtMs + REPORT_SUBMISSION_COOLDOWN_MS - now)
}

/**
 * Friendly client-side pre-check. Firestore Security Rules independently
 * enforce the same window using request.time and an atomic limiter write.
 */
export function assertReportCooldownElapsed(lastSubmittedAt, now = Date.now()) {
  const remainingMs = getRemainingReportCooldownMs(lastSubmittedAt, now)
  if (remainingMs <= 0) return

  const seconds = Math.ceil(remainingMs / 1000)
  const error = new Error(
    `Please wait ${seconds} second${seconds === 1 ? '' : 's'} before submitting another report.`
  )
  error.code = 'resource-exhausted'
  error.retryAfterSeconds = seconds
  throw error
}

/**
 * Extracts structured rate-limit metadata (`isRateLimited`, `retryAfterSeconds`)
 * from either Firestore `resource-exhausted` errors or Cloud Functions HTTP 429 payloads.
 */
export function parseRateLimitError(error) {
  if (!error) return { isRateLimited: false, retryAfterSeconds: 0 }

  const code = error.code || error?.error?.code || ''
  const status = Number(error.status ?? error.statusCode ?? 0)
  const isRateLimited =
    code === 'resource-exhausted' ||
    code === 'rate_limit_exceeded' ||
    status === 429

  if (!isRateLimited) {
    return { isRateLimited: false, retryAfterSeconds: 0 }
  }

  const explicit = Number(
    error.retryAfterSeconds ?? error?.error?.retryAfterSeconds
  )
  if (Number.isFinite(explicit) && explicit > 0) {
    return { isRateLimited: true, retryAfterSeconds: Math.ceil(explicit) }
  }

  const msg = String(error.message || error?.error?.message || '')
  const match = msg.match(/(\d+)\s*second/i)
  return {
    isRateLimited: true,
    retryAfterSeconds: match ? Number(match[1]) : 60,
  }
}

export function writeReportRateLimit(transaction, rateLimitRef) {
  transaction.set(rateLimitRef, { lastSubmittedAt: serverTimestamp() })
}

export const DEFAULT_FRAUD_RISK_CONFIG = {
  frequency: {
    moderateThreshold: 3,
    highThreshold: 5,
    moderateWeight: 25,
    highWeight: 40,
  },
  duplicates: {
    moderateThreshold: 1,
    highThreshold: 3,
    moderateWeight: 15,
    highWeight: 30,
  },
  repeatedContent: {
    threshold: 2,
    weight: 30,
  },
  reviewThreshold: 50,
}

function normalizeRiskCount(value) {
  const count = Number(value)
  return Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0
}

/**
 * Calculates an explainable fraud-risk score for admin review.
 * This assessment is advisory and never blocks complaint submission.
 */
export function calculateComplaintFraudRisk(
  {
    recentSubmissionCount = 0,
    duplicateMatchCount = 0,
    repeatedContentCount = 0,
  } = {},
  config = DEFAULT_FRAUD_RISK_CONFIG
) {
  const frequency = normalizeRiskCount(recentSubmissionCount)
  const duplicates = normalizeRiskCount(duplicateMatchCount)
  const repeatedContent = normalizeRiskCount(repeatedContentCount)

  const reasons = []
  let score = 0

  if (frequency >= config.frequency.highThreshold) {
    score += config.frequency.highWeight
    reasons.push('Unusually high complaint submission frequency')
  } else if (frequency >= config.frequency.moderateThreshold) {
    score += config.frequency.moderateWeight
    reasons.push('Elevated complaint submission frequency')
  }

  if (duplicates >= config.duplicates.highThreshold) {
    score += config.duplicates.highWeight
    reasons.push('Multiple similar complaints detected')
  } else if (duplicates >= config.duplicates.moderateThreshold) {
    score += config.duplicates.moderateWeight
    reasons.push('Potential duplicate complaint detected')
  }

  if (repeatedContent >= config.repeatedContent.threshold) {
    score += config.repeatedContent.weight
    reasons.push('Repeated complaint content detected')
  }

  score = Math.min(100, score)

  const level =
    score >= 60 ? 'high' : score >= 30 ? 'medium' : 'low'

  return {
    score,
    level,
    reasons,
    requiresAdminReview: score >= config.reviewThreshold,
  }
}
