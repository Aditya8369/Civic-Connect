import { collection, getDocs, limit, query, where } from 'firebase/firestore'
import { parseTimestamp } from './sla'

export const TEXT_SIMILARITY_THRESHOLD = 0.85
export const TEXT_SIMILARITY_LOOKBACK_HOURS = 24
const LOOKBACK_MS = TEXT_SIMILARITY_LOOKBACK_HOURS * 60 * 60 * 1000

export function normalizeForShingles(text = '') {
  return String(text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function buildShingles(text, k = 3) {
  const clean = normalizeForShingles(text)
  if (!clean) return new Set()
  if (clean.length <= k) return new Set([clean])

  const shingles = new Set()
  for (let i = 0; i <= clean.length - k; i++) {
    shingles.add(clean.slice(i, i + k))
  }
  return shingles
}

/**
 * Computes normalized Jaccard similarity (0.0–1.0) between two strings using character k-shingles.
 */
export function jaccardSimilarity(textA, textB, k = 3) {
  const setA = buildShingles(textA, k)
  const setB = buildShingles(textB, k)
  if (setA.size === 0 && setB.size === 0) return 1.0
  if (setA.size === 0 || setB.size === 0) return 0.0

  let intersection = 0
  for (const s of setA) {
    if (setB.has(s)) intersection += 1
  }
  const union = setA.size + setB.size - intersection
  return union > 0 ? Math.round((intersection / union) * 1000) / 1000 : 0.0
}

export function findSimilarWardTextMatches({
  title = '',
  description = '',
  wardId = null,
  recentComplaints = [],
  threshold = TEXT_SIMILARITY_THRESHOLD,
  nowMs = Date.now(),
}) {
  const draftCombined = `${title} ${description}`.trim()
  if (!draftCombined || !Array.isArray(recentComplaints)) return []

  const normalizedWard = wardId ? String(wardId).trim().toUpperCase() : null
  const matches = []

  for (const c of recentComplaints) {
    if (!c) continue
    if (normalizedWard) {
      const cWard = String(c.wardId || c.ward || '').trim().toUpperCase()
      if (cWard !== normalizedWard) continue
    }

    const createdMs = parseTimestamp(c.createdAt)
    if (createdMs && nowMs - createdMs > LOOKBACK_MS) continue

    const existingCombined = `${c.title || ''} ${c.description || ''}`.trim()
    const score = jaccardSimilarity(draftCombined, existingCombined)
    if (score > threshold) {
      matches.push({
        issueId: c.id,
        complaintId: c.complaintId || c.id,
        similarity: score,
        title: c.title || '',
      })
    }
  }

  return matches.sort((a, b) => b.similarity - a.similarity)
}

export async function checkWardTextSimilarity({
  db,
  title,
  description,
  wardId = null,
  threshold = TEXT_SIMILARITY_THRESHOLD,
}) {
  if (!db) return []
  try {
    const q = wardId
      ? query(collection(db, 'issues'), where('wardId', '==', wardId), limit(100))
      : query(collection(db, 'issues'), limit(100))
    const snap = await getDocs(q)
    const docs = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
    return findSimilarWardTextMatches({
      title,
      description,
      wardId,
      recentComplaints: docs,
      threshold,
    })
  } catch {
    return []
  }
}
