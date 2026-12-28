import { parseTimestamp } from '@/utils/sla'

/** Parses a YYYY-MM-DD value from <input type="date"> as local time, rejecting calendar overflows. */
export function parseDateInput(value, { endOfDay = false } = {}) {
  if (typeof value !== 'string') return null
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim())
  if (!match) return null
  const [, y, m, d] = match.map(Number)
  if (m < 1 || m > 12 || d < 1 || d > 31) return null
  const date = endOfDay ? new Date(y, m - 1, d, 23, 59, 59, 999) : new Date(y, m - 1, d, 0, 0, 0, 0)
  if (
    Number.isNaN(date.getTime()) ||
    date.getFullYear() !== y ||
    date.getMonth() !== m - 1 ||
    date.getDate() !== d
  ) {
    return null
  }
  return date
}

/** Validates optional from/to date inputs and detects inverted bounds (from > to). */
export function validateDateRange(dateFrom, dateTo) {
  const hasFrom = typeof dateFrom === 'string' && dateFrom.trim() !== ''
  const hasTo = typeof dateTo === 'string' && dateTo.trim() !== ''
  const from = hasFrom ? parseDateInput(dateFrom) : null
  const to = hasTo ? parseDateInput(dateTo, { endOfDay: true }) : null

  if (hasFrom && !from) {
    return { valid: false, error: 'Invalid start date.', from: null, to, isInverted: false }
  }
  if (hasTo && !to) {
    return { valid: false, error: 'Invalid end date.', from, to: null, isInverted: false }
  }
  if (from && to && from.getTime() > to.getTime()) {
    return { valid: false, error: 'Start date cannot be after end date.', from, to, isInverted: true }
  }
  return { valid: true, error: null, from, to, isInverted: false }
}

function formatLocalYmd(date) {
  const pad = (n) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** Builds deterministic local-day YYYY-MM-DD bounds for common filter presets. */
export function buildDateRangePreset(preset, now = new Date()) {
  const ref = now instanceof Date && !Number.isNaN(now.getTime()) ? new Date(now) : new Date()
  const end = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate())
  let start = new Date(end)

  if (preset === '7d') {
    start.setDate(start.getDate() - 6)
  } else if (preset === '30d') {
    start.setDate(start.getDate() - 29)
  } else if (preset === 'month') {
    start = new Date(end.getFullYear(), end.getMonth(), 1)
  } else if (preset !== 'today') {
    return { dateFrom: '', dateTo: '' }
  }

  return { dateFrom: formatLocalYmd(start), dateTo: formatLocalYmd(end) }
}

/** True when the complaint was created inside the (inclusive) from/to day range. Empty bounds are open. */
export function matchesDateRange(complaint, dateFrom, dateTo) {
  const { valid, from, to } = validateDateRange(dateFrom, dateTo)
  if (!valid) return false
  if (!from && !to) return true
  const createdMs = parseTimestamp(complaint?.createdAt)
  if (createdMs === null) return false
  if (from && createdMs < from.getTime()) return false
  if (to && createdMs > to.getTime()) return false
  return true
}
