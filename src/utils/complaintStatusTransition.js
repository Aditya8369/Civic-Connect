/**
 * Deterministic complaint status transition validator (#867).
 *
 * This module validates lifecycle transitions without performing persistence
 * or modifying complaint records.
 */

export const COMPLAINT_STATUSES = Object.freeze([
  'Pending',
  'Assigned',
  'In Progress',
  'Pending Verification',
  'Disputed',
  'Reopened',
  'Resolved',
  'Rejected',
  'Merged - Duplicate',
])

export const TERMINAL_COMPLAINT_STATUSES = Object.freeze([
  'Rejected',
  'Merged - Duplicate',
])

const TRANSITIONS = Object.freeze({
  Pending: Object.freeze({
    'In Progress': ['admin'],
  }),

  Assigned: Object.freeze({
    'In Progress': ['admin', 'officer'],
  }),

  'In Progress': Object.freeze({
    'Pending Verification': ['admin', 'officer'],
  }),

  'Pending Verification': Object.freeze({
    Resolved: ['admin'],
    Disputed: ['admin'],
  }),

  Disputed: Object.freeze({
    'In Progress': ['admin'],
    Resolved: ['admin'],
  }),

  Reopened: Object.freeze({
    'In Progress': ['admin'],
  }),

  Resolved: Object.freeze({
    Reopened: ['citizen'],
  }),

  Rejected: Object.freeze({}),
  'Merged - Duplicate': Object.freeze({}),
})

function failure(code, message, fromStatus, toStatus, role) {
  return {
    valid: false,
    fromStatus: fromStatus ?? null,
    toStatus: toStatus ?? null,
    role: role ?? null,
    error: { code, message },
  }
}

/**
 * Validates whether a user can transition a complaint to another status.
 *
 * @param {Object} input
 * @param {string} input.currentStatus
 * @param {string} input.nextStatus
 * @param {string} input.role
 * @returns {Object} Deterministic structured validation result.
 */
export function validateComplaintStatusTransition({
  currentStatus,
  nextStatus,
  role,
} = {}) {
  if (typeof currentStatus !== 'string' || !COMPLAINT_STATUSES.includes(currentStatus)) {
    return failure(
      'INVALID_CURRENT_STATUS',
      'Current complaint status is unsupported.',
      currentStatus,
      nextStatus,
      role
    )
  }

  if (typeof nextStatus !== 'string' || !COMPLAINT_STATUSES.includes(nextStatus)) {
    return failure(
      'INVALID_NEXT_STATUS',
      'Requested complaint status is unsupported.',
      currentStatus,
      nextStatus,
      role
    )
  }

  if (currentStatus === nextStatus) {
    return failure(
      'SAME_STATUS',
      'Complaint is already in the requested status.',
      currentStatus,
      nextStatus,
      role
    )
  }

  if (TERMINAL_COMPLAINT_STATUSES.includes(currentStatus)) {
    return failure(
      'TERMINAL_STATE',
      'Complaint cannot transition from a terminal status.',
      currentStatus,
      nextStatus,
      role
    )
  }

  const permittedRoles = TRANSITIONS[currentStatus]?.[nextStatus]

  if (!permittedRoles) {
    return failure(
      'INVALID_TRANSITION',
      `Transition from "${currentStatus}" to "${nextStatus}" is not supported.`,
      currentStatus,
      nextStatus,
      role
    )
  }

  if (typeof role !== 'string' || !permittedRoles.includes(role)) {
    return failure(
      'UNAUTHORIZED_ROLE',
      'Your role is not authorized to perform this status transition.',
      currentStatus,
      nextStatus,
      role
    )
  }

  return {
    valid: true,
    fromStatus: currentStatus,
    toStatus: nextStatus,
    role,
    error: null,
  }
}

export function getAllowedComplaintTransitions(currentStatus) {
  if (!COMPLAINT_STATUSES.includes(currentStatus)) {
    return []
  }

  return Object.entries(TRANSITIONS[currentStatus] || {}).map(
    ([status, roles]) => ({
      status,
      roles: [...roles],
    })
  )
}
