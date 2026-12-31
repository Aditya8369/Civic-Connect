import { describe, expect, it } from 'vitest'
import {
  WorkingHoursConfigError,
  calculateWorkingMinutesBetween,
  projectWorkingDeadline,
} from './workingHoursCalculator'

const config = {
  workingDays: [1, 2, 3, 4, 5],
  openingTime: '09:00',
  closingTime: '18:00',
  holidays: ['2026-01-26'],
}

describe('workingHoursCalculator (Issue #859)', () => {
  it('calculates working minutes within one working day', () => {
    expect(
      calculateWorkingMinutesBetween(
        '2026-02-02T10:00:00Z',
        '2026-02-02T13:00:00Z',
        config
      )
    ).toBe(180)
  })

  it('excludes time outside working hours', () => {
    expect(
      calculateWorkingMinutesBetween(
        '2026-02-02T07:00:00Z',
        '2026-02-02T11:00:00Z',
        config
      )
    ).toBe(120)
  })

  it('excludes weekends', () => {
    expect(
      calculateWorkingMinutesBetween(
        '2026-02-06T17:00:00Z',
        '2026-02-09T10:00:00Z',
        config
      )
    ).toBe(120)
  })

  it('excludes municipal holidays', () => {
    expect(
      calculateWorkingMinutesBetween(
        '2026-01-26T09:00:00Z',
        '2026-01-26T18:00:00Z',
        config
      )
    ).toBe(0)
  })

  it('projects a deadline within the same working day', () => {
    const result = projectWorkingDeadline(
      '2026-02-02T10:00:00Z',
      240,
      config
    )

    expect(result.toISOString()).toBe('2026-02-02T14:00:00.000Z')
  })

  it('projects a deadline across a weekend', () => {
    const result = projectWorkingDeadline(
      '2026-02-06T17:00:00Z',
      120,
      config
    )

    expect(result.toISOString()).toBe('2026-02-09T10:00:00.000Z')
  })

  it('skips holidays when projecting deadlines', () => {
    const result = projectWorkingDeadline(
      '2026-01-23T17:00:00Z',
      120,
      config
    )

    expect(result.toISOString()).toBe('2026-01-27T10:00:00.000Z')
  })

  it('starts at the next working window when called outside working hours', () => {
    const result = projectWorkingDeadline(
      '2026-02-02T19:00:00Z',
      60,
      config
    )

    expect(result.toISOString()).toBe('2026-02-03T10:00:00.000Z')
  })

  it('returns zero when the end timestamp is before the start', () => {
    expect(
      calculateWorkingMinutesBetween(
        '2026-02-03T12:00:00Z',
        '2026-02-02T12:00:00Z',
        config
      )
    ).toBe(0)
  })

  it('throws a structured error for invalid working hours', () => {
    expect(() =>
      calculateWorkingMinutesBetween(
        '2026-02-02T10:00:00Z',
        '2026-02-02T12:00:00Z',
        { ...config, openingTime: '25:00' }
      )
    ).toThrow(WorkingHoursConfigError)

    try {
      calculateWorkingMinutesBetween(
        '2026-02-02T10:00:00Z',
        '2026-02-02T12:00:00Z',
        { ...config, openingTime: '25:00' }
      )
    } catch (error) {
      expect(error.code).toBe('INVALID_TIME')
      expect(error.details.field).toBe('openingTime')
    }
  })

  it('rejects negative deadline targets', () => {
    expect(() =>
      projectWorkingDeadline('2026-02-02T10:00:00Z', -30, config)
    ).toThrow(WorkingHoursConfigError)
  })
})
