export const COMPLAINT_EDIT_LIMITS = Object.freeze({
  title: Object.freeze({ min: 3, max: 150 }),
  description: Object.freeze({ min: 10, max: 5000 }),
  address: Object.freeze({ min: 3, max: 500 }),
})

// Disallow NUL and non-printable ASCII control bytes (preserving \t, \n, \r).
// eslint-disable-next-line no-control-regex
const CONTROL_CHAR_REGEX = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/

/**
 * Validates all editable complaint fields and returns a per-field error map.
 */
export function getComplaintEditErrors(input) {
  if (!input || typeof input !== 'object') {
    return {
      title: 'Please enter a complaint title',
      description: 'Please enter a complaint description',
      address: 'Please enter a complaint address',
    }
  }

  const errors = {}
  for (const [field, bounds] of Object.entries(COMPLAINT_EDIT_LIMITS)) {
    const raw = input[field]
    if (typeof raw !== 'string' || !raw.trim()) {
      errors[field] = `Please enter a complaint ${field}`
      continue
    }
    const trimmed = raw.trim()
    if (CONTROL_CHAR_REGEX.test(trimmed)) {
      errors[field] = `Complaint ${field} contains unsupported control characters`
      continue
    }
    if (trimmed.length < bounds.min) {
      errors[field] = `Complaint ${field} must be at least ${bounds.min} characters`
      continue
    }
    if (trimmed.length > bounds.max) {
      errors[field] = `Complaint ${field} cannot exceed ${bounds.max} characters`
    }
  }
  return errors
}

/**
 * Returns the first validation error across editable complaint fields, or null when valid.
 */
export function getComplaintEditError(input) {
  const errors = getComplaintEditErrors(input)
  for (const field of Object.keys(COMPLAINT_EDIT_LIMITS)) {
    if (errors[field]) return errors[field]
  }
  return null
}

/**
 * Computes minimal trimmed dirty-field patch between original and edited complaint objects.
 */
export function getChangedComplaintFields(original = {}, edited = {}) {
  const patch = {}
  const changedFields = []
  const orig = original && typeof original === 'object' ? original : {}
  const next = edited && typeof edited === 'object' ? edited : {}

  for (const field of Object.keys(COMPLAINT_EDIT_LIMITS)) {
    if (!Object.hasOwn(next, field)) continue
    const prevVal = typeof orig[field] === 'string' ? orig[field].trim() : ''
    const nextVal = typeof next[field] === 'string' ? next[field].trim() : ''
    if (prevVal !== nextVal) {
      patch[field] = nextVal
      changedFields.push(field)
    }
  }

  return {
    changed: changedFields.length > 0,
    patch,
    changedFields,
  }
}
