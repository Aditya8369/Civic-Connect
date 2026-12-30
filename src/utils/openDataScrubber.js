import { summarizeComplaints, ratingOf, roundOne } from './municipalAnalytics'
import { parseCoordinates } from './geo'
import { parseTimestamp, isSlaBreached } from './sla'

const EMAIL_REGEX = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi
const AADHAAR_SSN_REGEX = /\b\d{4}[-\s]?\d{4}[-\s]?\d{4}\b|\b\d{3}[-\s]?\d{2}[-\s]?\d{4}\b/g
const PHONE_REGEX = /(\+?\d[\d\s\-().]{6,}\d)/g

/**
 * Rounds a GPS coordinate to 3 decimal places (~100m grid) to protect citizen privacy.
 */
export function fuzzCoordinate(value, decimals = 3, maxAbs = 180) {
  const num =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim() !== ''
        ? Number(value)
        : NaN
  if (!Number.isFinite(num) || Math.abs(num) > maxAbs) return null

  const safeDecimals =
    typeof decimals === 'number' && Number.isFinite(decimals)
      ? Math.min(6, Math.max(0, Math.floor(decimals)))
      : 3

  const factor = Math.pow(10, safeDecimals)
  const rounded = Math.round(num * factor) / factor
  return Math.abs(rounded) > maxAbs ? null : rounded
}

/**
 * Strips emails, national IDs (Aadhaar/SSN), and 7+ digit phone numbers from free-text fields.
 */
export function scrubPiiText(text) {
  if (typeof text !== 'string') return ''
  let out = text
  if (out.includes('@')) {
    out = out.replace(EMAIL_REGEX, '[REDACTED_EMAIL]')
  }
  return out
    .replace(AADHAAR_SSN_REGEX, '[REDACTED_ID]')
    .replace(PHONE_REGEX, (match) => {
      const digits = match.replace(/\D/g, '')
      return digits.length >= 7 ? '[REDACTED_PHONE]' : match
    })
    .trim()
}

/**
 * Strips all personally identifiable information (names, emails, phones, UIDs)
 * and fuzzes coordinates to a ~100m grid (3 decimal places).
 */
export function anonymizeComplaintRecord(complaint = {}, nowMs = Date.now()) {
  const safeComplaint = complaint && typeof complaint === 'object' ? complaint : {}
  const coords = parseCoordinates(safeComplaint)
  const fuzzedLat = coords ? fuzzCoordinate(coords.lat, 3, 90) : null
  const fuzzedLng = coords ? fuzzCoordinate(coords.lng, 3, 180) : null

  const created = parseTimestamp(safeComplaint.createdAt)
  const resolved = parseTimestamp(safeComplaint.resolvedAt)

  return {
    id: safeComplaint.complaintId || safeComplaint.id || 'UNKNOWN',
    title: scrubPiiText(safeComplaint.title || 'Civic Issue'),
    category: safeComplaint.category || 'Other',
    department: safeComplaint.department || 'General Municipal Operations',
    status: safeComplaint.status || 'Pending',
    priority: safeComplaint.priority || safeComplaint.severity || 'Medium',
    wardId: safeComplaint.wardId || safeComplaint.ward || null,
    wardName: safeComplaint.wardName || safeComplaint.wardId || 'Ward',
    zoneName: safeComplaint.zoneName || '',
    latitude: fuzzedLat,
    longitude: fuzzedLng,
    upvotesCount: Math.max(
      Number(safeComplaint.upvotesCount) || 0,
      Number(safeComplaint.endorsementCount) || 0
    ),
    slaBreached: isSlaBreached(safeComplaint, nowMs),
    satisfactionRating: ratingOf(safeComplaint),
    createdAt: created ? new Date(created).toISOString() : null,
    resolvedAt: resolved ? new Date(resolved).toISOString() : null,
  }
}

/**
 * Builds an RFC 7946 GeoJSON FeatureCollection from anonymized complaints.
 */
