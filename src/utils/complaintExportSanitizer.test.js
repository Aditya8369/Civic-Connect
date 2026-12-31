import { describe, it, expect } from 'vitest'
import { sanitizeComplaintForExport } from './complaintExportSanitizer'

describe('sanitizeComplaintForExport', () => {
  const record = {
    id: 'CMP-101',
    title: 'Broken road',
    status: 'Pending',
    citizen: {
      name: 'Priya',
      email: 'priya@example.com',
      contact: {
        phone: '9876543210',
      },
    },
    location: {
      ward: 'WARD-04',
      city: 'Jaipur',
    },
  }

  it('projects only the selected fields', () => {
    const result = sanitizeComplaintForExport(record, {
      fields: ['id', 'title', 'location.ward'],
    })

    expect(result).toEqual({
      id: 'CMP-101',
      title: 'Broken road',
      location: {
        ward: 'WARD-04',
      },
    })
  })

  it('redacts configured sensitive fields', () => {
    const result = sanitizeComplaintForExport(record, {
      sensitiveFields: ['citizen.email', 'citizen.contact.phone'],
    })

    expect(result.citizen.email).toBe('[REDACTED]')
    expect(result.citizen.contact.phone).toBe('[REDACTED]')
    expect(result.citizen.name).toBe('Priya')
  })

  it('supports custom redaction values', () => {
    const result = sanitizeComplaintForExport(record, {
      fields: ['citizen.email'],
      sensitiveFields: ['citizen.email'],
      redactionValue: 'HIDDEN',
    })

    expect(result).toEqual({
      citizen: {
        email: 'HIDDEN',
      },
    })
  })

  it('can disable redaction while preserving selected fields', () => {
    const result = sanitizeComplaintForExport(record, {
      fields: ['citizen.email'],
      sensitiveFields: ['citizen.email'],
      redactSensitive: false,
    })

    expect(result.citizen.email).toBe('priya@example.com')
  })

  it('handles missing fields and nested paths safely', () => {
    const result = sanitizeComplaintForExport(record, {
      fields: ['id', 'citizen.missing', 'unknown.field'],
      sensitiveFields: ['citizen.missing'],
    })

    expect(result).toEqual({ id: 'CMP-101' })
  })

  it('does not mutate the original complaint', () => {
    const original = structuredClone(record)

    sanitizeComplaintForExport(record, {
      fields: ['id', 'citizen.email'],
      sensitiveFields: ['citizen.email'],
    })

    expect(record).toEqual(original)
  })

  it('returns independent nested objects', () => {
    const result = sanitizeComplaintForExport(record)

    result.citizen.name = 'Changed'

    expect(record.citizen.name).toBe('Priya')
  })

  it('handles invalid complaint records', () => {
    expect(sanitizeComplaintForExport(null)).toEqual({})
    expect(sanitizeComplaintForExport(undefined)).toEqual({})
    expect(sanitizeComplaintForExport([])).toEqual({})
    expect(sanitizeComplaintForExport('invalid')).toEqual({})
  })

  it('handles arrays and missing configuration', () => {
    const result = sanitizeComplaintForExport({
      id: 'CMP-102',
      attachments: [{ name: 'photo.jpg' }],
    })

    expect(result.attachments).toEqual([{ name: 'photo.jpg' }])
    expect(result).not.toBeUndefined()
  })

  it('ignores unsafe prototype-related field paths', () => {
    const result = sanitizeComplaintForExport(record, {
      fields: ['__proto__.polluted', 'constructor.prototype.polluted', 'id'],
    })

    expect(result).toEqual({ id: 'CMP-101' })
    expect({}.polluted).toBeUndefined()
  })
})
