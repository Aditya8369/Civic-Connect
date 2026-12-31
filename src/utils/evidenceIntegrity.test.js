import { describe, it, expect } from 'vitest'
import { checkEvidenceIntegrity, evaluateResolutionEvidence } from './evidenceIntegrity'

describe('evidenceIntegrity', () => {
  it('returns INSUFFICIENT_EVIDENCE when resolution photo is missing', () => {
    const result = checkEvidenceIntegrity({
      id: 'c-1',
      images: ['https://example.com/before.jpg'],
    })
    expect(result.status).toBe('INSUFFICIENT_EVIDENCE')
    expect(result.warnings.some((w) => w.code === 'missing_resolution_evidence')).toBe(true)
    expect(result.confidenceScore).toBeNull()
  })

  it('flags reused or identical photo URLs and hashes', () => {
    const result = checkEvidenceIntegrity({
      id: 'c-2',
      images: [{ url: 'https://example.com/same.jpg', hash: 'abc123' }],
      resolutionImages: [{ url: 'https://example.com/same.jpg', hash: 'abc123' }],
    })
    expect(result.status).toBe('REQUIRES_REVIEW')
    expect(result.warnings.some((w) => w.code === 'reused_photo_url')).toBe(true)
    expect(result.warnings.some((w) => w.code === 'reused_photo_hash')).toBe(true)
  })

  it('flags geolocation mismatch when photos are far apart', () => {
    const result = checkEvidenceIntegrity({
      id: 'c-3',
      images: [{ url: 'https://example.com/before.jpg', latitude: 28.6139, longitude: 77.209 }],
      resolutionImages: [{ url: 'https://example.com/after.jpg', latitude: 28.63, longitude: 77.22 }],
    })
    expect(result.warnings.some((w) => w.code === 'location_mismatch')).toBe(true)
  })

  it('flags timestamp anomaly when resolution precedes complaint creation', () => {
    const result = checkEvidenceIntegrity({
      id: 'c-4',
      images: ['https://example.com/before.jpg'],
      resolutionImages: ['https://example.com/after.jpg'],
      createdAt: '2026-12-20T12:00:00Z',
      resolvedAt: '2026-12-19T12:00:00Z',
    })
    expect(result.warnings.some((w) => w.code === 'timestamp_anomaly')).toBe(true)
  })

  it('honestly returns not_configured when no image-analysis provider URL is set', async () => {
    const result = await evaluateResolutionEvidence({
      id: 'c-5',
      images: ['https://example.com/before.jpg'],
      resolutionImages: ['https://example.com/after.jpg'],
    })
    expect(result.providerStatus).toBe('not_configured')
    expect(result.confidenceScore).toBeNull()
    expect(result.findings.some((f) => f.includes('manual administrator review'))).toBe(true)
  })
})
