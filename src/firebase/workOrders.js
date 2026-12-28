import {
  collection,
  doc,
  getDoc,
  updateDoc,
  onSnapshot,
  query,
  where,
  orderBy,
  limit,
  runTransaction,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore'
import { db } from './services'
import { stageChainedComplaintEvent } from './complaintEvents'
import { submitResolutionForVerification } from './complaintLifecycle'
import { addNotificationToBatch } from './notifications'
import { MAX_WORK_ORDER_TICKETS } from '@/utils/workOrderClustering'

export const DEFAULT_WORK_ORDER_LIMIT = 50
export const DISPATCHABLE_ISSUE_STATUSES = Object.freeze(['Pending', 'Reopened'])

export const WORK_ORDER_STATUSES = Object.freeze([
  'Draft',
  'Dispatched',
  'In Progress',
  'Completed',
])

export const FIELD_PROGRESS_STATES = Object.freeze([
  'En Route',
  'On-Site',
  'Work In Progress',
])

function normalizeTicketIds(ticketIds) {
  if (!Array.isArray(ticketIds)) return []
  return [...new Set(ticketIds.map((id) => String(id || '').trim()).filter(Boolean))]
}

const activeCount = (officer) => officer.activeComplaints ?? officer.activeCount ?? 0

/**
 * Atomically creates and optionally dispatches a Work Order document in Firestore `workOrders`.
 * When `assignedCrewId` and `ticketIds` are supplied, every ticket is validated inside a
 * single Firestore transaction before any write occurs, preventing partial dispatch state.
 * Audit events (`issues/{issueId}/events`), officer workload and officer/citizen notifications are
 * committed atomically. The crew must be able to work on every ticket under the Firestore rules.
 */
export async function createWorkOrder(workOrderData = {}, actorUid = null, customDb = db) {
  const uniqueTicketIds = normalizeTicketIds(workOrderData.ticketIds)
  const assignedCrewId = String(workOrderData.assignedCrewId || '').trim()
  const shouldDispatch = Boolean(assignedCrewId && uniqueTicketIds.length > 0)

  const payload = {
    wardId: workOrderData.wardId || 'WARD-01',
    wardName: workOrderData.wardName || workOrderData.wardId || 'Ward',
    department: workOrderData.department || 'General Municipal Operations',
    assignedCrewId,
    assignedCrewName: workOrderData.assignedCrewName || '',
    ticketIds: uniqueTicketIds,
    stops: Array.isArray(workOrderData.stops) ? workOrderData.stops : [],
    status: assignedCrewId ? 'Dispatched' : (workOrderData.status || 'Draft'),
    fieldProgressStatus: workOrderData.fieldProgressStatus || 'En Route',
    scheduledDate: workOrderData.scheduledDate || new Date().toISOString().slice(0, 10),
    createdBy: actorUid || null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }

  const workOrderRef = doc(collection(customDb, 'workOrders'))

  if (!shouldDispatch) {
    await runTransaction(customDb, async (transaction) => {
      transaction.set(workOrderRef, payload)
    })
    return { id: workOrderRef.id, ...payload }
  }

  if (uniqueTicketIds.length > MAX_WORK_ORDER_TICKETS) {
    throw new Error(`A work order can hold at most ${MAX_WORK_ORDER_TICKETS} tickets`)
  }

  const result = await runTransaction(customDb, async (transaction) => {
    const issueRefs = uniqueTicketIds.map((issueId) => doc(customDb, 'issues', issueId))
    // Firestore requires all reads to complete before staging any writes.
    const snapshots = await Promise.all(issueRefs.map((ref) => transaction.get(ref)))

    const crewRef = doc(customDb, 'officers', assignedCrewId)
    const crewSnap = await transaction.get(crewRef)
    const crew = crewSnap.exists() ? crewSnap.data() : null
    if (!crew || crew.active === false || !crew.department) {
      throw new Error('The selected officer is missing, inactive or has no department')
    }

    const conflicts = []
    const validIssues = []

    for (let i = 0; i < uniqueTicketIds.length; i++) {
      const issueId = uniqueTicketIds[i]
      const snap = snapshots[i]
      if (!snap.exists()) {
        conflicts.push({ issueId, reason: 'missing' })
        continue
      }
      const data = snap.data() || {}
      const status = String(data.status || 'Pending')
      if (!DISPATCHABLE_ISSUE_STATUSES.includes(status)) {
        conflicts.push({ issueId, reason: `invalid_status:${status}` })
        continue
      }
      if ((data.wardId ?? null) !== (crew.wardId ?? null)) {
        conflicts.push({ issueId, reason: 'not_in_officer_ward' })
        continue
      }
      validIssues.push({ issueId, ref: issueRefs[i], data, previousStatus: status })
    }

    if (conflicts.length > 0) {
      const detail = conflicts.map((c) => `${c.issueId} (${c.reason})`).join(', ')
      const error = new Error(`Cannot atomically dispatch work order due to ticket conflicts: ${detail}`)
      error.code = 'WORK_ORDER_DISPATCH_CONFLICT'
      error.conflicts = conflicts
      throw error
    }

    // Same counting as dispatchComplaintToOfficer: a ticket still on an officer's count moves with it.
    let crewGain = 0
    const releasedBy = new Map()
    for (const { data } of validIssues) {
      const previousId = data.assignedOfficerId || data.assignedWorker?.officerId
      if (previousId === assignedCrewId && !data.workloadReleased) continue
      crewGain += 1
      if (previousId && !data.workloadReleased) {
        releasedBy.set(previousId, (releasedBy.get(previousId) || 0) + 1)
      }
    }
    const previousOfficers = await Promise.all(
      [...releasedBy.keys()].map((id) => transaction.get(doc(customDb, 'officers', id)))
    )

    const now = serverTimestamp()
    const crewName = payload.assignedCrewName || crew.name || 'Field Officer'
    transaction.set(workOrderRef, payload)

    const crewActive = activeCount(crew) + crewGain
    transaction.update(crewRef, {
      activeComplaints: crewActive,
      activeCount: crewActive,
      lastAssignedAt: now,
    })
    for (const snap of previousOfficers) {
      if (!snap.exists()) continue
      const active = Math.max(0, activeCount(snap.data()) - releasedBy.get(snap.id))
      transaction.update(snap.ref, { activeComplaints: active, activeCount: active })
    }

    for (const item of validIssues) {
      const chained = await stageChainedComplaintEvent(
        transaction,
        customDb,
        item.issueId,
        item.data,
        {
          actorUid,
          action: 'Field worker designated',
          previousStatus: item.previousStatus,
          newStatus: 'In Progress',
          remarks: `Assigned to crew ${crewName} under Work Order ${workOrderRef.id}.`,
        }
      )

      transaction.update(item.ref, {
        assignedWorker: {
          officerId: assignedCrewId,
          name: crewName,
          phone: crew.phone || '',
          department: crew.department,
          assignedAt: now,
          dispatchedBy: actorUid,
        },
        assignedOfficerId: assignedCrewId,
        assignedOfficerUid: assignedCrewId,
        workOrderId: workOrderRef.id,
        // Officers can only open tickets of their own department.
        department: crew.department,
        workloadReleased: false,
        status: 'In Progress',
        auditEventCount: chained.auditEventCount,
        auditChainHeadHash: chained.auditChainHeadHash,
        updatedAt: now,
      })

      if (item.data.reportedBy) {
        addNotificationToBatch(
          transaction,
          {
            recipientUid: item.data.reportedBy,
            recipientRole: 'citizen',
            senderUid: actorUid || 'admin',
            issueId: item.data.complaintId || item.issueId,
            type: 'status_update',
            title: 'Field Crew Dispatched',
            message: `Your complaint has been dispatched to ${crew.department} (Work Order ${workOrderRef.id}).`,
          },
          customDb
        )
      }
    }

    addNotificationToBatch(
      transaction,
      {
        recipientUid: assignedCrewId,
        recipientRole: 'officer',
        senderUid: actorUid || 'admin',
        issueId: workOrderRef.id,
        type: 'department_assigned',
        title: 'New Work Order Assigned',
        message: `You have been assigned Work Order ${workOrderRef.id} with ${validIssues.length} ticket(s).`,
      },
      customDb
    )

    return { dispatchedCount: validIssues.length }
  })

  return { id: workOrderRef.id, ...payload, dispatchedCount: result.dispatchedCount }
}

/**
 * Subscribes to work orders ordered by creation time descending, bounded by `pageLimit`.
 */
export function subscribeWorkOrders(
  onData,
  onError,
  customDb = db,
  { pageLimit = DEFAULT_WORK_ORDER_LIMIT } = {}
) {
  const safeLimit = Math.max(1, Math.min(200, Number(pageLimit) || DEFAULT_WORK_ORDER_LIMIT))
  const q = query(collection(customDb, 'workOrders'), orderBy('createdAt', 'desc'), limit(safeLimit))
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
    },
    onError
  )
}

