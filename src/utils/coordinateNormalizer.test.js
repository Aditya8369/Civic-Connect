import { describe, expect, it } from 'vitest'
import { normalizeCoordinates } from './coordinateNormalizer'

describe('coordinateNormalizer (#868)', () => {
  it('normalizes array coordinates', () => {
    expect(normalizeCoordinates([26.91245678, 75.78765432])).toEqual({
      valid: true,
      latitude: 26.912457,
      longitude: 75.787654,
      error: null,
    })
  })

  it('supports object coordinate formats', () => {
    expect(normalizeCoordinates({ lat: 26.9124, lng: 75.7876 }).valid).toBe(true)
    expect(normalizeCoordinates({ latitude: 26.9124, longitude: 75.7876 }).valid).toBe(true)
  })

  it('supports comma-separated coordinates', () => {
    expect(normalizeCoordinates('26.9124, 75.7876').valid).toBe(true)
  })

  it('supports configurable precision', () => {
    expect(normalizeCoordinates([26.912456, 75.787654], 2)).toMatchObject({
      valid: true,
      latitude: 26.91,
      longitude: 75.79,
    })
  })

  it('preserves zero coordinates', () => {
    expect(normalizeCoordinates([0, 0])).toMatchObject({
      valid: true,
      latitude: 0,
      longitude: 0,
    })
  })

  it('accepts valid boundary coordinates', () => {
    expect(normalizeCoordinates([90, 180]).valid).toBe(true)
    expect(normalizeCoordinates([-90, -180]).valid).toBe(true)
  })

  it('rejects out-of-range latitude', () => {
    expect(normalizeCoordinates([91, 75]).error.code).toBe('LATITUDE_OUT_OF_RANGE')
  })

  it('rejects out-of-range longitude', () => {
    expect(normalizeCoordinates([26, 181]).error.code).toBe('LONGITUDE_OUT_OF_RANGE')
  })

  it.each([
    [NaN, 75],
    [Infinity, 75],
    [26, -Infinity],
    ['invalid', 75],
  ])('rejects invalid coordinates %s', (latitude, longitude) => {
    expect(normalizeCoordinates([latitude, longitude]).valid).toBe(false)
  })

  it('handles missing coordinates safely', () => {
    expect(normalizeCoordinates(null).error.code).toBe('MISSING_COORDINATES')
    expect(normalizeCoordinates([26, null]).error.code).toBe('MISSING_COORDINATES')
  })

  it('rejects invalid precision', () => {
    expect(normalizeCoordinates([26, 75], 11).error.code).toBe('INVALID_PRECISION')
  })

  it('returns deterministic results', () => {
    const input = [26.912456, 75.787654]
    expect(normalizeCoordinates(input)).toEqual(normalizeCoordinates(input))
  })
})
