import { describe, expect, it } from 'vitest'
import { evaluateEvidenceRetention } from './evidenceRetentionEligibility'

const NOW = new Date('2026-12-31T00:00:00.000Z')

describe('evidenceRetentionEligibility (#870)', () => {
  it('identifies expired evidence as eligible', () => {
    const result = evaluateEvidenceRetention(
      { createdAt: '2025-12-30T00:00:00.000Z' },
      { now: NOW, retentionPeriodDays: 365 }
    )

    expect(result.eligible).toBe(true)
    expect(result.reason).toBe('RETENTION_EXPIRED')
  })

  it('protects evidence within its retention period', () => {
    const result = evaluateEvidenceRetention(
      { createdAt: '2026-12-01T00:00:00.000Z' },
      { now: NOW, retentionPeriodDays: 365 }
    )

    expect(result.eligible).toBe(false)
    expect(result.reason).toBe('RETENTION_PERIOD_NOT_EXPIRED')
  })

  it('supports configurable retention periods', () => {
    const evidence = { createdAt: '2026-12-20T00:00:00.000Z' }

    const result = evaluateEvidenceRetention(evidence, {
      now: NOW,
      retentionPeriodDays: 7,
    })

    expect(result.eligible).toBe(true)
  })

  it('protects evidence under legal hold', () => {
    const result = evaluateEvidenceRetention(
      {
        createdAt: '2020-01-01T00:00:00.000Z',
        legalHold: true,
      },
      { now: NOW }
    )

    expect(result.eligible).toBe(false)
    expect(result.reason).toBe('LEGAL_HOLD')
  })

  it('supports the underLegalHold flag', () => {
    const result = evaluateEvidenceRetention(
      {
        createdAt: '2020-01-01T00:00:00.000Z',
        underLegalHold: true,
      },
      { now: NOW }
    )

    expect(result.reason).toBe('LEGAL_HOLD')
  })

  it('protects active disputes', () => {
    const result = evaluateEvidenceRetention(
      {
        createdAt: '2020-01-01T00:00:00.000Z',
        disputeActive: true,
      },
      { now: NOW }
    )

    expect(result.reason).toBe('ACTIVE_DISPUTE')
  })

  it('protects complaints with disputed status', () => {
    const result = evaluateEvidenceRetention(
      {
        createdAt: '2020-01-01T00:00:00.000Z',
        status: 'Disputed',
      },
      { now: NOW }
    )

    expect(result.reason).toBe('ACTIVE_DISPUTE')
  })

  it.each([
    'Pending',
    'Assigned',
    'In Progress',
    'Pending Verification',
    'Reopened',
  ])('protects unresolved complaint status: %s', (complaintStatus) => {
    const result = evaluateEvidenceRetention(
      {
        createdAt: '2020-01-01T00:00:00.000Z',
        complaintStatus,
      },
      { now: NOW }
    )

    expect(result.eligible).toBe(false)
    expect(result.reason).toBe('COMPLAINT_UNRESOLVED')
  })

  it('rejects invalid timestamps', () => {
    const result = evaluateEvidenceRetention(
      { createdAt: 'not-a-date' },
      { now: NOW }
    )

    expect(result.reason).toBe('INVALID_TIMESTAMP')
  })

  it('rejects missing timestamps', () => {
    const result = evaluateEvidenceRetention({}, { now: NOW })

    expect(result.reason).toBe('INVALID_TIMESTAMP')
  })

  it('rejects future timestamps', () => {
    const result = evaluateEvidenceRetention(
      { createdAt: '2027-01-01T00:00:00.000Z' },
      { now: NOW }
    )

    expect(result.reason).toBe('FUTURE_TIMESTAMP')
  })

  it('rejects invalid retention periods', () => {
    expect(
      evaluateEvidenceRetention(
        { createdAt: '2020-01-01T00:00:00Z' },
        { now: NOW, retentionPeriodDays: -1 }
      ).reason
    ).toBe('INVALID_RETENTION_PERIOD')
  })

  it('rejects invalid current time', () => {
    expect(
      evaluateEvidenceRetention(
        { createdAt: '2020-01-01T00:00:00Z' },
        { now: 'invalid' }
      ).reason
    ).toBe('INVALID_CURRENT_TIME')
  })

  it('supports a configurable timestamp field', () => {
    const result = evaluateEvidenceRetention(
      { uploadedAt: '2020-01-01T00:00:00Z' },
      { now: NOW, timestampField: 'uploadedAt' }
    )

    expect(result.eligible).toBe(true)
  })

  it('does not mutate the original evidence', () => {
    const evidence = {
      createdAt: '2020-01-01T00:00:00Z',
      legalHold: false,
    }
    const original = { ...evidence }

    evaluateEvidenceRetention(evidence, { now: NOW })

    expect(evidence).toEqual(original)
  })
})