export function buildPublicComplaintsGeoJson(complaints = [], nowMs = Date.now()) {
  const features = []

  for (const raw of Array.isArray(complaints) ? complaints : []) {
    const clean = anonymizeComplaintRecord(raw, nowMs)
    if (clean.latitude === null || clean.longitude === null) continue

    features.push({
      type: 'Feature',
      id: clean.id,
      geometry: {
        type: 'Point',
        coordinates: [clean.longitude, clean.latitude],
      },
      properties: {
        id: clean.id,
        title: clean.title,
        category: clean.category,
        department: clean.department,
        status: clean.status,
        priority: clean.priority,
        wardId: clean.wardId,
        wardName: clean.wardName,
        upvotesCount: clean.upvotesCount,
        slaBreached: clean.slaBreached,
        createdAt: clean.createdAt,
        resolvedAt: clean.resolvedAt,
      },
    })
  }

  return {
    type: 'FeatureCollection',
    generatedAt: new Date().toISOString(),
    count: features.length,
    features,
  }
}

/**
 * Computes citywide KPIs, Ward Equity Index, and Department Accountability Leaderboard.
 */
export function computeTransparencyMetrics(complaints = [], nowMs = Date.now()) {
  const records = Array.isArray(complaints) ? complaints : []
  const scrubbed = records.map(item => anonymizeComplaintRecord(item, nowMs))
  const city = summarizeComplaints(records, nowMs)
  const deptMap = new Map()
  const wardMap = new Map()
  for (const [index, item] of scrubbed.entries()) {
    if (!deptMap.has(item.department)) deptMap.set(item.department, [])
    deptMap.get(item.department).push(records[index])
    if (!item.wardId) continue
    if (!wardMap.has(item.wardId)) wardMap.set(item.wardId, { total: 0, resolved: 0 })
    const ward = wardMap.get(item.wardId)
    ward.total++
    if (item.status === 'Resolved') ward.resolved++
  }

  const departmentLeaderboard = Array.from(deptMap, ([department, items]) => {
    const metrics = summarizeComplaints(items, nowMs)
    return {
      department, totalIssues: metrics.total, resolvedIssues: metrics.resolved,
      slaComplianceRate: metrics.slaComplianceRate,
      avgResolutionHours: metrics.averageResolutionTimeHours,
      avgSatisfactionStars: metrics.avgRating, ratingCount: metrics.ratedCount,
    }
  }).sort((a, b) => {
    const difference = (b.slaComplianceRate ?? -1) - (a.slaComplianceRate ?? -1)
    return difference || (b.avgSatisfactionStars ?? -1) - (a.avgSatisfactionStars ?? -1)
  })

  // Ward Equity Index (0-100): measures parity of resolution rates across active wards
  const wardRates = Array.from(wardMap.values())
    .filter((w) => w.total > 0)
    .map((w) => (w.resolved / w.total) * 100)

  let wardEquityIndex = null
  if (wardRates.length > 1) {
    const mean = wardRates.reduce((s, v) => s + v, 0) / wardRates.length
    const variance =
      wardRates.reduce((s, v) => s + Math.pow(v - mean, 2), 0) / wardRates.length
    const stdDev = Math.sqrt(variance)
    wardEquityIndex = Math.max(0, Math.min(100, Math.round(100 - stdDev)))
  }

  return {
    scrubbedComplaints: scrubbed,
    totalIssues: city.total,
    totalResolved: city.resolved,
    resolutionRate: city.resolutionRate == null ? null : roundOne(city.resolutionRate),
    avgCitywideResolutionHours: city.averageResolutionTimeHours,
    wardEquityIndex,
    departmentLeaderboard,
  }
}

/**
 * Generates an embeddable HTML iframe snippet for external publications/neighborhood sites.
 */
export function buildEmbedWidgetSnippet({ origin = 'https://civicconnect.gov', wardId = 'WARD-01' } = {}) {
  const cleanOrigin = String(origin || 'https://civicconnect.gov').replace(/\/+$/, '')
  const src = `${cleanOrigin}/transparency/widget?wardId=${encodeURIComponent(wardId)}`
  return `<iframe src="${src}" title="Civic-Connect Ward Health Widget (${wardId})" width="360" height="240" style="border:1px solid #e5e7eb;border-radius:12px;overflow:hidden;" loading="lazy"></iframe>`
}
