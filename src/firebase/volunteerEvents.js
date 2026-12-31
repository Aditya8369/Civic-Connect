import {
  addDoc,
  collection,
  doc,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore'
import { db } from './services'
import { addNotificationToBatch } from './notifications'

export function subscribeVolunteerEvents(wardId = 'ALL', onData, onError, customDb = db) {
  const baseRef = collection(customDb, 'volunteerEvents')
  const q =
    wardId && wardId !== 'ALL'
      ? query(baseRef, where('wardId', '==', wardId))
      : query(baseRef, orderBy('scheduledAt', 'asc'))

  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
    },
    onError
  )
}

export async function createVolunteerEvent(
  {
    wardId = 'WARD-01',
    title,
    description = '',
    scheduledAt,
    meetingPoint = '',
    linkedIssueIds = [],
    maxParticipants = 20,
    organizerUid,
    organizerName = 'Resident Organizer',
  },
  customDb = db
) {
  if (!String(title || '').trim()) throw new Error('Event title is required')
  if (!organizerUid) throw new Error('Sign in required to organize a cleanup drive')

  const payload = {
    wardId,
    title: String(title).trim(),
    description: String(description || '').trim(),
    scheduledAt: scheduledAt || new Date().toISOString(),
    meetingPoint: String(meetingPoint || '').trim(),
    linkedIssueIds: Array.isArray(linkedIssueIds)
      ? linkedIssueIds.map((id) => String(id).trim()).filter(Boolean)
      : [],
    participantUids: [organizerUid],
    maxParticipants: Math.max(2, Number(maxParticipants) || 20),
    status: 'Upcoming',
    organizerUid,
    organizerName: String(organizerName || 'Resident Organizer').trim(),
    completionPhotoUrl: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }

  const ref = await addDoc(collection(customDb, 'volunteerEvents'), payload)
  return { id: ref.id, ...payload }
}

/**
 * Atomic one-click RSVP / Leave transaction for `volunteerEvents/{eventId}`.
 */
export async function toggleVolunteerRsvp({ eventId, uid }, customDb = db) {
  if (!eventId || !uid) throw new Error('eventId and uid are required')
  const ref = doc(customDb, 'volunteerEvents', eventId)

  return runTransaction(customDb, async (tx) => {
    const snap = await tx.get(ref)
    if (!snap.exists()) throw new Error('Volunteer event not found')

    const data = snap.data() || {}
    if (data.status === 'Completed') {
      throw new Error('This cleanup drive is already completed')
    }

    const participants = Array.isArray(data.participantUids) ? data.participantUids : []
    const isJoined = participants.includes(uid)
    const maxP = Math.max(1, Number(data.maxParticipants) || 20)

    if (!isJoined && participants.length >= maxP) {
      throw new Error('This cleanup drive has reached maximum capacity')
    }

    const nextParticipants = isJoined
      ? participants.filter((id) => id !== uid)
      : [...participants, uid]

    tx.update(ref, {
      participantUids: nextParticipants,
      updatedAt: serverTimestamp(),
    })

    return { joined: !isJoined, participantCount: nextParticipants.length }
  })
}

/**
 * Marks a volunteer cleanup drive completed with a photo and notifies the ward admin
 * for fast-track closure of linked tickets.
 */
export async function completeVolunteerEventWithPhoto(
  { event, organizerUid, completionPhotoUrl },
  customDb = db
) {
  if (!event?.id) throw new Error('Valid event is required')
  if (!completionPhotoUrl) throw new Error('Completion photo is required')

  const batch = writeBatch(customDb)
  batch.update(doc(customDb, 'volunteerEvents', event.id), {
    status: 'Completed',
    completionPhotoUrl,
    completedBy: organizerUid || null,
    completedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  })

  const linkedIds = Array.isArray(event.linkedIssueIds) ? event.linkedIssueIds : []
  const linkedText = linkedIds.length > 0 ? ` Linked tickets: ${linkedIds.join(', ')}.` : ''

  addNotificationToBatch(
    batch,
    {
      recipientRole: 'admin',
      senderUid: organizerUid || 'volunteer',
      issueId: linkedIds[0] || event.id,
      type: 'volunteer_drive_completed',
      title: `Community Cleanup Completed (${event.wardId})`,
      message: `"${event.title}" completed with photo proof.${linkedText} Ready for fast-track closure.`,
    },
    customDb
  )

  await batch.commit()
  return { success: true }
}