/**
 * Subscribes to work orders assigned to a specific field officer/crew, bounded by `pageLimit`.
 */
export function subscribeOfficerWorkOrders(
  crewId,
  onData,
  onError,
  customDb = db,
  { pageLimit = DEFAULT_WORK_ORDER_LIMIT } = {}
) {
  if (!crewId) {
    onData([])
    return () => {}
  }
  const safeLimit = Math.max(1, Math.min(200, Number(pageLimit) || DEFAULT_WORK_ORDER_LIMIT))
  const q = query(
    collection(customDb, 'workOrders'),
    where('assignedCrewId', '==', crewId),
    limit(safeLimit)
  )
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
      items.sort((a, b) => {
        const tA = a.createdAt?.toMillis?.() || 0
        const tB = b.createdAt?.toMillis?.() || 0
        return tB - tA
      })
      onData(items)
    },
    onError
  )
}

/**
 * Subscribes to a single work order document by ID.
 */
export function subscribeWorkOrderById(workOrderId, onData, onError, customDb = db) {
  if (!workOrderId) return () => {}
  return onSnapshot(
    doc(customDb, 'workOrders', workOrderId),
    (snap) => {
      onData(snap.exists() ? { id: snap.id, ...snap.data() } : null)
    },
    onError
  )
}

