import {
  addDoc,
  collection,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
} from 'firebase/firestore'
import { db } from './services'

const reviewsCollection = (complaintId) =>
  collection(db, 'issues', complaintId, 'ombudsmanReviews')

const responsesCollection = (complaintId) =>
  collection(db, 'issues', complaintId, 'ombudsmanResponses')

export async function submitOmbudsmanReview({
  complaintId,
  reviewerUid,
  observations,
  recommendation,
  departmentResponseDeadline,
}) {
  if (!complaintId || !reviewerUid) {
    throw new Error('Complaint and reviewer are required')
  }

  if (!observations?.trim() || !recommendation?.trim()) {
    throw new Error('Observations and recommendation are required')
  }

  return addDoc(reviewsCollection(complaintId), {
    complaintId,
    reviewerUid,
    reviewerRole: 'municipal_commissioner',
    observations: observations.trim(),
    recommendation: recommendation.trim(),
    departmentResponseDeadline,
    status: 'AWAITING_DEPARTMENT_RESPONSE',
    createdAt: serverTimestamp(),
  })
}

export async function getOmbudsmanReviews(complaintId) {
  if (!complaintId) return []

  const snapshot = await getDocs(
    query(reviewsCollection(complaintId), orderBy('createdAt', 'desc'))
  )

  return snapshot.docs.map((item) => ({ id: item.id, ...item.data() }))
}

export async function submitOmbudsmanDepartmentResponse({
  complaintId,
  reviewId,
  department,
  responderUid,
  response,
}) {
  if (!complaintId || !reviewId || !responderUid || !response?.trim()) {
    throw new Error('Complaint, review, responder and response are required')
  }

  return addDoc(responsesCollection(complaintId), {
    complaintId,
    reviewId,
    department,
    responderUid,
    responderRole: 'department_head',
    response: response.trim(),
    createdAt: serverTimestamp(),
  })
}

export async function getOmbudsmanResponses(complaintId) {
  if (!complaintId) return []

  const snapshot = await getDocs(
    query(responsesCollection(complaintId), orderBy('createdAt', 'desc'))
  )

  return snapshot.docs.map((item) => ({ id: item.id, ...item.data() }))
}
