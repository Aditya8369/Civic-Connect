import {
  collection,
  doc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore'
import { db } from './services'

export const VERIFICATIONS_COLLECTION = 'resolutionVerifications'

export async function fetchComplaintsForVerification(customDb = db) {
  const snap = await getDocs(collection(customDb, 'issues'))
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }))
}

export async function fetchVerificationHistory(complaintId, customDb = db) {
  if (!complaintId) return []
  const q = query(
    collection(customDb, VERIFICATIONS_COLLECTION, complaintId, 'history'),
    orderBy('createdAt', 'desc')
  )
  const snap = await getDocs(q)
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }))
}

/**
 * Records an administrator verification decision without overwriting original complaint evidence.
 * Rejecting a resolution strictly requires a written explanation.
 */
export async function recordVerificationDecision(
  complaintId,
  { decision, status, reason, findings = [], warnings = [], confidenceScore = null },
  user,
  customDb = db
) {
  if (!user?.uid) throw new Error('Authentication required.')
  if (decision === 'reject' && !reason?.trim()) {
    throw new Error('A written explanation is required when rejecting a resolution.')
  }

  const batch = writeBatch(customDb)
  const ref = doc(customDb, VERIFICATIONS_COLLECTION, complaintId)

  batch.set(
    ref,
    {
      complaintId,
      status,
      decision,
      reason: (reason || '').trim(),
      findings,
      warnings,
      confidenceScore,
      reviewerUid: user.uid,
      reviewerName: user.name || user.email || 'Administrator',
      verifiedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  )

  const histRef = doc(collection(customDb, VERIFICATIONS_COLLECTION, complaintId, 'history'))
  batch.set(histRef, {
    decision,
    status,
    reason: (reason || '').trim() || `Admin decision: ${decision}`,
    reviewerUid: user.uid,
    reviewerName: user.name || user.email || 'Administrator',
    createdAt: serverTimestamp(),
  })

  await batch.commit()
}
