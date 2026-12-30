import { getOfflineDraftsWithIdb, removeOfflineDraftWithIdb } from './idbOfflineDrafts'
import { getPendingComplaints, removeOfflineComplaint } from './offlineQueue'
import { persistSubmission } from './offlineSyncQueue'

// Called under the sync lock. Source deletion must follow destination tx.oncomplete.
export async function migrateOfflineSubmissions(uid) {
  if (!uid || typeof uid !== 'string') return []
  const errors = []
  const seenLocalIds = new Set()

  for (const [read, remove] of [
    [getOfflineDraftsWithIdb, removeOfflineDraftWithIdb],
    [getPendingComplaints, removeOfflineComplaint],
  ]) {
    try {
      const records = await read(uid, true)
      if (!Array.isArray(records)) continue

      for (const item of records) {
        if (!item || typeof item !== 'object') continue
        if (item.isDraft === true || item.recordType === 'draft') continue
        if (item.userId !== uid || !item.localId) continue
        if (seenLocalIds.has(item.localId)) continue
        seenLocalIds.add(item.localId)

        try {
          await persistSubmission(item)
          await remove(item.localId)
        } catch (error) {
          errors.push(error)
        }
      }
    } catch (error) {
      errors.push(error)
    }
  }
  return errors
}
