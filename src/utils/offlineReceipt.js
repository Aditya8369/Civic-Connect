function toValidDate(input) {
  if (input instanceof Date && !Number.isNaN(input.getTime())) {
    return input
  }
  if (typeof input === 'string' || typeof input === 'number') {
    const parsed = new Date(input)
    if (!Number.isNaN(parsed.getTime())) return parsed
  }
  return new Date()
}

export function generateLocalReceiptId(now = new Date()) {
  const safeDate = toValidDate(now)
  const yyyy = safeDate.getFullYear()
  const mm = String(safeDate.getMonth() + 1).padStart(2, '0')
  const dd = String(safeDate.getDate()).padStart(2, '0')
  const rawToken =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 4).toUpperCase()
      : Math.random().toString(16).slice(2, 6).toUpperCase()
  return `OFF-${yyyy}${mm}${dd}-${rawToken}`
}

export function generateDraftId(now = new Date()) {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  const safeDate = toValidDate(now)
  return `draft-${safeDate.getTime()}-${Math.random().toString(16).slice(2)}`
}
