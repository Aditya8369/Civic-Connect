import { haversineDistanceMeters } from './utilityGeospatial'
import { parseTimestamp } from './sla'
import {
  EVIDENCE_ANALYSIS_API_URL,
  EVIDENCE_DISTANCE_WARNING_METERS,
  VERIFICATION_DISCLAIMER,
} from '@/config/evidenceVerification'

function extractUrl(item) {
  if (!item) return null
  if (typeof item === 'string') return item.trim() || null
  return item.url || item.downloadURL || item.src || null
}

function normalizeEvidenceList(raw) {
  if (!raw) return []
  const arr = Array.isArray(raw) ? raw : [raw]
  return arr
    .map((item) => ({
      url: extractUrl(item),
      timestamp: typeof item === 'object' ? item.timestamp || item.uploadedAt || null : null,
      hash: typeof item === 'object' ? item.hash || item.sha256 || null : null,
      latitude: typeof item === 'object' ? item.latitude ?? item.lat ?? null : null,
      longitude: typeof item === 'object' ? item.longitude ?? item.lng ?? null : null,
    }))
    .filter((e) => Boolean(e.url))
}

/**
 * Performs deterministic evidence integrity checks comparing original complaint
 * photographs against resolution photographs.
 * Never treats missing metadata as proof of fraud.
 */
export function checkEvidenceIntegrity(complaint = {}) {
  const originalEvidence = normalizeEvidenceList(
    complaint.images || complaint.photoURL || complaint.imageUrl
  )
  const resolutionEvidence = normalizeEvidenceList(
    complaint.resolutionImages || complaint.resolutionPhotoURL || complaint.resolutionPhotos
  )

  const warnings = []
  const findings = []

  if (originalEvidence.length === 0) {
    warnings.push({
      code: 'missing_original_evidence',
      message: 'Original complaint photograph is unavailable for side-by-side comparison.',
    })
  }
  if (resolutionEvidence.length === 0) {
    warnings.push({
      code: 'missing_resolution_evidence',
      message: 'No resolution photograph has been uploaded yet.',
    })
  }

  // Reused or identical URL / hash check
  const origUrls = new Set(originalEvidence.map((e) => e.url))
  const origHashes = new Set(originalEvidence.map((e) => e.hash).filter(Boolean))

  for (const res of resolutionEvidence) {
    if (origUrls.has(res.url)) {
      warnings.push({
        code: 'reused_photo_url',
        message: 'A resolution photograph matches an original complaint photograph URL.',
      })
    }
    if (res.hash && origHashes.has(res.hash)) {
      warnings.push({
        code: 'reused_photo_hash',
        message: 'A resolution photograph has the same content hash as an original complaint photo.',
      })
    }
  }

  // Timestamp ordering check
  const complaintTs = parseTimestamp(complaint.createdAt)
  const resolutionTs = parseTimestamp(complaint.resolvedAt || complaint.updatedAt)
  if (complaintTs && resolutionTs && resolutionTs < complaintTs) {
    warnings.push({
      code: 'timestamp_anomaly',
      message: 'Resolution timestamp appears earlier than the complaint creation timestamp.',
    })
  } else if (!resolutionTs) {
    findings.push('Resolution timestamp metadata is unavailable; cannot verify capture order.')
  }

  // Optional geolocation proximity check
  const origWithGeo = originalEvidence.find(
    (e) => typeof e.latitude === 'number' && typeof e.longitude === 'number'
  )
  const resWithGeo = resolutionEvidence.find(
    (e) => typeof e.latitude === 'number' && typeof e.longitude === 'number'
  )
  if (origWithGeo && resWithGeo) {
    const dist = haversineDistanceMeters(
      [origWithGeo.longitude, origWithGeo.latitude],
      [resWithGeo.longitude, resWithGeo.latitude]
    )
    if (dist > EVIDENCE_DISTANCE_WARNING_METERS) {
      warnings.push({
        code: 'location_mismatch',
        message: `Resolution photo location is ${Math.round(dist)}m away from the original complaint photo.`,
      })
    } else {
      findings.push(`Geolocation metadata matches within ${Math.round(dist)}m.`)
    }
  } else {
    findings.push('EXIF/geolocation metadata is missing on one or both photos (not treated as fraud).')
  }

  let status = 'REQUIRES_REVIEW'
  if (resolutionEvidence.length === 0) {
    status = 'INSUFFICIENT_EVIDENCE'
  } else if (warnings.some((w) => w.code === 'reused_photo_url' || w.code === 'reused_photo_hash')) {
    status = 'REQUIRES_REVIEW'
  }

  return {
    originalEvidence,
    resolutionEvidence,
    warnings,
    findings,
    status,
    confidenceScore: null, // Never fabricated without a real provider response
    disclaimer: VERIFICATION_DISCLAIMER,
  }
}

/**
 * Evaluates resolution evidence using an optional external image-analysis API.
 * When no provider is configured, honestly returns manual-review state.
 */
export async function evaluateResolutionEvidence(complaint, { timeoutMs = 8000 } = {}) {
  const integrity = checkEvidenceIntegrity(complaint)

  if (
    !EVIDENCE_ANALYSIS_API_URL ||
    integrity.originalEvidence.length === 0 ||
    integrity.resolutionEvidence.length === 0
  ) {
    return {
      ...integrity,
      providerStatus: EVIDENCE_ANALYSIS_API_URL ? 'skipped_missing_evidence' : 'not_configured',
      findings: [
        ...integrity.findings,
        !EVIDENCE_ANALYSIS_API_URL
          ? 'No automated image-analysis provider is configured; manual administrator review is required.'
          : 'Automated visual comparison skipped because before/after evidence is incomplete.',
      ],
    }
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)

  try {
    const response = await fetch(EVIDENCE_ANALYSIS_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        complaintId: complaint.id,
        originalImageUrl: integrity.originalEvidence[0].url,
        resolutionImageUrl: integrity.resolutionEvidence[0].url,
      }),
    })
    if (!response.ok) {
      throw new Error(`Analysis provider returned HTTP ${response.status}`)
    }
    const data = await response.json()
    return {
      ...integrity,
      providerStatus: 'completed',
      confidenceScore: typeof data.confidenceScore === 'number' ? data.confidenceScore : null,
      status: data.status || integrity.status,
      findings: [
        ...integrity.findings,
        ...(Array.isArray(data.findings) ? data.findings : []),
      ],
    }
  } catch (err) {
    return {
      ...integrity,
      providerStatus: 'unavailable',
      findings: [
        ...integrity.findings,
        `Automated image analysis unavailable (${err.message}); proceed with manual review.`,
      ],
    }
  } finally {
    clearTimeout(timer)
  }
}
