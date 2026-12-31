const DAY_MS = 24 * 60 * 60 * 1000
const MINUTE_MS = 60 * 1000

export class WorkingHoursConfigError extends Error {
  constructor(code, message, details = {}) {
    super(message)
    this.name = 'WorkingHoursConfigError'
    this.code = code
    this.details = details
  }
}

function parseTime(value, field) {
  if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) {
    throw new WorkingHoursConfigError(
      'INVALID_TIME',
      `${field} must use HH:MM format`,
      { field, value }
    )
  }

  const [hours, minutes] = value.split(':').map(Number)
  return hours * 60 + minutes
}

function validateConfig(config) {
  if (!config || typeof config !== 'object') {
    throw new WorkingHoursConfigError(
      'INVALID_CONFIG',
      'A working-hours configuration object is required'
    )
  }

  const { workingDays, openingTime, closingTime, holidays = [] } = config

  if (!Array.isArray(workingDays) ||
      workingDays.some(day => !Number.isInteger(day) || day < 0 || day > 6)) {
    throw new WorkingHoursConfigError(
      'INVALID_WORKING_DAYS',
      'workingDays must contain weekday numbers from 0 to 6'
    )
  }

  const openingMinutes = parseTime(openingTime, 'openingTime')
  const closingMinutes = parseTime(closingTime, 'closingTime')

  if (openingMinutes >= closingMinutes) {
    throw new WorkingHoursConfigError(
      'INVALID_WORKING_INTERVAL',
      'closingTime must be later than openingTime'
    )
  }

  if (!Array.isArray(holidays) ||
      holidays.some(day => typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day))) {
    throw new WorkingHoursConfigError(
      'INVALID_HOLIDAYS',
      'holidays must be an array of YYYY-MM-DD strings'
    )
  }

  return {
    workingDays: new Set(workingDays),
    openingMinutes,
    closingMinutes,
    holidays: new Set(holidays),
  }
}

function toTimestamp(value, field) {
  const timestamp = value instanceof Date
    ? value.getTime()
    : typeof value === 'number'
      ? value
      : new Date(value).getTime()

  if (!Number.isFinite(timestamp)) {
    throw new WorkingHoursConfigError(
      'INVALID_TIMESTAMP',
      `${field} must be a valid Date, timestamp, or date string`,
      { field, value }
    )
  }

  return timestamp
}

function dateKey(date) {
  return [
    date.getUTCFullYear(),
    String(date.getUTCMonth() + 1).padStart(2, '0'),
    String(date.getUTCDate()).padStart(2, '0'),
  ].join('-')
}

function getWorkingWindow(dayStart, config) {
  const date = new Date(dayStart)

  if (!config.workingDays.has(date.getUTCDay()) ||
      config.holidays.has(dateKey(date))) {
    return null
  }

  return {
    start: dayStart + config.openingMinutes * MINUTE_MS,
    end: dayStart + config.closingMinutes * MINUTE_MS,
  }
}

export function calculateWorkingMinutesBetween(start, end, options) {
  const config = validateConfig(options)
  const startMs = toTimestamp(start, 'start')
  const endMs = toTimestamp(end, 'end')

  if (endMs <= startMs) return 0

  let totalMs = 0
  let dayStart = new Date(startMs)
  dayStart.setUTCHours(0, 0, 0, 0)

  while (dayStart.getTime() < endMs) {
    const window = getWorkingWindow(dayStart.getTime(), config)

    if (window) {
      const overlapStart = Math.max(startMs, window.start)
      const overlapEnd = Math.min(endMs, window.end)

      if (overlapEnd > overlapStart) {
        totalMs += overlapEnd - overlapStart
      }
    }

    dayStart = new Date(dayStart.getTime() + DAY_MS)
  }

  return totalMs / MINUTE_MS
}

export function projectWorkingDeadline(start, targetWorkingMinutes, options) {
  const config = validateConfig(options)
  const startMs = toTimestamp(start, 'start')

  if (!Number.isFinite(targetWorkingMinutes) || targetWorkingMinutes < 0) {
    throw new WorkingHoursConfigError(
      'INVALID_TARGET_MINUTES',
      'targetWorkingMinutes must be a non-negative finite number',
      { targetWorkingMinutes }
    )
  }

  if (targetWorkingMinutes === 0) return new Date(startMs)

  let remainingMs = targetWorkingMinutes * MINUTE_MS
  let dayStart = new Date(startMs)
  dayStart.setUTCHours(0, 0, 0, 0)

  // Guard against invalid or impractically large projections.
  for (let day = 0; day < 36500; day++) {
    const window = getWorkingWindow(dayStart.getTime(), config)

    if (window) {
      const availableStart = Math.max(startMs, window.start)

      if (availableStart < window.end) {
        const availableMs = window.end - availableStart

        if (remainingMs <= availableMs) {
          return new Date(availableStart + remainingMs)
        }

        remainingMs -= availableMs
      }
    }

    dayStart = new Date(dayStart.getTime() + DAY_MS)
  }

  throw new WorkingHoursConfigError(
    'DEADLINE_OUT_OF_RANGE',
    'Could not project the deadline within the supported date range'
  )
}
