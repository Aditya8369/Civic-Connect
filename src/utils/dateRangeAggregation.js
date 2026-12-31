const DEFAULT_TIMEZONE = 'UTC'

function parseTimestamp(value) {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value
  }

  if (typeof value !== 'string' && typeof value !== 'number') {
    return null
  }

  if (typeof value === 'string' && !value.trim()) {
    return null
  }

  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

function getDateKey(date, formatter) {
  const parts = formatter.formatToParts(date)
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]))

  return `${values.year}-${values.month}-${values.day}`
}

function isValidDateKey(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false
  }

  const date = new Date(`${value}T00:00:00.000Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}

function getDateKeysInRange(startDate, endDate) {
  const keys = []
  const current = new Date(`${startDate}T00:00:00.000Z`)
  const end = new Date(`${endDate}T00:00:00.000Z`)

  while (current <= end) {
    keys.push(current.toISOString().slice(0, 10))
    current.setUTCDate(current.getUTCDate() + 1)
  }

  return keys
}

/**
 * Groups records into daily buckets using the requested timezone.
 *
 * @param {Array<Object>} records
 * @param {Object} options
 * @param {string} options.timezone IANA timezone, e.g. Asia/Kolkata.
 * @param {string} options.timestampField Record field containing the timestamp.
 * @param {string} options.startDate Inclusive YYYY-MM-DD date in the requested timezone.
 * @param {string} options.endDate Inclusive YYYY-MM-DD date in the requested timezone.
 * @param {boolean} options.includeEmptyBuckets Include missing dates in the requested range.
 * @returns {Object} Daily buckets and invalid timestamp count.
 */
export function aggregateRecordsByDay(records = [], options = {}) {
  const {
    timezone = DEFAULT_TIMEZONE,
    timestampField = 'createdAt',
    startDate,
    endDate,
    includeEmptyBuckets = false,
  } = options

  if (!Array.isArray(records)) {
    throw new TypeError('Records must be an array.')
  }

  if (
    (startDate !== undefined && !isValidDateKey(startDate)) ||
    (endDate !== undefined && !isValidDateKey(endDate))
  ) {
    throw new RangeError('Date range values must use valid YYYY-MM-DD dates.')
  }

  if (startDate && endDate && startDate > endDate) {
    throw new RangeError('startDate must not be after endDate.')
  }

  let formatter

  try {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
  } catch {
    throw new RangeError(`Invalid timezone: ${timezone}`)
  }

  const grouped = new Map()
  let invalidTimestampCount = 0

  for (const record of records) {
    const timestamp = parseTimestamp(record?.[timestampField])

    if (!timestamp) {
      invalidTimestampCount += 1
      continue
    }

    const dateKey = getDateKey(timestamp, formatter)

    if (startDate && dateKey < startDate) continue
    if (endDate && dateKey > endDate) continue

    if (!grouped.has(dateKey)) {
      grouped.set(dateKey, [])
    }

    grouped.get(dateKey).push(record)
  }

  let dateKeys

  if (includeEmptyBuckets && startDate && endDate) {
    dateKeys = getDateKeysInRange(startDate, endDate)
  } else {
    dateKeys = [...grouped.keys()].sort()
  }

  const buckets = dateKeys.map((date) => ({
    date,
    count: grouped.get(date)?.length ?? 0,
    records: grouped.get(date) ?? [],
  }))

  return {
    buckets,
    totalRecords: buckets.reduce((total, bucket) => total + bucket.count, 0),
    invalidTimestampCount,
    timezone,
  }
}
