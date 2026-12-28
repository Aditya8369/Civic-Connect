// Accepts a 10-digit phone number with an optional +91, 91 or 0 prefix,
// ignoring spaces, dashes, dots and brackets.
// Returns it as "+91 XXXXXXXXXX", or null if invalid.

export function normalizePhone(value) {
  if (typeof value !== 'string') return null
  if (!/^[\d\s()+.-]+$/.test(value.trim())) return null

  const digits = value
    .replace(/\D/g, '')
    .replace(/^(91|0)(?=\d{10}$)/, '')

  return /^\d{10}$/.test(digits) ? `+91 ${digits}` : null
}

/**
 * Normalizes national or international phone numbers into strict E.164 format (+<7..15 digits>).
 */
export function normalizePhoneE164(value, { defaultCountryCode = '91' } = {}) {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed || !/^[\d\s()+.-]+$/.test(trimmed)) return null

  const hasPlus = trimmed.startsWith('+')
  const rawDigits = trimmed.replace(/\D/g, '')

  if (hasPlus) {
    if (!/^[1-9]\d{6,14}$/.test(rawDigits)) return null
    return `+${rawDigits}`
  }

  const localDigits = rawDigits.replace(/^0+(?=\d{7,}$)/, '')
  if (/^\d{10}$/.test(localDigits)) {
    const cc = String(defaultCountryCode || '91').replace(/\D/g, '')
    const combined = `${cc}${localDigits}`
    return /^[1-9]\d{6,14}$/.test(combined) ? `+${combined}` : null
  }

  if (/^[1-9]\d{10,14}$/.test(rawDigits)) {
    return `+${rawDigits}`
  }

  return null
}

/**
 * Checks whether a phone string is valid under national-only or international E.164 rules.
 */
export function isValidPhone(value, { allowInternational = true, defaultCountryCode = '91' } = {}) {
  if (!allowInternational) {
    return normalizePhone(value) !== null
  }
  return normalizePhoneE164(value, { defaultCountryCode }) !== null
}

/**
 * Masks a phone number for privacy-safe UI display, revealing only the last 4 digits.
 */
export function maskPhoneForDisplay(value, { maskChar = '•' } = {}) {
  const e164 = normalizePhoneE164(value)
  if (!e164) return ''
  const digits = e164.slice(1)
  if (digits.length <= 4) return maskChar.repeat(digits.length)
  const tail = digits.slice(-4)
  if (digits.startsWith('91') && digits.length === 12) {
    return `+91 ${maskChar.repeat(6)}${tail}`
  }
  const maskedBody = maskChar.repeat(digits.length - 4)
  return `+${maskedBody}${tail}`
}