import { validateDateRange } from './dateRange'

const FILTER_KEYS = Object.freeze([
  'department',
  'category',
  'status',
  'ward',
  'dateFrom',
  'dateTo',
])

function cleanValue(value) {
  if (typeof value !== 'string') return ''
  return value.trim().replace(/\s+/g, ' ')
}

/**
 * Normalizes supported complaint filters without mutating the input.
 */
export function normalizeComplaintFilters(filters = {}) {
  if (!filters || typeof filters !== 'object' || Array.isArray(filters)) {
    return {}
  }

  const normalized = {}

  for (const key of FILTER_KEYS) {
    const value = cleanValue(filters[key])
    if (value) normalized[key] = value
  }

  return normalized
}

/**
 * Validates supported complaint filter combinations.
 */
export function validateComplaintFilters(filters = {}) {
  const errors = []

  if (!filters || typeof filters !== 'object' || Array.isArray(filters)) {
    return {
      valid: false,
      errors: [{ field: 'filters', code: 'INVALID_FILTERS' }],
    }
  }

  for (const key of FILTER_KEYS) {
    const value = filters[key]
    if (value !== undefined && value !== null && typeof value !== 'string') {
      errors.push({
        field: key,
        code: 'INVALID_FILTER_TYPE',
        message: `${key} must be a string.`,
      })
    }
  }

  const normalized = normalizeComplaintFilters(filters)
  const dateResult = validateDateRange(
    normalized.dateFrom || '',
    normalized.dateTo || ''
  )

  if (!dateResult.valid) {
    errors.push({
      field: 'dateRange',
      code: 'INVALID_DATE_RANGE',
      message: dateResult.error,
    })
  }

  return { valid: errors.length === 0, errors }
}

/**
 * Serializes supported filters in a fixed order for deterministic URLs.
 * Invalid filter combinations throw a descriptive error.
 */
export function serializeComplaintFilters(filters = {}) {
  const validation = validateComplaintFilters(filters)

  if (!validation.valid) {
    throw new TypeError(
      `Invalid complaint filters: ${validation.errors.map(error => error.message).join('; ')}`
    )
  }

  const normalized = normalizeComplaintFilters(filters)
  const params = new URLSearchParams()

  for (const key of FILTER_KEYS) {
    if (normalized[key]) params.set(key, normalized[key])
  }

  return params.toString()
}

/**
 * Restores supported complaint filters from URL query parameters.
 * Unsupported parameters are ignored.
 */
export function parseComplaintFilters(input = '') {
  let params

  try {
    if (input instanceof URLSearchParams) {
      params = new URLSearchParams(input)
    } else if (typeof input === 'string') {
      const query = input.trim()
      params = new URLSearchParams(
        query.startsWith('?') ? query.slice(1) : query
      )
    } else {
      return {}
    }
  } catch {
    return {}
  }

  const filters = {}

  for (const key of FILTER_KEYS) {
    const value = params.get(key)
    if (value !== null) filters[key] = value
  }

  return normalizeComplaintFilters(filters)
}
