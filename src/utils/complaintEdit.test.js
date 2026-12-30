import { describe, expect, it } from 'vitest'
import { getComplaintEditError } from './complaintEdit'

const valid = {
  title: 'Pothole on Main St',
  description: 'Large pothole near the intersection causing traffic delays.',
  address: '123 Main Street',
}

describe('getComplaintEditError (Issue #875)', () => {
  it('returns null for valid complaint edit fields', () => {
    expect(getComplaintEditError(valid)).toBeNull()
  })

  it('rejects missing, null, empty, and whitespace-only fields', () => {
    expect(getComplaintEditError(null)).toBe('Please enter a complaint title')
    expect(getComplaintEditError({ ...valid, title: '   ' })).toBe('Please enter a complaint title')
    expect(getComplaintEditError({ ...valid, description: '' })).toBe(
      'Please enter a complaint description'
    )
    expect(getComplaintEditError({ ...valid, address: null })).toBe(
      'Please enter a complaint address'
    )
  })

  it('enforces minimum and maximum length boundaries', () => {
    expect(getComplaintEditError({ ...valid, title: 'ab' })).toMatch(/at least 3 characters/i)
    expect(getComplaintEditError({ ...valid, title: 'a'.repeat(201) })).toMatch(
      /not exceed 200 characters/i
    )
    expect(getComplaintEditError({ ...valid, description: 'short' })).toMatch(
      /at least 10 characters/i
    )
    expect(getComplaintEditError({ ...valid, description: 'a'.repeat(2001) })).toMatch(
      /not exceed 2000 characters/i
    )
    expect(getComplaintEditError({ ...valid, address: '123' })).toMatch(/at least 5 characters/i)
    expect(getComplaintEditError({ ...valid, address: 'a'.repeat(301) })).toMatch(
      /not exceed 300 characters/i
    )
  })
})
