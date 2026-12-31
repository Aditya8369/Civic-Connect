/**
 * Turns raw complaints into daily counts per ward and category.
 *
 * Pure: reading from Firestore lives in complaintSource.ts.
 */
import { addDays, datesBetween, type LocalCalendar } from './calendar.js'
import type { AnomalyInput, DailyCount } from './types.js'

/** The categories offered by src/pages/citizen/ReportPage.jsx. */
const KNOWN_CATEGORIES = [
  'Potholes & Road Damage',
  'Streetlight Issues',
  'Water Leakage',
  'Garbage & Sanitation',
  'Noise Pollution',
  'Illegal Construction',
  'Traffic Issues',
  'Other',
]

const CANONICAL_CATEGORIES = new Map(KNOWN_CATEGORIES.map(name => [name.toLowerCase(), name]))

/** The complaint fields that aggregation needs. Values are untrusted. */
export interface ComplaintRecord {
  createdAt?: unknown
  category?: unknown
  wardId?: unknown
  ward?: unknown
  wardName?: unknown
}

export interface ComplaintScan {
  /** Complaints created inside the scan window, newest first. */
  records: readonly ComplaintRecord[]
  /**
   * When the read limit was hit, the creation time of the newest complaint left
   * out. Its day and all earlier days are then only partly known.
   */
  newestUnreadAt: Date | null
  /** When the first complaint in the whole system was created, if there is one. */
  firstComplaintAt: Date | null
}

export interface ScanWindow {
  /** First history day of the oldest target day. */
  startDate: string
  /** The most recent completed day. */
  endDate: string
  /** Completed days to judge, oldest first. */
  targetDates: string[]
}

export interface ComplaintSeries {
  wardId: string
  wardName: string | null
  category: string
  /** One entry for every covered day, including genuine zeros. */
  days: DailyCount[]
}

export interface AggregationResult {
  /** First day with complete data, or null when no day in the window has it. */
  coverageStart: string | null
  coverageEnd: string | null
  truncated: boolean
  series: ComplaintSeries[]
  /** Target days that cannot be judged because their data is incomplete. */
  uncoveredTargetDates: string[]
  countedRecords: number
  skippedRecords: { invalidTimestamp: number; missingWard: number; missingCategory: number }
}

export function computeScanWindow(
  now: Date,
  calendar: LocalCalendar,
  { historyWindowDays, evaluationDays }: { historyWindowDays: number; evaluationDays: number }
): ScanWindow {
  // Today is still filling up, so the newest day that can be judged is yesterday.
  const endDate = addDays(calendar.dateOf(now), -1)
  const firstTarget = addDays(endDate, 1 - evaluationDays)
  return {
    startDate: addDays(firstTarget, -historyWindowDays),
    endDate,
    targetDates: datesBetween(firstTarget, endDate),
  }
}

/** Reads a Firestore Timestamp (or Date) without trusting its shape. */
export function toDate(value: unknown): Date | null {
  try {
    const date = value instanceof Date ? value : (value as { toDate?: () => unknown } | null)?.toDate?.()
    return date instanceof Date && Number.isFinite(date.getTime()) ? date : null
  } catch {
    return null
  }
}

function cleanText(value: unknown): string | null {
  if (typeof value !== 'string') return null
  return value.trim().replace(/\s+/g, ' ') || null
}

/** Uses `ward` for older complaints, and never guesses a ward when both are missing. */
export function normalizeWardId(record: ComplaintRecord): string | null {
  return (cleanText(record.wardId) ?? cleanText(record.ward))?.toUpperCase() ?? null
}

/**
 * Unifies spacing and letter case. Unknown categories stay separate instead of
 * being folded into "Other", which would distort that category's baseline.
 */
export function normalizeCategory(value: unknown): string | null {
  const category = cleanText(value)
  return category && (CANONICAL_CATEGORIES.get(category.toLowerCase()) ?? category.toLowerCase())
}

/** The first day that was recorded and read in full; it can fall after the window. */
function findCoverageStart(scan: ComplaintScan, window: ScanWindow, calendar: LocalCalendar): string | null {
  if (!scan.firstComplaintAt) return null
  // Recording may have begun partway through the first day, so start on the next one.
  const candidates = [window.startDate, addDays(calendar.dateOf(scan.firstComplaintAt), 1)]
  if (scan.newestUnreadAt) candidates.push(addDays(calendar.dateOf(scan.newestUnreadAt), 1))
  return candidates.reduce((latest, date) => (date > latest ? date : latest))
}

interface Group {
  wardId: string
  wardName: string | null
  category: string
  counts: Map<string, number>
}

export function aggregateComplaints(
  scan: ComplaintScan,
  window: ScanWindow,
  calendar: LocalCalendar
): AggregationResult {
  const start = findCoverageStart(scan, window, calendar)
  const coverageStart = start !== null && start <= window.endDate ? start : null
  const coveredDates = coverageStart ? datesBetween(coverageStart, window.endDate) : []
  const covered = new Set(coveredDates)

  const groups = new Map<string, Group>()
  const skippedRecords = { invalidTimestamp: 0, missingWard: 0, missingCategory: 0 }
  let countedRecords = 0

  for (const record of scan.records) {
    const createdAt = toDate(record.createdAt)
    if (!createdAt) {
      skippedRecords.invalidTimestamp += 1
      continue
    }
    const date = calendar.dateOf(createdAt)
    if (!covered.has(date)) continue

    const wardId = normalizeWardId(record)
    if (!wardId) {
      skippedRecords.missingWard += 1
      continue
    }
    const category = normalizeCategory(record.category)
    if (!category) {
      skippedRecords.missingCategory += 1
      continue
    }

    const key = JSON.stringify([wardId, category])
    const group = groups.get(key) ?? { wardId, wardName: null, category, counts: new Map<string, number>() }
    // Records arrive newest first, so the first name found is the current one.
    group.wardName ??= cleanText(record.wardName)
    group.counts.set(date, (group.counts.get(date) ?? 0) + 1)
    groups.set(key, group)
    countedRecords += 1
  }

  const series = [...groups.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([, { counts, ...group }]) => ({
      ...group,
      // A covered day was read in full, so having no complaints is a real zero.
      days: coveredDates.map(date => ({ date, count: counts.get(date) ?? 0 })),
    }))

  return {
    coverageStart,
    coverageEnd: coverageStart ? window.endDate : null,
    truncated: scan.newestUnreadAt !== null,
    series,
    uncoveredTargetDates: window.targetDates.filter(date => !covered.has(date)),
    countedRecords,
    skippedRecords,
  }
}

/** Builds engine inputs for one series, leaving out target days without complete data. */
export function toAnomalyInputs(series: ComplaintSeries, targetDates: readonly string[]): AnomalyInput[] {
  const { wardId, category, days } = series
  return targetDates.flatMap(targetDate => {
    const target = days.find(day => day.date === targetDate)
    if (!target) return []
    return [{
      wardId,
      category,
      targetDate,
      observedCount: target.count,
      history: days.filter(day => day.date < targetDate),
    }]
  })
}
