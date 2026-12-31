import { describe, expect, it } from 'vitest'
import { addDays, createLocalCalendar, datesBetween } from './calendar.js'

describe('calendar dates', () => {
  it('adds days across month, year and leap-day boundaries', () => {
    expect(addDays('2026-01-31', 1)).toBe('2026-02-01')
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31')
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29')
    expect(() => addDays('2026-02-30', 1)).toThrow(RangeError)
  })

  it('lists inclusive ranges and returns nothing for a reversed range', () => {
    expect(datesBetween('2026-02-27', '2026-03-01')).toEqual(['2026-02-27', '2026-02-28', '2026-03-01'])
    expect(datesBetween('2026-03-01', '2026-02-27')).toEqual([])
  })
})

describe('createLocalCalendar', () => {
  it('starts the Asia/Kolkata day at 18:30 UTC', () => {
    const calendar = createLocalCalendar('Asia/Kolkata')
    expect(calendar.startOf('2026-03-29').toISOString()).toBe('2026-03-28T18:30:00.000Z')
    expect(calendar.dateOf(new Date('2026-03-28T18:29:59.999Z'))).toBe('2026-03-28')
    expect(calendar.dateOf(new Date('2026-03-28T18:30:00.000Z'))).toBe('2026-03-29')
  })

  it('handles days that are 23 and 25 hours long', () => {
    const calendar = createLocalCalendar('America/New_York')
    const hours = (date: string) =>
      (calendar.startOf(addDays(date, 1)).getTime() - calendar.startOf(date).getTime()) / 3_600_000
    expect(hours('2026-03-07')).toBe(24)
    expect(hours('2026-03-08')).toBe(23)
    expect(hours('2026-11-01')).toBe(25)
  })

  it('rejects unknown timezones and invalid dates', () => {
    expect(() => createLocalCalendar('Mars/Olympus')).toThrow(RangeError)
    expect(() => createLocalCalendar('UTC').startOf('2026-13-01')).toThrow(RangeError)
  })
})
