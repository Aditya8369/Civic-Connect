export const DEFAULT_MAINTENANCE_INTERVALS_DAYS = Object.freeze({
  Streetlight: 90,
  Road: 180,
  Drainage: 60,
  'Water Pipeline': 120,
  Sanitation: 30,
  'Municipal Facility': 90,
  Other: 120,
})

const CONDITION_WEIGHT = Object.freeze({
  Critical: 50,
  Poor: 35,
  Fair: 15,
  Good: 5,
  Excellent: 0,
})

const MS_PER_DAY = 1000 * 60 * 60 * 24

function toValidDate(value) {
  if (value === null || value === undefined || value === '') return null
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

export function daysBetween(fromIso, toDate = new Date()) {
  const from = toValidDate(fromIso)
  const to = toValidDate(toDate)
  if (!from || !to) return null
  return Math.max(0, Math.floor((to.getTime() - from.getTime()) / MS_PER_DAY))
}

export function computeNextDueDate(lastMaintenanceDate, intervalDays = 90) {
  const parsedInterval = Number(intervalDays)
  if (!Number.isFinite(parsedInterval) || parsedInterval <= 0) {
    return null
  }

  const base =
    lastMaintenanceDate === undefined || lastMaintenanceDate === null
      ? new Date()
      : toValidDate(lastMaintenanceDate)
  if (!base) return null

  const next = new Date(base.getTime() + parsedInterval * MS_PER_DAY)
  if (Number.isNaN(next.getTime())) return null
  return next.toISOString().slice(0, 10)
}

export function buildMaintenanceIdempotencyKey(scheduleId, dueDate) {
  const normalizedScheduleId =
    typeof scheduleId === 'number' && Number.isFinite(scheduleId)
      ? String(scheduleId)
      : typeof scheduleId === 'string'
        ? scheduleId.trim()
        : ''
  if (!normalizedScheduleId) {
    throw new Error('A valid scheduleId is required to build an idempotency key.')
  }

  const normalizedDueDate = typeof dueDate === 'string' ? dueDate.trim() : ''
  if (!normalizedDueDate || !toValidDate(normalizedDueDate)) {
    throw new Error('A valid dueDate is required to build an idempotency key.')
  }

  return `pm-${normalizedScheduleId}-${normalizedDueDate}`
}

export function scoreAssetForMaintenance(asset, config = {}, now = new Date()) {
  const safeAsset = asset && typeof asset === 'object' ? asset : {}
  const safeConfig = config && typeof config === 'object' ? config : {}

  const rawInterval =
    Number(safeConfig.intervalDays) ||
    Number(safeAsset.maintenanceIntervalDays) ||
    DEFAULT_MAINTENANCE_INTERVALS_DAYS[safeAsset.category] ||
    90
  const intervalDays =
    Number.isFinite(rawInterval) && rawInterval > 0 ? rawInterval : 90

  const repairCount = Array.isArray(safeAsset.repairHistory)
    ? safeAsset.repairHistory.filter(Boolean).length
    : 0
  const complaintCount = Array.isArray(safeAsset.linkedComplaintIds)
    ? safeAsset.linkedComplaintIds.filter(Boolean).length
    : 0
  const elapsedDays = daysBetween(safeAsset.lastMaintenanceDate, now)
  const conditionScore = CONDITION_WEIGHT[safeAsset.condition] ?? 10

  let score = conditionScore
  const reasons = []

  if (conditionScore >= 35) {
    reasons.push(`Condition is ${safeAsset.condition}`)
  }
  if (complaintCount >= 3) {
    score += Math.min(30, complaintCount * 5)
    reasons.push(`${complaintCount} recurring linked complaints`)
  }
  if (repairCount >= 2) {
    score += Math.min(20, repairCount * 4)
    reasons.push(`${repairCount} historical repairs`)
  }
  if (elapsedDays !== null && elapsedDays >= intervalDays) {
    score += 30
    reasons.push(`${elapsedDays} days since last maintenance (interval: ${intervalDays}d)`)
  } else if (elapsedDays === null) {
    score += 15
    reasons.push('No recorded maintenance date')
  }

  const normalizedScore = Math.max(0, Math.min(100, Number.isFinite(score) ? score : 0))
  const threshold = Number.isFinite(Number(safeConfig.threshold)) ? Number(safeConfig.threshold) : 40
  const recommended = normalizedScore >= threshold

  return {
    assetId: safeAsset.id || safeAsset.assetId,
    assetCode: safeAsset.assetId || safeAsset.id,
    assetName: safeAsset.name,
    category: safeAsset.category,
    department: safeAsset.department || '',
    wardId: safeAsset.wardId || '',
    wardName: safeAsset.wardName || safeAsset.wardId || '',
    intervalDays,
    elapsedDays,
    score: normalizedScore,
    recommended,
    priority: normalizedScore >= 75 ? 'Critical' : normalizedScore >= 55 ? 'High' : 'Medium',
    reasons,
    suggestedDueDate: computeNextDueDate(safeAsset.lastMaintenanceDate, intervalDays),
  }
}

export function generateMaintenanceRecommendations(assets = [], options = {}, now = new Date()) {
  if (!Array.isArray(assets)) return []
  return assets
    .filter((asset) => asset && asset.status !== 'Archived')
    .map((asset) => scoreAssetForMaintenance(asset, options, now))
    .filter((item) => item.recommended)
    .sort((a, b) => b.score - a.score)
}
