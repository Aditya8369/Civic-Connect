const getTimestampValue = (value) => {
  if (value instanceof Date) {
    return value.getTime()
  }

  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null
  }

  if (typeof value === 'string') {
    const parsed = Date.parse(value)
    return Number.isFinite(parsed) ? parsed : null
  }

  if (value && typeof value.toMillis === 'function') {
    const parsed = value.toMillis()
    return Number.isFinite(parsed) ? parsed : null
  }

  if (value && typeof value.toDate === 'function') {
    return getTimestampValue(value.toDate())
  }

  return null
}

export function normalizeTimelineTimestamp(value) {
  return getTimestampValue(value)
}

export function sortAndDeduplicateTimelineEvents(events = []) {
  if (!Array.isArray(events)) return []

  const seenIds = new Set()

  const normalized = events.map((event, index) => {
    const id = event?.id ?? event?.eventId ?? null
    const timestamp = getTimestampValue(
      event?.timestamp ?? event?.createdAt ?? event?.updatedAt
    )

    return { event, index, id, timestamp }
  }).filter(({ event, id }) => {
    if (!event || typeof event !== 'object') return false

    if (id !== null && id !== undefined && id !== '') {
      const key = String(id)

      if (seenIds.has(key)) return false

      seenIds.add(key)
    }

    return true
  })

  normalized.sort((a, b) => {
    if (a.timestamp === null && b.timestamp !== null) return 1
    if (a.timestamp !== null && b.timestamp === null) return -1

    if (a.timestamp !== null && b.timestamp !== null) {
      const difference = a.timestamp - b.timestamp
      if (difference !== 0) return difference
    }

    const aId = String(a.id ?? '')
    const bId = String(b.id ?? '')

    return aId.localeCompare(bId) || a.index - b.index
  })

  return normalized.map(({ event }) => event)
}
