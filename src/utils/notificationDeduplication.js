const clean = (value) =>
  typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : ''

export function getNotificationIdempotencyKey(notification) {
  if (!notification || typeof notification !== 'object' || Array.isArray(notification)) {
    return null
  }

  const explicitKey = clean(notification.idempotencyKey)
  if (explicitKey) return `explicit:${explicitKey}`

  const recipientUid = clean(notification.recipientUid)
  const type = clean(notification.type)
  const eventId = clean(notification.eventId)
  const issueId = clean(notification.issueId)

  if (!recipientUid || !type || (!eventId && !issueId)) {
    return null
  }

  return `notification:${JSON.stringify([
    recipientUid,
    eventId || issueId,
    type,
    clean(notification.senderUid),
    clean(notification.title),
    clean(notification.message),
  ])}`
}

export function normalizeNotificationReadState(notification) {
  if (!notification || typeof notification !== 'object' || Array.isArray(notification)) {
    return null
  }

  return {
    ...notification,
    read: notification.read === true || Boolean(notification.readAt),
  }
}

export function deduplicateNotifications(notifications = []) {
  if (!Array.isArray(notifications)) return []

  const result = []
  const positions = new Map()

  for (const record of notifications) {
    const normalized = normalizeNotificationReadState(record)
    if (!normalized) continue

    const key = getNotificationIdempotencyKey(normalized)

    // Preserve records that lack enough information for safe deduplication.
    if (!key) {
      result.push(normalized)
      continue
    }

    if (!positions.has(key)) {
      positions.set(key, result.length)
      result.push({
        ...normalized,
        idempotencyKey: key,
      })
      continue
    }

    const index = positions.get(key)
    const existing = result[index]

    result[index] = {
      ...existing,
      read: existing.read || normalized.read,
    }
  }

  return result
}

export function reconcileNotificationReadState(notifications = []) {
  return deduplicateNotifications(notifications)
}
