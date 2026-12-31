/**
 * Explainable statistical anomaly detection for daily complaint counts.
 *
 * This is a rule-based statistical method, not a trained model. It is pure and
 * deterministic: no clock, randomness, I/O or Firebase dependency.
 */
import { formatDate, parseDate } from './calendar.js'
import { ALGORITHM_VERSION, resolveAnomalyConfig } from './config.js'
import type {
  AnomalyConfig,
  AnomalyInput,
  AnomalySeverity,
  Baseline,
  DailyCount,
  DetectionResult,
  NormalReason,
} from './types.js'

/**
 * Scales MAD so the score is comparable to a standard Z-score: for normally
 * distributed data, MAD is about 0.6745 standard deviations.
 */
const MAD_SCALE = 0.6745

const DAY_MS = 86_400_000

export function median(values: readonly number[]): number {
  if (values.length === 0) throw new RangeError('median requires at least one value.')
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

/** Median of the absolute distances from `center`. */
export function medianAbsoluteDeviation(values: readonly number[], center = median(values)): number {
  return median(values.map(value => Math.abs(value - center)))
}

/** Returns null when MAD is zero, because the score is then undefined. */
export function modifiedZScore(value: number, center: number, mad: number): number | null {
  if (mad === 0) return null
  // Classifying the rounded score keeps severity consistent with the stored value.
  return round((MAD_SCALE * (value - center)) / mad, 4)
}

function round(value: number, decimals: number): number {
  const factor = 10 ** decimals
  return Math.round(value * factor) / factor
}

function isValidCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

/**
 * Keeps valid days inside the window. A date that appears more than once is
 * ambiguous, so every copy is dropped instead of letting input order decide.
 */
function selectHistory(history: readonly DailyCount[], startMs: number, endMs: number) {
  const byDate = new Map<number, number[]>()
  let excluded = 0

  for (const entry of history) {
    const ms = parseDate(entry?.date)
    if (ms === null) {
      excluded += 1
      continue
    }
    if (ms < startMs || ms > endMs) continue
    byDate.set(ms, [...(byDate.get(ms) ?? []), entry.count])
  }

  const counts: number[] = []
  for (const dayCounts of byDate.values()) {
    if (dayCounts.length === 1 && isValidCount(dayCounts[0])) counts.push(dayCounts[0])
    else excluded += dayCounts.length
  }
  return { counts, excluded }
}

function classifySeverity(
  increase: number,
  score: number | null,
  config: AnomalyConfig
): AnomalySeverity | null {
  let severity: AnomalySeverity | null = null
  for (const tier of config.severityTiers) {
    const meetsTier = score === null
      ? increase >= tier.minIncreaseZeroMad
      : score >= tier.minScore && increase >= tier.minIncrease
    if (meetsTier) severity = tier.severity
  }
  return severity
}

function complaints(count: number): string {
  return `${count} ${count === 1 ? 'complaint' : 'complaints'}`
}

function describeEvidence(observed: number, increase: number, score: number | null, baseline: Baseline) {
  const { median: center, mad, sampleSize } = baseline
  const comparison = `${complaints(observed)} received, against a median of ${round(center, 2)} ` +
    `per day over ${sampleSize} observed days (${increase >= 0 ? '+' : ''}${round(increase, 2)}).`
  const statistic = score === null
    ? 'The historical MAD is 0, so no modified Z-score exists and the increase over the median was used instead.'
    : `The modified Z-score is ${round(score, 2)} (MAD ${round(mad, 2)}).`
  return `${comparison} ${statistic}`
}

const NORMAL_EXPLANATIONS: Record<NormalReason, string> = {
  no_increase: 'Not flagged: the count is not above the historical median.',
  below_minimum_count: 'Not flagged: the count is below the minimum needed for an alert.',
  below_thresholds: 'Not flagged: the increase does not meet the lowest severity limits.',
}

/** Judges one ward and category on one completed day against its own history. */
export function detectAnomaly(
  input: AnomalyInput,
  configOverrides: Partial<AnomalyConfig> = {}
): DetectionResult {
  const config = resolveAnomalyConfig(configOverrides)
  const { wardId, category, targetDate, observedCount, history } = input
  const identity = { algorithmVersion: ALGORITHM_VERSION, wardId, category, targetDate }

  const targetMs = parseDate(targetDate)
  if (targetMs === null) {
    return {
      ...identity,
      status: 'invalid_input',
      reason: 'invalid_target_date',
      explanation: 'Not evaluated: the target date is not a valid YYYY-MM-DD date.',
    }
  }
  if (!isValidCount(observedCount)) {
    return {
      ...identity,
      status: 'invalid_input',
      reason: 'invalid_observed_count',
      explanation: 'Not evaluated: the observed count is not a non-negative whole number.',
    }
  }

  // The window ends the day before the target so a spike cannot raise its own baseline.
  const startMs = targetMs - config.historyWindowDays * DAY_MS
  const endMs = targetMs - DAY_MS
  const { counts, excluded } = selectHistory(history, startMs, endMs)

  if (counts.length < config.minHistoryDays) {
    return {
      ...identity,
      status: 'insufficient_history',
      observedCount,
      sampleSize: counts.length,
      requiredSampleSize: config.minHistoryDays,
      excludedObservations: excluded,
      explanation: `Not evaluated: only ${counts.length} usable days of history are available ` +
        `and ${config.minHistoryDays} are required.`,
    }
  }

  const center = median(counts)
  const mad = medianAbsoluteDeviation(counts, center)
  const baseline: Baseline = {
    median: center,
    mean: round(counts.reduce((sum, count) => sum + count, 0) / counts.length, 4),
    mad,
    sampleSize: counts.length,
    windowStart: formatDate(startMs),
    windowEnd: formatDate(endMs),
  }
  const increase = observedCount - center
  const score = modifiedZScore(observedCount, center, mad)
  const evidence = describeEvidence(observedCount, increase, score, baseline)
  const evaluated = {
    ...identity,
    observedCount,
    baseline,
    increase,
    method: score === null ? 'zero_mad_fallback' as const : 'modified_z_score' as const,
    score,
    excludedObservations: excluded,
  }
  const normal = (reason: NormalReason): DetectionResult => ({
    ...evaluated,
    status: 'normal',
    reason,
    explanation: `${evidence} ${NORMAL_EXPLANATIONS[reason]}`,
  })

  if (increase <= 0) return normal('no_increase')
  if (observedCount < config.minObservedCount) return normal('below_minimum_count')
  const severity = classifySeverity(increase, score, config)
  if (severity === null) return normal('below_thresholds')

  return {
    ...evaluated,
    status: 'anomaly',
    severity,
    explanation: `${evidence} Flagged as ${severity}.`,
  }
}
