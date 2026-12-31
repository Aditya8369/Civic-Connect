import { describe, it, expect } from 'vitest'
import {
  normalizeComplaintFilters,
  validateComplaintFilters,
  serializeComplaintFilters,
  parseComplaintFilters,
} from './complaintQuery'

describe('complaintQuery (#862)', () => {
  it('normalizes whitespace and excludes empty filters', () => {
    expect(normalizeComplaintFilters({
      department: '  Water   Supply ',
      category: '   ',
      status: ' Pending ',
      ward: '',
    })).toEqual({
      department: 'Water Supply',
      status: 'Pending',
    })
  })

  it('does not mutate the caller-provided filters', () => {
    const filters = {
      department: '  Water  ',
      status: ' Pending ',
    }
    const original = { ...filters }

    normalizeComplaintFilters(filters)

    expect(filters).toEqual(original)
  })

  it('serializes filters in deterministic order', () => {
    const first = {
      status: 'Pending',
      department: 'Water',
      ward: '4',
      category: 'Water Leakage',
    }
    const second = {
      category: 'Water Leakage',
      ward: '4',
      department: 'Water',
      status: 'Pending',
    }

    expect(serializeComplaintFilters(first)).toBe(
      serializeComplaintFilters(second)
    )
  })

  it('excludes empty filters from serialized parameters', () => {
    expect(serializeComplaintFilters({
      department: ' ',
      status: 'Pending',
      ward: '',
    })).toBe('status=Pending')
  })

  it('rejects invalid date ranges', () => {
    expect(validateComplaintFilters({
      dateFrom: '2026-12-20',
      dateTo: '2026-12-01',
    }).valid).toBe(false)

    expect(() => serializeComplaintFilters({
      dateFrom: '2026-02-31',
    })).toThrow(TypeError)
  })

  it('rejects non-string filter values', () => {
    const result = validateComplaintFilters({
      department: 123,
      ward: ['1', '2'],
    })

    expect(result.valid).toBe(false)
    expect(result.errors).toHaveLength(2)
  })

  it('restores supported filters from URL parameters', () => {
    expect(parseComplaintFilters(
      '?department=Water&status=Pending&ward=4&unknown=value'
    )).toEqual({
      department: 'Water',
      status: 'Pending',
      ward: '4',
    })
  })

  it('restores date filters correctly', () => {
    expect(parseComplaintFilters(
      '?dateFrom=2026-12-01&dateTo=2026-12-20'
    )).toEqual({
      dateFrom: '2026-12-01',
      dateTo: '2026-12-20',
    })
  })

  it('supports URLSearchParams input', () => {
    const params = new URLSearchParams('department=Roads&status=Open')

    expect(parseComplaintFilters(params)).toEqual({
      department: 'Roads',
      status: 'Open',
    })
  })

  it('returns empty filters for unsupported input', () => {
    expect(parseComplaintFilters(null)).toEqual({})
    expect(parseComplaintFilters(123)).toEqual({})
    expect(parseComplaintFilters('')).toEqual({})
  })

  it('round-trips equivalent filters consistently', () => {
    const filters = {
      department: ' Water ',
      category: ' Water Leakage ',
      status: ' Pending ',
      ward: ' 4 ',
      dateFrom: '2026-12-01',
      dateTo: '2026-12-20',
    }

    const restored = parseComplaintFilters(
      serializeComplaintFilters(filters)
    )

    expect(restored).toEqual(normalizeComplaintFilters(filters))
  })
})
