import {
  collection,
  doc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore'
import { db } from './services'
import {
  encodeGeohash,
  getGeohashPrefixes,
  parseCoordinates,
  isPointInBroadcastGeofence,
} from '@/utils/geo'

export { isPointInBroadcastGeofence }

export const BROADCASTS_COLLECTION = 'broadcasts'
export const BROADCAST_TITLE_MAX_LENGTH = 120
export const BROADCAST_MESSAGE_MAX_LENGTH = 600

export const BROADCAST_SEVERITIES = Object.freeze([
  {
    value: 'info',
    label: 'Information',
    description: 'Routine citywide or ward notice',
  },
  {
    value: 'warning',
    label: 'Advisory / Warning',
    description: 'Disruption or service interruption',
  },
  {
    value: 'emergency',
    label: 'Emergency alert',
    description: 'Immediate danger or critical incident',
  },
  {
    value: 'critical',
    label: 'Critical emergency',
    description: 'Immediate danger to residents',
  },
])

export const DEFAULT_BROADCAST_SEVERITY = 'warning'
export const MAX_DEACTIVATION_BATCH_SIZE = 450

const SEVERITY_VALUES = BROADCAST_SEVERITIES.map(({ value }) => value)

function toMillis(value) {
  if (!value) return null
  if (typeof value.toMillis === 'function') return value.toMillis()
  if (value instanceof Date) return value.getTime()
  if (typeof value === 'number' && Number.isFinite(value)) return value
  const parsed = new Date(value).getTime()
  return Number.isNaN(parsed) ? null : parsed
}

// Firestore cannot store a list of lists, so points are kept as { lat, lng }.
function normalizePolygon(points) {
  if (!Array.isArray(points) || points.length < 3) return null
  const parsed = points.map(parseCoordinates)
  return parsed.includes(null) ? null : parsed
}

function cleanText(value, maxLength) {
  if (typeof value !== 'string') return ''
  return value.trim().slice(0, maxLength)
}

export function isBroadcastSeverity(value) {
  return SEVERITY_VALUES.includes(value)
}

export function normalizeBroadcastSeverity(value) {
  return isBroadcastSeverity(value) ? value : DEFAULT_BROADCAST_SEVERITY
}

/**
 * Turns composer input or a stored Firestore document into a predictable
 * broadcast shape. Returns null when the required title or message is missing.
 */
export function normalizeEmergencyBroadcast(input) {
  if (!input || typeof input !== 'object') return null

  const title = cleanText(input.title, BROADCAST_TITLE_MAX_LENGTH)
  const message = cleanText(input.message, BROADCAST_MESSAGE_MAX_LENGTH)

  if (!title || !message) return null

  const targetType = ['ward', 'radius', 'polygon', 'citywide'].includes(input.targetType)
    ? input.targetType
    : 'citywide'

  let targetWard = null
  let targetCenter = null
  let targetRadius = null
  let targetPolygon = null

  if (targetType === 'ward' && input.targetWard) {
    targetWard = {
      wardId: String(input.targetWard.wardId || ''),
      wardName: String(input.targetWard.wardName || ''),
      zoneName: String(input.targetWard.zoneName || ''),
    }
    targetPolygon = normalizePolygon(input.targetPolygon)
    if (input.targetCenter) {
      const c = parseCoordinates(input.targetCenter)
      if (c) targetCenter = c
    }
  } else if (targetType === 'radius') {
    const parsedCenter = parseCoordinates(input.targetCenter)
    if (!parsedCenter) {
      if (input.targetCenter !== undefined && input.targetCenter !== null) {
        return null
      }
      targetCenter = null
    } else {
      targetCenter = parsedCenter
    }
    targetRadius = Math.max(100, Math.min(50000, Number(input.targetRadius) || 1000))
  } else if (targetType === 'polygon') {
    targetPolygon = normalizePolygon(input.targetPolygon)
    if (!targetPolygon) return null
    if (input.targetCenter) {
      const c = parseCoordinates(input.targetCenter)
      if (c) targetCenter = c
    } else {
      const latSum = targetPolygon.reduce((sum, pt) => sum + pt.lat, 0)
      const lngSum = targetPolygon.reduce((sum, pt) => sum + pt.lng, 0)
      targetCenter = { lat: latSum / targetPolygon.length, lng: lngSum / targetPolygon.length }
    }
  }

  const centerForHash = targetCenter || targetPolygon?.[0] || { lat: 28.6139, lng: 77.209 }

  const geohash = encodeGeohash(centerForHash.lat, centerForHash.lng, 7)
  const geohashes = getGeohashPrefixes(geohash, 4)

  const expiresAt = input.expiresAt ?? null

  const roadClosure =
    input.roadClosure && typeof input.roadClosure === 'object'
      ? {
          roadName: cleanText(input.roadClosure.roadName, 120),
          closureReason: cleanText(input.roadClosure.closureReason, 250),
          alternativeRoute: cleanText(input.roadClosure.alternativeRoute, 250),
          expectedReopenAt: input.roadClosure.expectedReopenAt || null,
          closureStatus: ['planned', 'active', 'reopened'].includes(
            input.roadClosure.closureStatus
          )
            ? input.roadClosure.closureStatus
            : 'active',
        }
      : null

  return {
    title,
    message,
    severity: normalizeBroadcastSeverity(input.severity),
    active: typeof input.active === 'boolean' ? input.active : true,
    targetType,
    ...(targetWard ? { targetWard } : {}),
    ...(targetCenter ? { targetCenter } : {}),
    ...(targetRadius ? { targetRadius } : {}),
    ...(targetPolygon ? { targetPolygon } : {}),
    ...(expiresAt ? { expiresAt } : {}),
    ...(roadClosure ? { roadClosure } : {}),
    geohash,
    geohashes,
  }
}

export function getBroadcastCreatedAtMillis(broadcast) {
  const value = broadcast?.createdAt
  if (!value) return 0

  if (typeof value.toMillis === 'function') {
    return value.toMillis()
  }

  if (value instanceof Date) {
    return value.getTime()
  }

  if (typeof value === 'number') {
    return value
  }

  const parsed = new Date(value).getTime()
  return Number.isNaN(parsed) ? 0 : parsed
}

export function isEmergencyBroadcastActive(broadcast, nowMs = Date.now()) {
  if (
    !broadcast ||
    broadcast.active === false ||
    typeof broadcast.title !== 'string' ||
    !broadcast.title.trim() ||
    typeof broadcast.message !== 'string' ||
    !broadcast.message.trim()
  ) {
    return false
  }
  const expiresMs = toMillis(broadcast.expiresAt)
  if (expiresMs !== null && expiresMs <= nowMs) {
    return false
  }
  return true
}

function mapBroadcastDocument(docSnapshot) {
  const data = docSnapshot.data() || {}
  const normalized = normalizeEmergencyBroadcast(data)

  if (!normalized) return null

  return {
    id: docSnapshot.id,
    ...normalized,
    createdAt: data.createdAt ?? null,
    createdBy: data.createdBy ?? null,
    expiresAt: data.expiresAt ?? normalized.expiresAt ?? null,
  }
}

function matchesCitizenContext(broadcast, { coordinates = null, wardId = null } = {}) {
  if (!broadcast || broadcast.targetType === 'citywide') return true
  if (broadcast.targetType === 'ward') {
    if (!wardId) return true
    return String(broadcast.targetWard?.wardId || '').toLowerCase() === String(wardId).toLowerCase()
  }
  if ((broadcast.targetType === 'radius' || broadcast.targetType === 'polygon') && coordinates) {
    return isPointInBroadcastGeofence(coordinates, broadcast)
  }
  return true
}

/**
 * Subscribes to active broadcasts and reports the newest matching, unexpired one.
 * The callback always receives a broadcast object or null, never a list.
 */
export function listenToActiveEmergencyBroadcast(
  onChange,
  { onError, firestore = db, coordinates = null, wardId = null, nowMs = null } = {}
) {
  if (typeof onChange !== 'function') return () => {}

  const broadcastsQuery = query(
    collection(firestore, BROADCASTS_COLLECTION),
    where('active', '==', true)
  )

  return onSnapshot(
    broadcastsQuery,
    (snapshot) => {
      const currentNow = nowMs ?? Date.now()
      const broadcasts = snapshot.docs
        .map(mapBroadcastDocument)
        .filter(Boolean)
        .filter((b) => isEmergencyBroadcastActive(b, currentNow))
        .filter((b) => matchesCitizenContext(b, { coordinates, wardId }))
        .sort(
          (a, b) =>
            getBroadcastCreatedAtMillis(b) - getBroadcastCreatedAtMillis(a)
        )

      onChange(broadcasts[0] || null)
    },
    (error) => {
      if (typeof onError === 'function') onError(error)
    }
  )
}

/**
 * Publishes a new active broadcast. Any previously active broadcasts are
 * deactivated in bounded batches (<= MAX_DEACTIVATION_BATCH_SIZE) so >499 active
 * records never exceed Firestore's 500-op batch limit.
 */
export async function publishEmergencyBroadcast(
  input,
  { actorUid = null, firestore = db } = {}
) {
  const broadcast = normalizeEmergencyBroadcast({ ...input, active: true })

  if (!broadcast) {
    throw new Error('A broadcast title and message are required')
  }

  const activeQuery = query(
    collection(firestore, BROADCASTS_COLLECTION),
    where('active', '==', true)
  )
  const activeSnapshot = await getDocs(activeQuery)
  const activeDocs = activeSnapshot.docs || []

  // Chunk overflow deactivations so the final batch always stays under 500 writes.
  for (let i = 0; i + MAX_DEACTIVATION_BATCH_SIZE < activeDocs.length; i += MAX_DEACTIVATION_BATCH_SIZE) {
    const chunk = activeDocs.slice(i, i + MAX_DEACTIVATION_BATCH_SIZE)
    const overflowBatch = writeBatch(firestore)
    chunk.forEach((activeDoc) => {
      overflowBatch.update(activeDoc.ref, {
        active: false,
        deactivatedAt: serverTimestamp(),
        ...(actorUid ? { deactivatedBy: actorUid } : {}),
      })
    })
    await overflowBatch.commit()
  }

  const remainderStart =
    activeDocs.length > MAX_DEACTIVATION_BATCH_SIZE
      ? Math.floor((activeDocs.length - 1) / MAX_DEACTIVATION_BATCH_SIZE) * MAX_DEACTIVATION_BATCH_SIZE
      : 0
  const finalDeactivations = activeDocs.slice(remainderStart)

  const batch = writeBatch(firestore)

  finalDeactivations.forEach((activeDoc) => {
    batch.update(activeDoc.ref, {
      active: false,
      deactivatedAt: serverTimestamp(),
      ...(actorUid ? { deactivatedBy: actorUid } : {}),
    })
  })

  const broadcastRef = doc(collection(firestore, BROADCASTS_COLLECTION))

  const expiresMs = toMillis(broadcast.expiresAt)

  batch.set(broadcastRef, {
    ...broadcast,
    ...(expiresMs !== null ? { expiresAt: new Date(expiresMs) } : {}),
    createdAt: serverTimestamp(),
    ...(actorUid ? { createdBy: actorUid } : {}),
  })

  await batch.commit()

  return broadcastRef.id
}

export async function deactivateEmergencyBroadcast(
  broadcastId,
  { actorUid = null, firestore = db } = {}
) {
  if (!broadcastId) return

  await updateDoc(doc(firestore, BROADCASTS_COLLECTION, broadcastId), {
    active: false,
    deactivatedAt: serverTimestamp(),
    ...(actorUid ? { deactivatedBy: actorUid } : {}),
  })
}

