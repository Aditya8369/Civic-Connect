import { describe, expect, it } from 'vitest'
import {
  isValidPhone,
  maskPhoneForDisplay,
  normalizePhone,
  normalizePhoneE164,
} from './phone'

describe('normalizePhone', () => {
  it.each([
    '9876543210',
    '+91 9876543210',
    '91-9876543210',
    '09876543210',
    '98765 43210',
    '98765-43210',
    '(98765) 43210',
    '98765.43210',
  ])('normalizes valid number: %s', phone => {
    expect(normalizePhone(phone)).toBe('+91 9876543210')
  })

  it.each([
    '',
    '   ',
    '987654321',
    '98765432101',
    '+1 9876543210',
    '98765abc210',
    '98765/43210',
    null,
    undefined,
    9876543210,
  ])('rejects invalid phone number: %s', phone => {
    expect(normalizePhone(phone)).toBeNull()
  })
})


describe('normalizePhoneE164, isValidPhone & maskPhoneForDisplay (#795)', () => {
  it('normalizes valid national and international E.164 numbers', () => {
    expect(normalizePhoneE164('9876543210')).toBe('+919876543210')
    expect(normalizePhoneE164('+1 (415) 555-0199')).toBe('+14155550199')
    expect(normalizePhoneE164('+44 7700 900077')).toBe('+447700900077')
    expect(normalizePhoneE164('+0123456789')).toBeNull()
    expect(normalizePhoneE164('+12345')).toBeNull()
  })

  it('validates phone numbers in international and strict-national modes', () => {
    expect(isValidPhone('+1 415 555 0199')).toBe(true)
    expect(isValidPhone('+1 415 555 0199', { allowInternational: false })).toBe(false)
    expect(isValidPhone('9876543210', { allowInternational: false })).toBe(true)
  })

  it('masks all digits except the last 4 for privacy-safe UI display', () => {
    expect(maskPhoneForDisplay('+91 98765 43210')).toBe('+91 ••••••3210')
    expect(maskPhoneForDisplay('+1 415 555 0199')).toBe('+•••••••0199')
    expect(maskPhoneForDisplay('invalid')).toBe('')
  })
})
