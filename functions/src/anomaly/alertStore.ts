import { Timestamp, type Firestore } from 'firebase-admin/firestore'
import {
  AlertNotFoundError,
  requiresStatusChange,
  type ActiveAlertCounts,
  type AlertDraft,
  type AlertStatus,
  type AnomalyAlert,
  type AnomalyAlertStore,
} from './alerts.js'

export const ALERTS_COLLECTION = 'anomalyAlerts'

const ACTIVE_STATUSES: AlertStatus[] = ['new', 'acknowledged']

/** Keeps each transaction well below Firestore's size limits. */
const SAVE_CHUNK_SIZE = 100

/** Document shape. The ID is the document name, so it is not repeated as a field. */
interface StoredAlert extends Omit<AnomalyAlert, 'id' | 'firstDetectedAt' | 'lastDetectedAt' | 'reviewedAt'> {
  firstDetectedAt: Timestamp
  lastDetectedAt: Timestamp
  reviewedAt: Timestamp | null
}

/** Only this server writes the collection, so the stored shape is trusted. */
function toAlert(id: string, data: unknown): AnomalyAlert {
  const stored = data as StoredAlert
  return {
    ...stored,
    id,
    firstDetectedAt: stored.firstDetectedAt.toDate().toISOString(),
    lastDetectedAt: stored.lastDetectedAt.toDate().toISOString(),
    reviewedAt: stored.reviewedAt?.toDate().toISOString() ?? null,
  }
}

export function createFirestoreAlertStore(db: Firestore): AnomalyAlertStore {
  const alerts = db.collection(ALERTS_COLLECTION)

  /**
   * Reading and writing in one transaction means two runs at the same moment
   * cannot both create an alert or overwrite each other's `firstDetectedAt`.
   */
  function saveChunk(drafts: readonly AlertDraft[], detectedAt: Timestamp) {
    return db.runTransaction(async transaction => {
      const snapshots = await transaction.getAll(...drafts.map(draft => alerts.doc(draft.id)))
      let created = 0
      drafts.forEach(({ id: _id, ...detection }, index) => {
        const { ref, exists } = snapshots[index]
        if (exists) {
          // Leaves out status, reviewedBy, reviewedAt and firstDetectedAt, so a
          // later run can never undo an administrator's decision.
          transaction.update(ref, { ...detection, lastDetectedAt: detectedAt })
          return
        }
        const alert: StoredAlert = {
          ...detection,
          status: 'new',
          firstDetectedAt: detectedAt,
          lastDetectedAt: detectedAt,
          reviewedBy: null,
          reviewedAt: null,
        }
        transaction.create(ref, alert)
        created += 1
      })
      return created
    })
  }

  return {
    async list({ status, limit }) {
      const query = status ? alerts.where('status', '==', status) : alerts
      const snapshot = await query.orderBy('targetDate', 'desc').limit(limit).get()
      return snapshot.docs.map(doc => toAlert(doc.id, doc.data()))
    },

    async countActive(): Promise<ActiveAlertCounts> {
      const active = alerts.where('status', 'in', ACTIVE_STATUSES)
      const [HIGH, MEDIUM, LOW] = await Promise.all(
        (['HIGH', 'MEDIUM', 'LOW'] as const).map(async severity =>
          (await active.where('severity', '==', severity).count().get()).data().count)
      )
      return { HIGH, MEDIUM, LOW, total: HIGH + MEDIUM + LOW }
    },

    async save(drafts, detectedAt) {
      const time = Timestamp.fromDate(detectedAt)
      let created = 0
      // If a chunk fails, earlier ones stay saved. Running detection again is safe.
      for (let start = 0; start < drafts.length; start += SAVE_CHUNK_SIZE) {
        created += await saveChunk(drafts.slice(start, start + SAVE_CHUNK_SIZE), time)
      }
      return { created, updated: drafts.length - created }
    },

    review(id, status, reviewerUid, reviewedAt) {
      const ref = alerts.doc(id)
      return db.runTransaction(async transaction => {
        const snapshot = await transaction.get(ref)
        if (!snapshot.exists) throw new AlertNotFoundError()
        const stored = snapshot.data() as StoredAlert
        if (!requiresStatusChange(stored.status, status)) return toAlert(id, stored)

        const decision = { status, reviewedBy: reviewerUid, reviewedAt: Timestamp.fromDate(reviewedAt) }
        transaction.update(ref, decision)
        return toAlert(id, { ...stored, ...decision })
      })
    },
  }
}
