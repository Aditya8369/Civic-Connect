import { describe, expect, it } from 'vitest'
import {
  COMPLAINT_STATUSES,
  TERMINAL_COMPLAINT_STATUSES,
  validateComplaintStatusTransition,
  getAllowedComplaintTransitions,
} from './complaintStatusTransition'

describe('complaintStatusTransition (#867)', () => {
  it('accepts valid admin transitions', () => {
    expect(
      validateComplaintStatusTransition({
        currentStatus: 'Pending',
        nextStatus: 'In Progress',
        role: 'admin',
      }).valid
    ).toBe(true)
  })

  it('accepts valid officer transitions', () => {
    expect(
      validateComplaintStatusTransition({
        currentStatus: 'In Progress',
        nextStatus: 'Pending Verification',
        role: 'officer',
      }).valid
    ).toBe(true)
  })

  it('accepts citizen reopening of resolved complaints', () => {
    expect(
      validateComplaintStatusTransition({
        currentStatus: 'Resolved',
        nextStatus: 'Reopened',
        role: 'citizen',
      }).valid
    ).toBe(true)
  })

  it('rejects unsupported current statuses', () => {
    const result = validateComplaintStatusTransition({
      currentStatus: 'Unknown',
      nextStatus: 'In Progress',
      role: 'admin',
    })

    expect(result.valid).toBe(false)
    expect(result.error.code).toBe('INVALID_CURRENT_STATUS')
  })

  it('rejects unsupported next statuses', () => {
    const result = validateComplaintStatusTransition({
      currentStatus: 'Pending',
      nextStatus: 'Completed',
      role: 'admin',
    })

    expect(result.valid).toBe(false)
    expect(result.error.code).toBe('INVALID_NEXT_STATUS')
  })

  it('rejects transitions that are not in the lifecycle', () => {
    const result = validateComplaintStatusTransition({
      currentStatus: 'Pending',
      nextStatus: 'Resolved',
      role: 'admin',
    })

    expect(result.valid).toBe(false)
    expect(result.error.code).toBe('INVALID_TRANSITION')
  })

  it('rejects unauthorized roles', () => {
    const result = validateComplaintStatusTransition({
      currentStatus: 'Pending',
      nextStatus: 'In Progress',
      role: 'citizen',
    })

    expect(result.valid).toBe(false)
    expect(result.error.code).toBe('UNAUTHORIZED_ROLE')
  })

  it.each(TERMINAL_COMPLAINT_STATUSES)(
    'rejects transitions from terminal status %s',
    (status) => {
      const result = validateComplaintStatusTransition({
        currentStatus: status,
        nextStatus: 'In Progress',
        role: 'admin',
      })

      expect(result.valid).toBe(false)
      expect(result.error.code).toBe('TERMINAL_STATE')
    }
  )

  it('rejects same-status transitions', () => {
    const result = validateComplaintStatusTransition({
      currentStatus: 'Pending',
      nextStatus: 'Pending',
      role: 'admin',
    })

    expect(result.valid).toBe(false)
    expect(result.error.code).toBe('SAME_STATUS')
  })

  it('returns structured success information', () => {
    expect(
      validateComplaintStatusTransition({
        currentStatus: 'Disputed',
        nextStatus: 'Resolved',
        role: 'admin',
      })
    ).toEqual({
      valid: true,
      fromStatus: 'Disputed',
      toStatus: 'Resolved',
      role: 'admin',
      error: null,
    })
  })

  it('returns allowed transitions with role information', () => {
    expect(getAllowedComplaintTransitions('Pending')).toEqual([
      {
        status: 'In Progress',
        roles: ['admin'],
      },
    ])
  })

  it('returns no transitions for unsupported statuses', () => {
    expect(getAllowedComplaintTransitions('Unknown')).toEqual([])
  })

  it('does not mutate the supported status definitions', () => {
    expect(Object.isFrozen(COMPLAINT_STATUSES)).toBe(true)
    expect(Object.isFrozen(TERMINAL_COMPLAINT_STATUSES)).toBe(true)
  })

  it('returns deterministic results for identical inputs', () => {
    const input = {
      currentStatus: 'Pending',
      nextStatus: 'In Progress',
      role: 'admin',
    }

    expect(validateComplaintStatusTransition(input)).toEqual(
      validateComplaintStatusTransition(input)
    )
  })
})
