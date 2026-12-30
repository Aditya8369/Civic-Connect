import { createStore, entries, set, del } from 'idb-keyval'
import { compressImage } from './imageCompression'
import { generateDraftId } from './offlineReceipt'

const QUEUE_CHANGE_EVENT = 'civic-offline-queue-changed'
const IDB_DRAFT_STORE = createStore('civic-connect-idb-drafts', 'pending-drafts')

function dispatchQueueChange() {
  if (
    typeof window !== 'undefined' &&
    typeof window.dispatchEvent === 'function' &&
    typeof CustomEvent === 'function'
  ) {
    window.dispatchEvent(new CustomEvent(QUEUE_CHANGE_EVENT))
  }
}

function isQuotaError(err) {
  return (
    err?.name === 'QuotaExceededError' ||
    err?.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    err?.code === 22 ||
    err?.code === 1014
  )
}

function wrapIdbError(err, operation) {
  if (isQuotaError(err)) {
    return new Error(
      'Offline storage quota exceeded. Please delete old drafts or free up browser storage.',
      { cause: err }
    )
  }
  return new Error(`IndexedDB ${operation} failed: ${err?.message || 'Unknown error'}`, {
    cause: err,
  })
}

/**
 * Compresses an image File/Blob client-side before storing in IndexedDB.
 */
export function compressImageForOffline(file, { maxWidth = 1280, quality = 0.78 } = {}) {
  return compressImage(file, { maxWidth, quality, defaultFilename: 'offline-evidence.jpg' })
}

export async function saveComplaintDraft(payload) {
  if (!payload?.userId) {
    throw new Error('A signed-in user is required to save a complaint draft.')
  }

  const existing = payload.localId
    ? (await getOfflineDraftsWithIdb(payload.userId)).find(
        (item) =>
          item.localId === payload.localId &&
          (item.isDraft === true || item.recordType === 'draft')
      )
    : null

  const now = new Date()
  const localId = existing?.localId || payload.localId || generateDraftId(now)

  const photo = payload.photoFile
    ? await compressImageForOffline(payload.photoFile)
    : (payload.photoBlob ?? existing?.photoBlob ?? null)

  const record = {
    ...existing,
    ...payload,
    localId,
    recordType: 'draft',
    isDraft: true,
    photoBlob: photo,
    photoFile: photo,
    photoName: photo?.name || payload.photoName || null,
    photoType: photo?.type || payload.photoType || null,
    voiceNote: payload.voiceNote
      ? { ...payload.voiceNote, blob: payload.voiceNote.blob || null }
      : (payload.voiceNote === null ? null : existing?.voiceNote || null),
    createdAt: existing?.createdAt || now.toISOString(),
    updatedAt: now.toISOString(),
  }

  try {
    await set(localId, record, IDB_DRAFT_STORE)
  } catch (err) {
    throw wrapIdbError(err, 'save')
  }

  dispatchQueueChange()
  return record
}

/**
 * Returns only incomplete saved complaint drafts.
 */
export async function getSavedComplaintDrafts(userId = null) {
  const records = await getOfflineDraftsWithIdb(userId)
  return records.filter((item) => item.isDraft === true || item.recordType === 'draft')
}

export async function getOfflineDraftsWithIdb(userId = null) {
  let allEntries
  try {
    allEntries = await entries(IDB_DRAFT_STORE)
  } catch (err) {
    throw wrapIdbError(err, 'read')
  }

  return allEntries
    .map(([, value]) => value)
    .filter((item) => item && typeof item === 'object' && (!userId || item.userId === userId))
    .sort((a, b) => new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime())
}

export async function removeOfflineDraftWithIdb(localId) {
  if (!localId) return
  try {
    await del(localId, IDB_DRAFT_STORE)
  } catch (err) {
    throw wrapIdbError(err, 'delete')
  }

  dispatchQueueChange()
}

/**
 * Prunes expired complaint drafts belonging to the specified user.
 */
export async function pruneStaleComplaintDrafts(userId, maxAgeMs) {
  if (!userId || typeof userId !== 'string') {
    throw new Error('A valid userId is required to prune stale complaint drafts.')
  }
  if (typeof maxAgeMs !== 'number' || !Number.isFinite(maxAgeMs) || maxAgeMs < 0) {
    throw new Error('maxAgeMs must be a non-negative finite number.')
  }

  const cutoffMs = Date.now() - maxAgeMs
  let allEntries
  try {
    allEntries = await entries(IDB_DRAFT_STORE)
  } catch (err) {
    throw wrapIdbError(err, 'read')
  }

  let removedCount = 0
  for (const [key, value] of allEntries) {
    if (!value || typeof value !== 'object' || value.userId !== userId) {
      continue
    }
    const rawTs = value.updatedAt || value.createdAt
    if (typeof rawTs !== 'string' && typeof rawTs !== 'number') {
      continue
    }
    const tsMs = typeof rawTs === 'number' ? rawTs : Date.parse(rawTs)
    if (!Number.isFinite(tsMs) || tsMs >= cutoffMs) {
      continue
    }
    try {
      await del(key, IDB_DRAFT_STORE)
      removedCount += 1
    } catch (err) {
      throw wrapIdbError(err, 'prune')
    }
  }

  if (removedCount > 0) {
    dispatchQueueChange()
  }

  return { removedCount }
}
