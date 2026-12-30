export const HANDOVER_STATUSES = Object.freeze({
  PENDING: 'pending',
  ACCEPTED: 'accepted',
  REJECTED: 'rejected',
  REASSIGNED: 'reassigned',
})

const MAX_HANDOVER_TEXT_LENGTH = 4000

// eslint-disable-next-line no-control-regex
const UNSAFE_CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g

function normalizeWorkOrderIds(workOrderIds) {
  if (!Array.isArray(workOrderIds)) return []
  const seen = new Set()
  const result = []

  for (const rawId of workOrderIds) {
    if (rawId === null || rawId === undefined) continue
    let normalized = null
    if (typeof rawId === 'string') {
      const trimmed = rawId.trim()
      if (!trimmed) continue
      normalized = trimmed
    } else if (typeof rawId === 'number' && Number.isFinite(rawId)) {
      normalized = rawId
    } else {
      continue
    }

    if (!seen.has(normalized)) {
      seen.add(normalized)
      result.push(normalized)
    }
  }

  return result
}

function sanitizeHandoverText(value) {
  if (typeof value !== 'string') return ''
  return value
    .replace(/\r\n?/g, '\n')
    .replace(UNSAFE_CONTROL_CHARS, '')
    .trim()
}

export function validateHandoverInput(input = {}) {
  if (!input || typeof input !== 'object') {
    return { valid: false, error: 'Handover input must be an object.' }
  }
  if (!input.outgoingOfficerId || typeof input.outgoingOfficerId !== 'string' || !input.outgoingOfficerId.trim()) {
    return { valid: false, error: 'Outgoing officer is required.' }
  }
  if (!input.receivingOfficerId || typeof input.receivingOfficerId !== 'string' || !input.receivingOfficerId.trim()) {
    return { valid: false, error: 'Receiving officer is required.' }
  }
  if (input.outgoingOfficerId.trim() === input.receivingOfficerId.trim()) {
    return { valid: false, error: 'Receiving officer must differ from outgoing officer.' }
  }

  const normalizedIds = normalizeWorkOrderIds(input.workOrderIds)
  if (normalizedIds.length === 0) {
    return { valid: false, error: 'At least one work order must be selected for handover.' }
  }

  const summary = sanitizeHandoverText(input.progressSummary)
  if (!summary) {
    return { valid: false, error: 'A progress summary is required.' }
  }
  if (summary.length > MAX_HANDOVER_TEXT_LENGTH) {
    return {
      valid: false,
      error: `Progress summary must not exceed ${MAX_HANDOVER_TEXT_LENGTH} characters.`,
    }
  }

  const optionalFields = [
    ['pendingResponsibilities', 'Pending responsibilities'],
    ['fieldObservations', 'Field observations'],
    ['pendingApprovals', 'Pending approvals'],
    ['operationalInstructions', 'Operational instructions'],
  ]
  for (const [key, label] of optionalFields) {
    if (input[key] !== undefined && input[key] !== null) {
      const sanitized = sanitizeHandoverText(input[key])
      if (sanitized.length > MAX_HANDOVER_TEXT_LENGTH) {
        return {
          valid: false,
          error: `${label} must not exceed ${MAX_HANDOVER_TEXT_LENGTH} characters.`,
        }
      }
    }
  }

  return { valid: true }
}

export function canTransitionHandover(currentStatus, nextStatus) {
  if (currentStatus !== HANDOVER_STATUSES.PENDING) return false
  return [
    HANDOVER_STATUSES.ACCEPTED,
    HANDOVER_STATUSES.REJECTED,
    HANDOVER_STATUSES.REASSIGNED,
  ].includes(nextStatus)
}

export function buildHandoverRecord(input = {}, nowIso = new Date().toISOString()) {
  return {
    outgoingOfficerId: typeof input.outgoingOfficerId === 'string' ? input.outgoingOfficerId.trim() : '',
    outgoingOfficerName: sanitizeHandoverText(input.outgoingOfficerName),
    receivingOfficerId: typeof input.receivingOfficerId === 'string' ? input.receivingOfficerId.trim() : '',
    receivingOfficerName: sanitizeHandoverText(input.receivingOfficerName),
    workOrderIds: normalizeWorkOrderIds(input.workOrderIds),
    progressSummary: sanitizeHandoverText(input.progressSummary),
    pendingResponsibilities: sanitizeHandoverText(input.pendingResponsibilities),
    fieldObservations: sanitizeHandoverText(input.fieldObservations),
    pendingApprovals: sanitizeHandoverText(input.pendingApprovals),
    operationalInstructions: sanitizeHandoverText(input.operationalInstructions),
    evidenceRefs: Array.isArray(input.evidenceRefs) ? [...input.evidenceRefs] : [],
    status: HANDOVER_STATUSES.PENDING,
    createdAtIso: nowIso,
    version: 1,
  }
}
