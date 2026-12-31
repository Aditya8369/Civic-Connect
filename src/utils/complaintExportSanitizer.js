const FORBIDDEN_KEYS = new Set(['__proto__', 'prototype', 'constructor'])

function isPlainObject(value) {
  if (value === null || typeof value !== 'object') return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function cloneValue(value) {
  if (Array.isArray(value)) return value.map(cloneValue)

  if (isPlainObject(value)) {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => !FORBIDDEN_KEYS.has(key))
        .map(([key, nested]) => [key, cloneValue(nested)])
    )
  }

  return value
}

function getPathValue(source, path) {
  return path.split('.').reduce((current, key) => {
    if (
      current === null ||
      typeof current !== 'object' ||
      FORBIDDEN_KEYS.has(key)
    ) {
      return undefined
    }

    return current[key]
  }, source)
}

function setPathValue(target, path, value) {
  const keys = path.split('.')

  if (keys.some((key) => !key || FORBIDDEN_KEYS.has(key))) return

  let current = target

  for (const key of keys.slice(0, -1)) {
    if (!isPlainObject(current[key])) current[key] = {}
    current = current[key]
  }

  current[keys[keys.length - 1]] = value
}

/**
 * Creates an export-safe complaint object without mutating its source.
 *
 * fields: selected top-level or dotted field paths.
 * sensitiveFields: field paths whose values must be redacted.
 * redactSensitive: enables or disables redaction.
 * redactionValue: replacement for sensitive values.
 */
export function sanitizeComplaintForExport(
  complaint,
  {
    fields,
    sensitiveFields = [],
    redactSensitive = true,
    redactionValue = '[REDACTED]',
  } = {}
) {
  if (!isPlainObject(complaint)) return {}

  const selectedFields = Array.isArray(fields)
    ? fields
    : Object.keys(complaint)

  const result = {}

  for (const field of selectedFields) {
    if (typeof field !== 'string' || !field.trim()) continue

    const value = getPathValue(complaint, field)

    if (value === undefined) continue

    setPathValue(result, field, cloneValue(value))
  }

  if (redactSensitive && Array.isArray(sensitiveFields)) {
    for (const field of sensitiveFields) {
      if (typeof field !== 'string' || !field.trim()) continue

      if (getPathValue(result, field) !== undefined) {
        setPathValue(result, field, redactionValue)
      }
    }
  }

  return result
}
