const TRENDING_STATUSES = new Set([
  'Pending',
  'In Progress',
  'Reopened',
])

function getTimestampMs(createdAt) {
  if (typeof createdAt?.toMillis === 'function') {
    return createdAt.toMillis()
  }

  if (typeof createdAt?.toDate === 'function') {
    return createdAt.toDate().getTime()
  }

  if (createdAt instanceof Date) return createdAt.getTime()

  if (typeof createdAt === 'number') {
    return createdAt < 1e11 ? createdAt * 1000 : createdAt
  }

  if (typeof createdAt === 'string') {
    return new Date(createdAt).getTime()
  }

  if (typeof createdAt?.seconds === 'number') {
    return createdAt.seconds * 1000
  }

  return NaN
}

function getUpvoteCount(issue) {
  if (!issue || typeof issue !== 'object') return 0
  if (
    typeof issue.upvotesCount === 'number' &&
    Number.isFinite(issue.upvotesCount)
  ) {
    return Math.max(0, issue.upvotesCount)
  }

  return Array.isArray(issue.upvotedBy) ? issue.upvotedBy.length : 0
}

export function getTrendingScore(issue, now = Date.now(), options = {}) {
  if (!issue || typeof issue !== 'object') return 0
  const createdAtMs = getTimestampMs(issue.createdAt)

  if (!Number.isFinite(createdAtMs)) return 0

  const gravity = Number.isFinite(options?.gravity) ? Math.max(0.1, options.gravity) : 1.5
  const offsetHours = Number.isFinite(options?.offsetHours) ? Math.max(0.1, options.offsetHours) : 2
  const ageInHours = Math.max(0, now - createdAtMs) / 3600000
  const baseScore = getUpvoteCount(issue) / (ageInHours + offsetHours) ** gravity

  const priorityKey = String(issue.priority || issue.severity || '').trim().toLowerCase()
  const multiplier =
    options?.priorityWeights && typeof options.priorityWeights[priorityKey] === 'number'
      ? Math.max(0, options.priorityWeights[priorityKey])
      : 1

  return baseScore * multiplier
}

export function sortTrendingIssues(issues, now = Date.now(), options = {}) {
  if (!Array.isArray(issues)) return []

  const allowedStatuses = options?.statuses instanceof Set ? options.statuses : TRENDING_STATUSES

  return issues
    .filter((issue) => issue && allowedStatuses.has(issue.status))
    .slice()
    .sort((a, b) => {
      const scoreDiff = getTrendingScore(b, now, options) - getTrendingScore(a, now, options)
      if (scoreDiff !== 0) return scoreDiff

      const rawA = getTimestampMs(a.createdAt)
      const rawB = getTimestampMs(b.createdAt)
      const tsA = Number.isFinite(rawA) ? rawA : -Infinity
      const tsB = Number.isFinite(rawB) ? rawB : -Infinity
      if (tsB !== tsA) return tsB - tsA

      const upvoteDiff = getUpvoteCount(b) - getUpvoteCount(a)
      if (upvoteDiff !== 0) return upvoteDiff

      if (options?.deterministicTieBreak) {
        return String(a.id || '').localeCompare(String(b.id || ''))
      }
      return 0
    })
}
