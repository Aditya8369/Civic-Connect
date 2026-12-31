import {
  arrayUnion,
  collection,
  doc,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore'
import { db } from './services'
import { buildComplaintEvent } from './complaintEvents'

export const TASKFORCE_DEPARTMENTS = Object.freeze([
  'Water',
  'Roads',
  'Electricity',
  'Sanitation',
  'Public Safety',
])

export function areAllSubTicketsResolved(complaint) {
  const subs = Array.isArray(complaint?.subTickets) ? complaint.subTickets : []
  if (subs.length === 0) return true
  return subs.every((s) => String(s?.status || '').toLowerCase() === 'resolved')
}

/**
 * Splits a parent complaint into linked department sub-tickets using a Firestore `writeBatch`.
 */
export async function splitIntoDepartmentSubTickets(
  { parentComplaint, departments = [], actorUid = null },
  customDb = db
) {
  if (!parentComplaint?.id) throw new Error('parentComplaint is required')
  const uniqueDepts = Array.from(
    new Set((Array.isArray(departments) ? departments : []).map((d) => String(d).trim()).filter(Boolean))
  )
  if (uniqueDepts.length === 0) {
    throw new Error('Select at least one department to split sub-tickets.')
  }

  const batch = writeBatch(customDb)
  const now = serverTimestamp()
  const parentRef = doc(customDb, 'issues', parentComplaint.id)
  const parentDisplayId = parentComplaint.complaintId || parentComplaint.id
  const createdEntries = []

  for (const dept of uniqueDepts) {
    const subRef = doc(collection(customDb, 'issues'))
    const subDisplayId = `${parentDisplayId}-${dept.slice(0, 3).toUpperCase()}`

    batch.set(subRef, {
      complaintId: subDisplayId,
      parentTicketId: parentComplaint.id,
      parentDisplayId,
      title: `[${dept}] ${parentComplaint.title || 'Joint Taskforce Sub-Ticket'}`,
      description: parentComplaint.description || '',
      category: parentComplaint.category || 'Other',
      department: dept,
      address: parentComplaint.address || '',
      latitude: parentComplaint.latitude ?? null,
      longitude: parentComplaint.longitude ?? null,
      wardId: parentComplaint.wardId || parentComplaint.ward || null,
      ward: parentComplaint.wardId || parentComplaint.ward || null,
      status: 'Pending',
      priority: parentComplaint.priority || 'High',
      severity: parentComplaint.severity || 'High',
      reportedBy: parentComplaint.reportedBy || actorUid || 'system',
      assignedOfficerId: '',
      subTickets: [],
      upvotesCount: 0,
      upvoterUids: [],
      mergedTicketIds: [],
      createdAt: now,
      updatedAt: now,
    })

    createdEntries.push({
      subTicketId: subRef.id,
      complaintId: subDisplayId,
      department: dept,
      status: 'Pending',
      assignedOfficerId: '',
    })
  }

  batch.update(parentRef, {
    subTickets: arrayUnion(...createdEntries),
    updatedAt: now,
  })

  const eventRef = doc(collection(customDb, `issues/${parentComplaint.id}/events`))
  batch.set(
    eventRef,
    buildComplaintEvent({
      actorUid: actorUid || 'admin',
      action: 'Split into multi-department sub-tickets',
      previousStatus: parentComplaint.status || 'Pending',
      newStatus: parentComplaint.status || 'Pending',
      remarks: `Created ${createdEntries.length} sub-ticket(s) for: ${uniqueDepts.join(', ')}`,
    })
  )

  await batch.commit()
  return { success: true, subTickets: createdEntries }
}
