const PROTECTED_STATUSES = Object.freeze([
  'Pending',
  'Assigned',
  'In Progress',
  'Pending Verification',
  'Disputed',
  'Reopened',
])

function parseTimestamp(value) {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.getTime()
  }

  if (
    (typeof value !== 'string' && typeof value !== 'number') ||
    value === ''
  ) {
    return null
  }

  const timestamp = new Date(value).getTime()
  return Number.isFinite(timestamp) ? timestamp : null
}

function decision(eligible, reason, details = {}) {
  return {
    eligible,
    reason,
    ...details,
  }
}

/**
 * Evaluates whether complaint evidence is eligible for retention cleanup.
 * This function never deletes or modifies evidence.
 */
export function evaluateEvidenceRetention(evidence, options = {}) {
  const {
    retentionPeriodDays = 365,
    now = new Date(),
    timestampField = 'createdAt',
  } = options

  if (
    !Number.isFinite(retentionPeriodDays) ||
    retentionPeriodDays < 0
  ) {
    return decision(false, 'INVALID_RETENTION_PERIOD')
  }

  const currentTime = parseTimestamp(now)

  if (currentTime === null) {
    return decision(false, 'INVALID_CURRENT_TIME')
  }

  if (!evidence || typeof evidence !== 'object' || Array.isArray(evidence)) {
    return decision(false, 'INVALID_EVIDENCE')
  }

  if (evidence.legalHold === true || evidence.underLegalHold === true) {
    return decision(false, 'LEGAL_HOLD')
  }

  if (
    evidence.disputeActive === true ||
    evidence.isDisputed === true ||
    evidence.status === 'Disputed'
  ) {
    return decision(false, 'ACTIVE_DISPUTE')
  }

  if (PROTECTED_STATUSES.includes(evidence.complaintStatus)) {
    return decision(false, 'COMPLAINT_UNRESOLVED')
  }

  const createdAt = parseTimestamp(evidence[timestampField])

  if (createdAt === null) {
    return decision(false, 'INVALID_TIMESTAMP')
  }

  if (createdAt > currentTime) {
    return decision(false, 'FUTURE_TIMESTAMP')
  }

  const retentionPeriodMs = retentionPeriodDays * 24 * 60 * 60 * 1000
  const expiresAt = createdAt + retentionPeriodMs
  const ageInDays = (currentTime - createdAt) / (24 * 60 * 60 * 1000)

  if (currentTime < expiresAt) {
    return decision(false, 'RETENTION_PERIOD_NOT_EXPIRED', {
      expiresAt: new Date(expiresAt).toISOString(),
      ageInDays,
    })
  }

  return decision(true, 'RETENTION_EXPIRED', {
    expiresAt: new Date(expiresAt).toISOString(),
    ageInDays,
  })
}
