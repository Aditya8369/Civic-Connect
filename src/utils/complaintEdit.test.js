import { describe, expect, it } from 'vitest'
import {
  COMPLAINT_EDIT_LIMITS,
  getChangedComplaintFields,
  getComplaintEditError,
  getComplaintEditErrors,
} from './complaintEdit'

describe('complaintEdit bounded validation & dirty-field diffing (#794)', () => {
  const validPayload = {
    title: 'Broken Streetlight',
    description: 'Streetlight pole #42 has been dark for three nights.',
    address: 'MG Road, Ward 4',
  }

  it('handles null/undefined safely without throwing TypeError', () => {
    expect(getComplaintEditError(null)).toBe('Please enter a complaint title')
    expect(getComplaintEditError(undefined)).toBe('Please enter a complaint title')
    expect(Object.keys(getComplaintEditErrors(null))).toEqual(['title', 'description', 'address'])
  })

  it('accepts valid payloads and enforces min/max bounds and control-char checks', () => {
    expect(getComplaintEditError(validPayload)).toBeNull()
    expect(getComplaintEditError({ ...validPayload, title: 'ab' })).toMatch(/at least 3/i)
    expect(
      getComplaintEditError({
        ...validPayload,
        description: 'x'.repeat(COMPLAINT_EDIT_LIMITS.description.max + 1),
      })
    ).toMatch(/cannot exceed 5000/i)
    expect(getComplaintEditError({ ...validPayload, address: 'Main\u0000Rd' })).toMatch(/control characters/i)
  })

  it('computes minimal dirty-field diffs and detects no-op saves', () => {
    expect(
      getChangedComplaintFields(validPayload, {
        title: '  Broken Streetlight  ',
        description: validPayload.description,
        address: validPayload.address,
      })
    ).toEqual({ changed: false, patch: {}, changedFields: [] })

    expect(
      getChangedComplaintFields(validPayload, {
        title: '  Broken Streetlight Updated ',
        description: validPayload.description,
        address: validPayload.address,
      })
    ).toEqual({
      changed: true,
      patch: { title: 'Broken Streetlight Updated' },
      changedFields: ['title'],
    })
  })
})
