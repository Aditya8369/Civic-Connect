import crypto from 'node:crypto'
import type { AnomalyResult, AnomalySeverity } from './types.js'

export const ALERT_STATUSES = ['new', 'acknowledged', 'resolved', 'dismissed'] as const
export type AlertStatus = (typeof ALERT_STATUSES)[number]

/** Statuses an administrator can set. Only detection creates `new` alerts. */
export const REVIEW_STATUSES = ['acknowledged', 'resolved', 'dismissed'] as const
export type ReviewStatus = (typeof REVIEW_STATUSES)[number]

/** Closed alerts can be reopened only to `acknowledged`, since someone has already seen them. */
const ALLOWED_TRANSITIONS: Record<AlertStatus, readonly ReviewStatus[]> = {
  new: ['acknowledged', 'resolved', 'dismissed'],
  acknowledged: ['resolved', 'dismissed'],
  resolved: ['acknowledged'],
  dismissed: ['acknowledged'],
}

/** A detected anomaly that is ready to be stored. It has no review status yet. */
export interface AlertDraft extends Omit<AnomalyResult, 'status'> {
  id: string
  wardName: string | null
  timeZone: string
}

/** A stored alert as the API returns it. Times are ISO 8601 strings. */
export interface AnomalyAlert extends AlertDraft {
  status: AlertStatus
  firstDetectedAt: string
  lastDetectedAt: string
  reviewedBy: string | null
  reviewedAt: string | null
}

/** Alerts that still need attention: `new` and `acknowledged`. */
export type ActiveAlertCounts = Record<AnomalySeverity, number> & { total: number }

export interface AnomalyAlertStore {
  /** Newest target day first. */
  list(filter: { status?: AlertStatus; limit: number }): Promise<AnomalyAlert[]>
  countActive(): Promise<ActiveAlertCounts>
  /** Creates or refreshes alerts by ID and must never change a review decision. */
  save(drafts: readonly AlertDraft[], detectedAt: Date): Promise<{ created: number; updated: number }>
  /** Throws AlertNotFoundError or InvalidStatusTransitionError. */
  review(id: string, status: ReviewStatus, reviewerUid: string, reviewedAt: Date): Promise<AnomalyAlert>
}

export class AlertNotFoundError extends Error {
  constructor() {
    super('Anomaly alert not found.')
    this.name = 'AlertNotFoundError'
  }
}

export class InvalidStatusTransitionError extends Error {
  constructor(from: AlertStatus, to: ReviewStatus) {
    super(`An alert cannot change from ${from} to ${to}.`)
    this.name = 'InvalidStatusTransitionError'
  }
}

/** Returns false when nothing would change, so a repeated request is harmless. */
export function requiresStatusChange(from: AlertStatus, to: ReviewStatus): boolean {
  if (from === to) return false
  if (!ALLOWED_TRANSITIONS[from].includes(to)) throw new InvalidStatusTransitionError(from, to)
  return true
}

const ALERT_ID_PATTERN = /^[0-9a-f]{40}$/

/**
 * One ID per ward, category and day, so repeated runs address the same alert.
 * Hashing keeps free-text wards and categories out of the document path.
 */
export function createAlertId(wardId: string, category: string, targetDate: string): string {
  return crypto.createHash('sha256').update(JSON.stringify([wardId, category, targetDate])).digest('hex').slice(0, 40)
}

export function isAlertId(value: unknown): value is string {
  return typeof value === 'string' && ALERT_ID_PATTERN.test(value)
}
