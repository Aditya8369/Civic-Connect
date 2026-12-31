import { describe, expect, it } from 'vitest'
import {
  getNotificationIdempotencyKey,
  normalizeNotificationReadState,
  deduplicateNotifications,
  reconcileNotificationReadState,
} from './notificationDeduplication'

const notification = (overrides = {}) => ({
  recipientUid: 'citizen-1',
  senderUid: 'admin-1',
  issueId: 'CMP-100',
  type: 'status_update',
  title: 'Status Updated',
  message: 'Complaint is in progress',
  read: false,
  createdAt: '2026-12-31',
  ...overrides,
})

describe('notification deduplication', () => {
  it('generates stable keys for identical notification events', () => {
    expect(getNotificationIdempotencyKey(notification()))
      .toBe(getNotificationIdempotencyKey(notification()))
  })

  it('generates different keys for different events', () => {
    const first = notification()
    const second = notification({ message: 'Complaint resolved' })

    expect(getNotificationIdempotencyKey(first))
      .not.toBe(getNotificationIdempotencyKey(second))
  })

  it('uses an explicit idempotency key when provided', () => {
    expect(
      getNotificationIdempotencyKey(
        notification({ idempotencyKey: 'event-123' })
      )
    ).toBe('explicit:event-123')
  })

  it('returns null when required identifiers are missing', () => {
    expect(
      getNotificationIdempotencyKey({
        title: 'Update',
        message: 'Hello',
      })
    ).toBeNull()
  })

  it('normalizes notification read state', () => {
    expect(
      normalizeNotificationReadState(notification({ read: 'true' })).read
    ).toBe(false)

    expect(
      normalizeNotificationReadState(notification({ readAt: '2026-12-31' })).read
    ).toBe(true)
  })

  it('removes duplicate events while preserving notification metadata', () => {
    const first = notification({ customMetadata: 'preserved' })
    const duplicate = notification()

    const result = deduplicateNotifications([first, duplicate])

    expect(result).toHaveLength(1)
    expect(result[0].customMetadata).toBe('preserved')
    expect(result[0].idempotencyKey).toBeTruthy()
  })

  it('reconciles read state when one duplicate is already read', () => {
    const result = reconcileNotificationReadState([
      notification({ read: false }),
      notification({ read: true }),
    ])

    expect(result).toHaveLength(1)
    expect(result[0].read).toBe(true)
  })

  it('keeps different notification events separate', () => {
    const result = deduplicateNotifications([
      notification(),
      notification({ message: 'Complaint resolved' }),
    ])

    expect(result).toHaveLength(2)
  })

  it('handles malformed records without crashing', () => {
    const result = deduplicateNotifications([
      null,
      undefined,
      'invalid',
      123,
      notification(),
    ])

    expect(result).toHaveLength(1)
  })

  it('preserves records without sufficient identifiers', () => {
    const result = deduplicateNotifications([
      { title: 'Update', read: false },
      { title: 'Update', read: true },
    ])

    expect(result).toHaveLength(2)
  })

  it('does not mutate the original notification records', () => {
    const original = notification()
    const snapshot = { ...original }

    deduplicateNotifications([original])

    expect(original).toEqual(snapshot)
  })

  it('handles invalid collection input safely', () => {
    expect(deduplicateNotifications(null)).toEqual([])
    expect(deduplicateNotifications('invalid')).toEqual([])
    expect(reconcileNotificationReadState(undefined)).toEqual([])
  })
})