/**
 * One-tap field officer status toggle ("En Route", "On-Site", "Work In Progress")
 * and checklist persistence.
 */
export async function updateWorkOrderFieldStatus(workOrderId, updates = {}, customDb = db) {
  if (!workOrderId) throw new Error('workOrderId is required')
  const ref = doc(customDb, 'workOrders', workOrderId)

  const payload = {
    updatedAt: serverTimestamp(),
  }

  if (updates.fieldProgressStatus) {
    payload.fieldProgressStatus = updates.fieldProgressStatus
    if (
      updates.fieldProgressStatus === 'On-Site' ||
      updates.fieldProgressStatus === 'Work In Progress'
    ) {
      payload.status = 'In Progress'
    }
  }
  if (updates.status) payload.status = updates.status
  if (Array.isArray(updates.stops)) payload.stops = updates.stops

  await updateDoc(ref, payload)
}

/**
 * Completes a work order: submits every selected ticket for citizen verification with the shared
 * proof photo, then closes the order. Each ticket is its own transaction, because Firestore limits
 * how many documents the rules may read in one. If a ticket fails, the submitted ones are saved on
 * the order and it stays open, so the officer can retry the rest.
 */
export async function completeWorkOrderBatch({
  workOrderId,
  ticketIds = [],
  officerUser,
  resolutionNotes = '',
  resolutionProof = null,
  workOrderStops = [],
}, customDb = db) {
  if (!workOrderId) throw new Error('workOrderId is required')
  if (!Array.isArray(ticketIds) || ticketIds.length === 0) {
    throw new Error('Select at least one ticket to resolve in batch')
  }
  if (!resolutionProof?.downloadUrl) {
    throw new Error('A resolution proof photo is required before completing the work order')
  }

  const cleanNotes = String(resolutionNotes || '').trim() || 'Resolved via batch work order completion.'
  const submitted = []
  const stopsWithProgress = () =>
    workOrderStops.map((s) =>
      submitted.includes(s.issueId) ? { ...s, status: 'Pending Verification', checked: true } : s
    )

  for (const issueId of ticketIds) {
    try {
      const issue = (await getDoc(doc(customDb, 'issues', issueId))).data()
      const alreadySubmitted =
        issue?.status === 'Pending Verification' &&
        issue.submittedForVerificationBy === officerUser?.uid
      if (!alreadySubmitted) {
        await submitResolutionForVerification(
          issueId,
          { resolutionNotes: cleanNotes, resolutionProof },
          officerUser,
          { customDb }
        )
      }
      submitted.push(issueId)
    } catch (err) {
      if (submitted.length > 0) {
        await updateWorkOrderFieldStatus(workOrderId, { stops: stopsWithProgress() }, customDb).catch(() => {})
      }
      throw new Error(
        `${submitted.length} of ${ticketIds.length} ticket(s) submitted. ${issueId} failed: ${err.message}`,
        { cause: err }
      )
    }
  }

  const batch = writeBatch(customDb)
  const now = serverTimestamp()
  batch.update(doc(customDb, 'workOrders', workOrderId), {
    status: 'Completed',
    fieldProgressStatus: 'Completed',
    resolutionNotes: cleanNotes,
    resolutionProof,
    completedBy: officerUser.uid,
    completedAt: now,
    updatedAt: now,
    stops: stopsWithProgress(),
  })

  addNotificationToBatch(
    batch,
    {
      recipientRole: 'admin',
      senderUid: officerUser.uid,
      issueId: ticketIds[0],
      type: 'status_update',
      title: 'Work Order Completed',
      message: `Work Order ${workOrderId} completed with ${submitted.length} ticket(s) awaiting citizen verification.`,
    },
    customDb
  )

  await batch.commit()
  return { success: true, submittedCount: submitted.length }
}
