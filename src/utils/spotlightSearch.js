import { getDisplayId } from '@/firebase/complaintId'

export const SPOTLIGHT_CATEGORIES = [
  'Potholes & Road Damage',
  'Streetlight Issues',
  'Water Leakage',
  'Garbage & Sanitation',
  'Noise Pollution',
  'Illegal Construction',
  'Traffic Issues',
  'Other',
]

export const SPOTLIGHT_PRIORITIES = ['Critical', 'High', 'Medium', 'Low']

export const SPOTLIGHT_STATUSES = [
  'Pending',
  'In Progress',
  'Resolved',
  'Rejected',
  'Reopened',
]

export const DEFAULT_MUNICIPAL_WARDS = [
  'Ward 1',
  'Ward 2',
  'Ward 3',
  'Ward 4',
  'Ward 5',
  'Ward 6',
  'Ward 7',
  'Ward 8',
  'Ward 9',
  'Ward 10',
  'Ward 11',
  'Ward 12',
]

function getLocationText(location) {
  if (!location) return ''
  if (typeof location === 'string') return location
  if (typeof location === 'object') {
    return String(location.address || location.label || location.name || '')
  }
  return ''
}

function normalizeWardLabel(raw) {
  const str = String(raw || '').trim()
  if (!str) return ''
  const match = /^ward[-\s]*0*(\d+)$/i.exec(str)
  if (match) return `Ward ${Number(match[1])}`
  return str
}

/**
 * Extracts all unique wards from reports data, falling back to standard wards if none are found.
 * @param {Array} reports
 * @returns {string[]}
 */
export function extractAvailableWards(reports = []) {
  const wards = new Set()

  ;(Array.isArray(reports) ? reports : []).forEach((report) => {
    if (!report) return

    for (const field of [report.ward, report.wardName, report.wardId]) {
      if (typeof field === 'string' && field.trim()) {
        wards.add(normalizeWardLabel(field))
      }
    }

    // Inspect address and location fields for ward references like "Ward 4" or "Ward-12"
    const locationStr = `${report.address || ''} ${getLocationText(report.location)}`
    const match = locationStr.match(/Ward[-\s]*\d+/gi)
    if (match) {
      match.forEach((m) => {
        const num = m.replace(/Ward[-\s]*/i, '').trim()
        wards.add(`Ward ${Number(num)}`)
      })
    }
  })

  if (wards.size === 0) {
    return [...DEFAULT_MUNICIPAL_WARDS]
  }

  return Array.from(wards).sort((a, b) => {
    return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
  })
}

/**
 * Normalizes priority value to match one of the standard priorities.
 * @param {string} priority
 * @returns {string}
 */
export function normalizePriority(priority) {
  if (!priority) return ''
  const lower = String(priority).toLowerCase()
  if (lower === 'critical') return 'Critical'
  if (lower === 'high') return 'High'
  if (lower === 'medium') return 'Medium'
  if (lower === 'low') return 'Low'
  return String(priority)
}

/**
 * Checks if a report matches given filters and search text query.
 * @param {Object} report
 * @param {string} search
 * @param {Object} filters - { category, priority, ward, status }
 * @returns {boolean}
 */
export function matchesReport(report, search = '', filters = {}) {
  if (!report) return false

  const { category, priority, ward, status } = filters

  // 1. Category Filter
  if (category && category !== 'all') {
    const reportCategory = (report.category || '').toLowerCase()
    const targetCategory = category.toLowerCase()
    // Support matching both exact and partial category names (e.g., "Road" matches "Potholes & Road Damage")
    const matchesCat =
      reportCategory === targetCategory ||
      reportCategory.includes(targetCategory) ||
      targetCategory.includes(reportCategory)

    if (!matchesCat) return false
  }

  // 2. Priority Filter
  if (priority && priority !== 'all') {
    const reportPriority = (report.priority || '').toLowerCase()
    const targetPriority = priority.toLowerCase()
    if (reportPriority !== targetPriority) return false
  }

  // 3. Status Filter
  if (status && status !== 'all') {
    const reportStatus = (report.status || '').toLowerCase()
    const targetStatus = status.toLowerCase()
    if (reportStatus !== targetStatus) return false
  }

  // 4. Ward Filter
  if (ward && ward !== 'all') {
    const targetWard = ward.toLowerCase()
    const normalizedTarget = normalizeWardLabel(ward).toLowerCase()
    const reportWard = String(report.ward || '').toLowerCase()
    const reportWardName = String(report.wardName || '').toLowerCase()
    const reportWardId = String(report.wardId || '').toLowerCase()
    const reportAddress = String(report.address || '').toLowerCase()
    const reportLocation = getLocationText(report.location).toLowerCase()

    const matchesWard =
      reportWard === targetWard ||
      normalizeWardLabel(reportWard).toLowerCase() === normalizedTarget ||
      reportWard.includes(targetWard) ||
      reportWardName.includes(targetWard) ||
      reportWardId === targetWard ||
      normalizeWardLabel(reportWardId).toLowerCase() === normalizedTarget ||
      reportAddress.includes(targetWard) ||
      reportLocation.includes(targetWard)

    if (!matchesWard) return false
  }

  // 5. Text Search Query Matching (supports multi-token matching across fields)
  const query = String(search || '').trim().toLowerCase()
  if (!query) {
    return true
  }

  const haystack = [
    report.title,
    report.description,
    report.category,
    report.ward,
    report.wardName,
    report.wardId,
    report.address,
    getLocationText(report.location),
    report.status,
    report.priority,
    getDisplayId(report),
    report.complaintId,
    report.id,
    report.department,
  ]
    .filter((v) => v != null && v !== '')
    .map((v) => String(v).toLowerCase())
    .join(' ')

  if (haystack.includes(query)) return true
  const tokens = query.split(/\s+/).filter(Boolean)
  return tokens.length > 1 && tokens.every((tok) => haystack.includes(tok))
}

/**
 * Computes a relevance score for a report against a search query:
 * exact tracking ID > title prefix/substring > category/department/address > description.
 */
export function scoreSpotlightReport(report, search = '') {
  if (!report) return 0
  const query = String(search || '').trim().toLowerCase()
  if (!query) return 1

  const displayId = getDisplayId(report).toLowerCase()
  const complaintId = String(report.complaintId || '').toLowerCase()
  const id = String(report.id || '').toLowerCase()
  const title = String(report.title || '').toLowerCase()
  const address = `${report.address || ''} ${getLocationText(report.location)}`.toLowerCase()
  const desc = String(report.description || '').toLowerCase()

  if (displayId === query || complaintId === query || id === query) return 100
  let score = 0
  if (displayId.includes(query) || complaintId.includes(query)) score += 60
  if (title.startsWith(query)) score += 50
  else if (title.includes(query)) score += 35
  if (address.includes(query)) score += 20
  if (desc.includes(query)) score += 10

  const tokens = query.split(/\s+/).filter(Boolean)
  if (tokens.length > 1) {
    for (const tok of tokens) {
      if (title.includes(tok)) score += 10
      if (address.includes(tok)) score += 6
      if (desc.includes(tok)) score += 3
    }
  }
  return score
}

/**
 * Filters and ranks reports by Spotlight relevance score descending.
 */
export function rankSpotlightReports(reports = [], search = '', filters = {}) {
  if (!Array.isArray(reports)) return []
  return reports
    .filter((r) => matchesReport(r, search, filters))
    .slice()
    .sort((a, b) => scoreSpotlightReport(b, search) - scoreSpotlightReport(a, search))
}

