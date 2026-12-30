import { doc, runTransaction } from 'firebase/firestore'
import { db } from './services'

const COUNTER_PATH = 'counters/issueCounter'
const COMPLAINT_ID_REGEX = /^CMP-(\d{4})-(\d{4,})$/

export function getCounterPath({ yearScoped = false, year = new Date().getFullYear() } = {}) {
  return yearScoped ? `${COUNTER_PATH}_${year}` : COUNTER_PATH
}

function formatId(num, year = new Date().getFullYear()) {
  const safeNum = Number.isSafeInteger(num) && num > 0 ? num : 1
  return `CMP-${year}-${String(safeNum).padStart(4, '0')}`
}

/**
 * Parses a canonical complaint tracking ID (e.g. `CMP-2026-0042`) into `{ year, sequence }`.
 */
export function parseComplaintId(id) {
  if (typeof id !== 'string') return null
  const match = COMPLAINT_ID_REGEX.exec(id.trim())
  if (!match) return null
  const year = Number(match[1])
  const sequence = Number(match[2])
  if (!Number.isSafeInteger(year) || !Number.isSafeInteger(sequence) || sequence < 1) {
    return null
  }
  return { year, sequence }
}

export function isValidComplaintId(id) {
  return parseComplaintId(id) !== null
}

export async function allocateComplaintId(transaction, customDb = db, options = {}) {
  const year = Number.isSafeInteger(options?.year) ? options.year : new Date().getFullYear()
  const path = getCounterPath({ yearScoped: Boolean(options?.yearScoped), year })
  const ref = doc(customDb, path)
  const snap = await transaction.get(ref)
  let nextNum = 1
  if (snap.exists()) {
    const raw = snap.data()?.lastNumber
    if (Number.isSafeInteger(raw) && raw >= 0) {
      nextNum = raw + 1
    }
  }
  transaction.set(ref, { lastNumber: nextNum }, { merge: true })
  return formatId(nextNum, year)
}

export async function generateComplaintId(customDb = db, options = {}) {
  return runTransaction(customDb, (transaction) => allocateComplaintId(transaction, customDb, options))
}

// The complaint and counter share one read set and commit. A competing backfill
// retries against the winning complaint ID instead of allocating another one.
export async function ensureComplaintId(issueId, customDb = db, options = {}) {
  const issueRef = doc(customDb, 'issues', issueId)
  return runTransaction(customDb, async transaction => {
    const issue = await transaction.get(issueRef)
    if (!issue.exists()) throw new Error('Complaint no longer exists')
    if (issue.data().complaintId) return issue.data().complaintId
    const complaintId = await allocateComplaintId(transaction, customDb, options)
    transaction.update(issueRef, { complaintId })
    return complaintId
  })
}

export function getDisplayId(complaint) {
  if (complaint?.complaintId) return complaint.complaintId
  return `CMP-${new Date().getFullYear()}-XXXX`
}
