import type { AggregationConfig, AnomalyConfig, SeverityTier } from './types.js'

/** Bump whenever a change could alter results for the same input. */
export const ALGORITHM_VERSION = 'mad-1.0.0'

const SEVERITY_ORDER = ['LOW', 'MEDIUM', 'HIGH'] as const

/**
 * Starting values, not values tuned on production data.
 *
 * 3.5 is the cut-off Iglewicz and Hoaglin recommend for the modified Z-score.
 * The increase limits add practical significance: in a quiet ward, one or two
 * extra complaints can score highly without being worth an alert.
 */
export const DEFAULT_ANOMALY_CONFIG: AnomalyConfig = Object.freeze({
  historyWindowDays: 28,
  minHistoryDays: 14,
  minObservedCount: 5,
  severityTiers: Object.freeze([
    Object.freeze({ severity: 'LOW', minScore: 3.5, minIncrease: 3, minIncreaseZeroMad: 5 }),
    Object.freeze({ severity: 'MEDIUM', minScore: 5, minIncrease: 5, minIncreaseZeroMad: 8 }),
    Object.freeze({ severity: 'HIGH', minScore: 8, minIncrease: 8, minIncreaseZeroMad: 12 }),
  ] satisfies SeverityTier[]),
})

/** Limits how far back a run can catch up, which also bounds its read cost. */
export const MAX_EVALUATION_DAYS = 7

/** Firestore rejects a query limit above this. */
const MAX_PAGE_SIZE = 10_000

export const DEFAULT_AGGREGATION_CONFIG: AggregationConfig = Object.freeze({
  // Matches the municipal wards in src/utils/wardBoundaries.js, which are in Delhi.
  timeZone: 'Asia/Kolkata',
  evaluationDays: 1,
  pageSize: 500,
  maxDocuments: 10_000,
})

export class AnomalyConfigError extends Error {
  constructor(message: string) {
    super(`Invalid anomaly configuration: ${message}`)
    this.name = 'AnomalyConfigError'
  }
}

function assertPositiveInteger(value: number, name: string) {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new AnomalyConfigError(`${name} must be a positive integer.`)
  }
}

function assertSeverityTiers(tiers: readonly SeverityTier[]) {
  if (!Array.isArray(tiers) || tiers.length !== SEVERITY_ORDER.length ||
      tiers.some((tier, index) => tier?.severity !== SEVERITY_ORDER[index])) {
    throw new AnomalyConfigError(`severityTiers must be ordered ${SEVERITY_ORDER.join(', ')}.`)
  }
  for (const key of ['minScore', 'minIncrease', 'minIncreaseZeroMad'] as const) {
    tiers.forEach((tier, index) => {
      if (!Number.isFinite(tier[key]) || tier[key] <= 0) {
        throw new AnomalyConfigError(`${tier.severity}.${key} must be a positive number.`)
      }
      if (index > 0 && tier[key] < tiers[index - 1][key]) {
        throw new AnomalyConfigError(`${key} must not decrease as severity rises.`)
      }
    })
  }
}

/** Merges overrides with the defaults and rejects unusable settings. */
export function resolveAnomalyConfig(overrides: Partial<AnomalyConfig> = {}): AnomalyConfig {
  const config = { ...DEFAULT_ANOMALY_CONFIG, ...overrides }
  assertPositiveInteger(config.historyWindowDays, 'historyWindowDays')
  assertPositiveInteger(config.minHistoryDays, 'minHistoryDays')
  assertPositiveInteger(config.minObservedCount, 'minObservedCount')
  if (config.minHistoryDays > config.historyWindowDays) {
    throw new AnomalyConfigError('minHistoryDays cannot exceed historyWindowDays.')
  }
  assertSeverityTiers(config.severityTiers)
  return config
}

export function resolveAggregationConfig(overrides: Partial<AggregationConfig> = {}): AggregationConfig {
  const config = { ...DEFAULT_AGGREGATION_CONFIG, ...overrides }
  assertPositiveInteger(config.evaluationDays, 'evaluationDays')
  assertPositiveInteger(config.pageSize, 'pageSize')
  assertPositiveInteger(config.maxDocuments, 'maxDocuments')
  if (config.evaluationDays > MAX_EVALUATION_DAYS) {
    throw new AnomalyConfigError(`evaluationDays cannot exceed ${MAX_EVALUATION_DAYS}.`)
  }
  if (config.pageSize > MAX_PAGE_SIZE) {
    throw new AnomalyConfigError(`pageSize cannot exceed ${MAX_PAGE_SIZE}.`)
  }
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: config.timeZone })
  } catch {
    throw new AnomalyConfigError('timeZone must be a valid IANA timezone.')
  }
  return config
}
