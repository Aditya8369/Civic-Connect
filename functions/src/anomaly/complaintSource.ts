import { Timestamp, type Firestore, type QueryDocumentSnapshot } from 'firebase-admin/firestore'
import {
  aggregateComplaints,
  computeScanWindow,
  toDate,
  type AggregationResult,
  type ComplaintRecord,
  type ComplaintScan,
  type ScanWindow,
} from './aggregation.js'
import { addDays, createLocalCalendar } from './calendar.js'
import { resolveAggregationConfig } from './config.js'
import type { AggregationConfig } from './types.js'

const COMPLAINTS_COLLECTION = 'issues'

/** Leaves out personal data such as descriptions, addresses and reporter IDs. */
const SCANNED_FIELDS = ['createdAt', 'category', 'wardId', 'ward', 'wardName'] as const

/**
 * Reads complaints created in [start, end), newest first, stopping at the limit.
 *
 * Only `createdAt` is filtered and sorted, so Firestore's automatic single-field
 * index is enough. The range matches Timestamps only: complaints whose
 * `createdAt` is missing or another type are never returned.
 */
async function readComplaints(
  db: Firestore,
  start: Date,
  end: Date,
  { pageSize, maxDocuments }: Pick<AggregationConfig, 'pageSize' | 'maxDocuments'>
): Promise<Pick<ComplaintScan, 'records' | 'newestUnreadAt'>> {
  const query = db
    .collection(COMPLAINTS_COLLECTION)
    .where('createdAt', '>=', Timestamp.fromDate(start))
    .where('createdAt', '<', Timestamp.fromDate(end))
    .orderBy('createdAt', 'desc')
    .select(...SCANNED_FIELDS)

  const records: ComplaintRecord[] = []
  let cursor: QueryDocumentSnapshot | undefined

  for (;;) {
    // One document beyond the limit shows whether anything was left unread.
    const limit = Math.min(pageSize, maxDocuments + 1 - records.length)
    const page = await (cursor ? query.startAfter(cursor) : query).limit(limit).get()
    records.push(...page.docs.map(doc => doc.data() as ComplaintRecord))

    if (records.length > maxDocuments) {
      const firstUnread = records.pop()
      // If its time were unreadable, `end` marks every day as incomplete.
      return { records, newestUnreadAt: toDate(firstUnread?.createdAt) ?? end }
    }
    if (page.docs.length < limit) return { records, newestUnreadAt: null }
    cursor = page.docs[page.docs.length - 1]
  }
}

/** The filter skips non-Timestamp values, which would otherwise sort first. */
async function readFirstComplaintDate(db: Firestore): Promise<Date | null> {
  const snapshot = await db
    .collection(COMPLAINTS_COLLECTION)
    .where('createdAt', '>=', Timestamp.fromMillis(0))
    .orderBy('createdAt', 'asc')
    .select('createdAt')
    .limit(1)
    .get()
  return toDate(snapshot.docs[0]?.data().createdAt)
}

export interface ComplaintHistory extends AggregationResult {
  timeZone: string
  window: ScanWindow
}

/** Loads bounded daily complaint counts. Firestore errors are left to the caller. */
export async function loadComplaintHistory(
  db: Firestore,
  { now, historyWindowDays, config: overrides }: {
    now: Date
    historyWindowDays: number
    config?: Partial<AggregationConfig>
  }
): Promise<ComplaintHistory> {
  const config = resolveAggregationConfig(overrides)
  const calendar = createLocalCalendar(config.timeZone)
  const window = computeScanWindow(now, calendar, {
    historyWindowDays,
    evaluationDays: config.evaluationDays,
  })

  const [complaints, firstComplaintAt] = await Promise.all([
    readComplaints(db, calendar.startOf(window.startDate), calendar.startOf(addDays(window.endDate, 1)), config),
    readFirstComplaintDate(db),
  ])

  return {
    timeZone: config.timeZone,
    window,
    ...aggregateComplaints({ ...complaints, firstComplaintAt }, window, calendar),
  }
}
