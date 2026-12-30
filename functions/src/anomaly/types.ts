export type AnomalySeverity = 'LOW' | 'MEDIUM' | 'HIGH'

/** Complaints received on one local calendar day (`YYYY-MM-DD`). */
export interface DailyCount {
  date: string
  count: number
}

export interface SeverityTier {
  severity: AnomalySeverity
  /** Minimum modified Z-score. Used only when MAD > 0. */
  minScore: number
  /** Minimum complaints above the median. Used only when MAD > 0. */
  minIncrease: number
  /** Minimum complaints above the median when MAD = 0 and no score exists. */
  minIncreaseZeroMad: number
}

export interface AnomalyConfig {
  /** Number of calendar days before the target day that form the baseline. */
  historyWindowDays: number
  /** Fewest usable observed days needed to judge the target day. */
  minHistoryDays: number
  /** Fewest complaints on the target day that can ever raise an alert. */
  minObservedCount: number
  /** Severity tiers ordered from least to most severe. */
  severityTiers: readonly SeverityTier[]
}

export interface AggregationConfig {
  /** IANA timezone that decides which calendar day a complaint belongs to. */
  timeZone: string
  /** Number of most recent completed days to judge, from 1 to 7. */
  evaluationDays: number
  /** Complaints read per Firestore query. */
  pageSize: number
  /** Upper limit on complaints read in one run. */
  maxDocuments: number
}

export interface AnomalyInput {
  wardId: string
  category: string
  targetDate: string
  observedCount: number
  /**
   * Days that were actually observed, including genuine zero-complaint days.
   * Omit days whose count is unknown: the engine never fills gaps with zeros.
   */
  history: readonly DailyCount[]
}

export interface Baseline {
  median: number
  mean: number
  mad: number
  /** Usable observed days behind these statistics. */
  sampleSize: number
  windowStart: string
  windowEnd: string
}

export type DetectionMethod = 'modified_z_score' | 'zero_mad_fallback'

export type NormalReason = 'no_increase' | 'below_minimum_count' | 'below_thresholds'

interface ResultBase {
  algorithmVersion: string
  wardId: string
  category: string
  targetDate: string
  explanation: string
}

interface EvaluatedResult extends ResultBase {
  observedCount: number
  baseline: Baseline
  /** Complaints above (or below, when negative) the historical median. */
  increase: number
  method: DetectionMethod
  /** Modified Z-score, or null when MAD = 0 makes it undefined. */
  score: number | null
  /** In-window history entries ignored because they were malformed. */
  excludedObservations: number
}

export interface AnomalyResult extends EvaluatedResult {
  status: 'anomaly'
  severity: AnomalySeverity
}

export interface NormalResult extends EvaluatedResult {
  status: 'normal'
  reason: NormalReason
}

export interface InsufficientHistoryResult extends ResultBase {
  status: 'insufficient_history'
  observedCount: number
  sampleSize: number
  requiredSampleSize: number
  excludedObservations: number
}

export interface InvalidInputResult extends ResultBase {
  status: 'invalid_input'
  reason: 'invalid_target_date' | 'invalid_observed_count'
}

export type DetectionResult =
  | AnomalyResult
  | NormalResult
  | InsufficientHistoryResult
  | InvalidInputResult
