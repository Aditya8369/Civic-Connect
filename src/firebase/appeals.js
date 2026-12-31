import { doc, serverTimestamp, writeBatch } from 'firebase/firestore'
import { db } from './services'
import { addNotificationToBatch } from './notifications'
import { getSlaHoursForCategory } from '@/config/slaRules'

function toMillis(ts) {
  if (!ts) return null
  if (typeof ts?.toDate === 'function') return ts.toDate().getTime()
  if (ts instanceof Date) return ts.getTime()
  if (typeof ts?.seconds === 'number') return ts.seconds * 1000
  const parsed = new Date(ts).getTime()
  return Number.isNaN(parsed) ? null : parsed
}

/**
 * Returns true when a complaint is Rejected or its SLA breach exceeds 2x target hours.
 */
export function isEligibleForOmbudsmanAppeal(complaint, nowMs = Date.now()) {
  if (!complaint) return false
  const status = String(complaint.status || '').toLowerCase()
  if (status === 'rejected') return true
  if (status === 'resolved' || status === 'merged - duplicate') return false

  const targetHours = getSlaHoursForCategory(complaint.category, complaint.department)
  let deadlineMs = toMillis(complaint.effectiveSlaDeadline) || toMillis(complaint.slaDeadline)
  if (!deadlineMs) {
    const createdMs = toMillis(complaint.createdAt)
    if (!createdMs) return false
    deadlineMs = createdMs + targetHours * 3600000
  }

  const breachMs = nowMs - deadlineMs
  return breachMs > targetHours * 2 * 3600000
}

/**
 * Files a citizen Ombudsman appeal on an issue and dispatches an `sla_appeal` notification.
 */
export async function submitOmbudsmanAppeal({
  issueId,
  ticketId,
  reason,
  citizenUid,
  customDb = db,
}) {
  if (!issueId) throw new Error('Missing issueId for Ombudsman appeal')
  const trimmedReason = String(reason || '').trim()
  if (!trimmedReason) throw new Error('Please provide a reason for your appeal')

  const batch = writeBatch(customDb)
  const issueRef = doc(customDb, 'issues', issueId)

  batch.update(issueRef, {
    appeal: {
      status: 'Pending',
      reason: trimmedReason,
      submittedAt: serverTimestamp(),
      reviewedBy: null,
      ombudsmanNotes: '',
    },
    updatedAt: serverTimestamp(),
  })

  addNotificationToBatch(
    batch,
    {
      recipientRole: 'admin',
      senderUid: citizenUid || 'anonymous',
      issueId,
      type: 'sla_appeal',
      title: 'Ombudsman Appeal Filed',
      message: `Ticket ${ticketId || issueId} has been escalated for Ombudsman review.`,
      priority: 'high',
    },
    customDb
  )

  await batch.commit()
}

/**
 * Reviews an Ombudsman appeal ('Upheld' | 'Dismissed') and optionally overrides a rejection.
 */
export async function reviewOmbudsmanAppeal({
  issueId,
  decision,
  ombudsmanNotes = '',
  reviewerUid,
  overrideStatus = 'In Progress',
  customDb = db,
}) {
  if (!issueId) throw new Error('Missing issueId')
  if (decision !== 'Upheld' && decision !== 'Dismissed') {
    throw new Error('Decision must be Upheld or Dismissed')
  }

  const batch = writeBatch(customDb)
  const issueRef = doc(customDb, 'issues', issueId)

  const updates = {
    'appeal.status': decision,
    'appeal.reviewedBy': reviewerUid || null,
    'appeal.ombudsmanNotes': String(ombudsmanNotes || '').trim(),
    'appeal.reviewedAt': serverTimestamp(),
    updatedAt: serverTimestamp(),
  }

  if (decision === 'Upheld') {
    updates.status = overrideStatus
    updates.isEscalated = true
  }

  batch.update(issueRef, updates)
  await batch.commit()
}
