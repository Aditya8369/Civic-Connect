/** Calendar dates are `YYYY-MM-DD` strings, handled as UTC midnights for arithmetic only. */
const DAY_MS = 86_400_000
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/

/** Parses a strict calendar date into UTC ms; rejects dates such as 2026-02-30. */
export function parseDate(date: unknown): number | null {
  if (typeof date !== 'string' || !DATE_PATTERN.test(date)) return null
  const ms = Date.parse(`${date}T00:00:00.000Z`)
  return Number.isFinite(ms) && formatDate(ms) === date ? ms : null
}

export function formatDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10)
}

export function addDays(date: string, days: number): string {
  const ms = parseDate(date)
  if (ms === null) throw new RangeError(`Invalid calendar date: ${date}`)
  return formatDate(ms + days * DAY_MS)
}

/** Every date from `start` to `end`, both included; empty when start is after end. */
export function datesBetween(start: string, end: string): string[] {
  const dates: string[] = []
  for (let date = start; date <= end; date = addDays(date, 1)) dates.push(date)
  return dates
}

export interface LocalCalendar {
  /** The local calendar date on which an instant falls. */
  dateOf(instant: Date): string
  /** The instant at which a local calendar date begins. */
  startOf(date: string): Date
}

/** Creates a calendar for an IANA timezone; throws RangeError if it is unknown. */
export function createLocalCalendar(timeZone: string): LocalCalendar {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })

  /** The local wall-clock time, expressed as if it were UTC. */
  function wallClockMs(ms: number): number {
    const parts = Object.fromEntries(
      formatter.formatToParts(new Date(ms)).map(({ type, value }) => [type, Number(value)])
    )
    return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second)
  }

  const offsetAt = (ms: number) => wallClockMs(ms) - Math.floor(ms / 1000) * 1000

  return {
    dateOf: instant => formatDate(wallClockMs(instant.getTime())),
    startOf(date) {
      const utcMidnight = parseDate(date)
      if (utcMidnight === null) throw new RangeError(`Invalid calendar date: ${date}`)
      // The second pass corrects the offset when a clock change happens near midnight.
      const estimate = utcMidnight - offsetAt(utcMidnight)
      return new Date(utcMidnight - offsetAt(estimate))
    },
  }
}
