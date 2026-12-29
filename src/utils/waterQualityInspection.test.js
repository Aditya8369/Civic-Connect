import { describe, expect, it } from 'vitest'
import {
  generateSampleReference,
  evaluateWaterQuality,
} from './waterQualityInspection'

describe('waterQualityInspection', () => {
  it('generates unique sample references', () => {
    const first = generateSampleReference(new Date('2026-12-29T10:00:00Z'))
    const second = generateSampleReference(new Date('2026-12-29T10:00:00Z'))

    expect(first).toMatch(/^WQ-20261229-/)
    expect(second).not.toBe(first)
  })

  it('accepts readings within configured limits', () => {
    const result = evaluateWaterQuality({
      ph: 7.2,
      turbidity: 2,
      tds: 300,
    })

    expect(result.status).toBe('acceptable')
    expect(result.warnings).toHaveLength(0)
  })

  it('flags readings outside configured limits', () => {
    const result = evaluateWaterQuality({
      ph: 9,
      turbidity: 8,
      tds: 300,
    })

    expect(result.status).toBe('warning')
    expect(result.warnings).toHaveLength(2)
  })

  it('supports custom quality thresholds', () => {
    const result = evaluateWaterQuality(
      { ph: 8.8 },
      { ph: { min: 6, max: 9 } }
    )

    expect(result.status).toBe('acceptable')
  })

  it('handles invalid readings', () => {
    const result = evaluateWaterQuality({ ph: 'invalid' })

    expect(result.status).toBe('warning')
    expect(result.warnings).toHaveLength(1)
  })
})
