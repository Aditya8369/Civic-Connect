import { describe, expect, it } from 'vitest'
import {
  assertReportCooldownElapsed,
  calculateComplaintFraudRisk,
  DEFAULT_FRAUD_RISK_CONFIG,
  getRemainingReportCooldownMs,
  parseRateLimitError,
  REPORT_SUBMISSION_COOLDOWN_MS,
} from './reportRateLimit'

describe('report submission cooldown', () => {
  it('allows a first report when no prior timestamp exists', () => {
    expect(getRemainingReportCooldownMs(null, 1000)).toBe(0)
    expect(() => assertReportCooldownElapsed(null, 1000)).not.toThrow()
  })

  it('calculates the remaining window from Firestore Timestamp-like values', () => {
    const submittedAt = { toMillis: () => 10_000 }
    expect(getRemainingReportCooldownMs(submittedAt, 10_001)).toBe(59_999)
  })

  it('blocks another report until the full 60 seconds elapse', () => {
    const submittedAt = 50_000

    try {
      assertReportCooldownElapsed(submittedAt, 109_999)
      throw new Error('Expected the cooldown check to reject the submission.')
    } catch (error) {
      expect(error.message).toMatch(/wait 1 second/i)
      expect(error.code).toBe('resource-exhausted')
    }
  })

  it('allows the next report exactly at the 60-second boundary', () => {
    const submittedAt = new Date(75_000)
    const nextAllowedAt = 75_000 + REPORT_SUBMISSION_COOLDOWN_MS

    expect(getRemainingReportCooldownMs(submittedAt, nextAllowedAt)).toBe(0)
    expect(() => assertReportCooldownElapsed(submittedAt, nextAllowedAt)).not.toThrow()
  })

  it('parses retryAfterSeconds from resource-exhausted and HTTP 429 payloads', () => {
    expect(parseRateLimitError(null)).toEqual({
      isRateLimited: false,
      retryAfterSeconds: 0,
    })

    expect(
      parseRateLimitError({
        status: 429,
        error: { code: 'rate_limit_exceeded', retryAfterSeconds: 17 },
      })
    ).toEqual({
      isRateLimited: true,
      retryAfterSeconds: 17,
    })

    expect(
      parseRateLimitError({
        code: 'resource-exhausted',
        message: 'Please wait 42 seconds before submitting another report.',
      })
    ).toEqual({
      isRateLimited: true,
      retryAfterSeconds: 42,
    })
  })
})

describe('complaint fraud risk scoring', () => {
  it('returns a low risk score when no suspicious patterns exist', () => {
    expect(calculateComplaintFraudRisk()).toEqual({
      score: 0,
      level: 'low',
      reasons: [],
      requiresAdminReview: false,
    })
  })

  it('identifies unusually frequent submissions', () => {
    const result = calculateComplaintFraudRisk({
      recentSubmissionCount: 5,
    })

    expect(result.score).toBe(40)
    expect(result.level).toBe('medium')
    expect(result.reasons).toContain(
      'Unusually high complaint submission frequency'
    )
  })

  it('identifies duplicate and repeated-content patterns', () => {
    const result = calculateComplaintFraudRisk({
      duplicateMatchCount: 3,
      repeatedContentCount: 2,
    })

    expect(result.score).toBe(60)
    expect(result.level).toBe('high')
    expect(result.requiresAdminReview).toBe(true)
    expect(result.reasons).toHaveLength(2)
  })

  it('supports configurable risk thresholds and weights', () => {
    const result = calculateComplaintFraudRisk(
      { recentSubmissionCount: 2 },
      {
        ...DEFAULT_FRAUD_RISK_CONFIG,
        frequency: {
          moderateThreshold: 2,
          highThreshold: 4,
          moderateWeight: 35,
          highWeight: 50,
        },
      }
    )

    expect(result.score).toBe(35)
  })

  it('caps the risk score at 100', () => {
    const result = calculateComplaintFraudRisk({
      recentSubmissionCount: 10,
      duplicateMatchCount: 10,
      repeatedContentCount: 10,
    })

    expect(result.score).toBe(100)
  })

  it('recommends admin review without automatically blocking complaints', () => {
    const result = calculateComplaintFraudRisk({
      recentSubmissionCount: 10,
      duplicateMatchCount: 10,
      repeatedContentCount: 10,
    })

    expect(result.requiresAdminReview).toBe(true)
    expect(result).not.toHaveProperty('rejected')
    expect(result).not.toHaveProperty('blocked')
  })
})
