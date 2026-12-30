import { Router } from 'express'
import type { Firestore } from 'firebase-admin/firestore'
import { getAdminFirestore } from '../admin.js'
import {
  ALERT_STATUSES,
  AlertNotFoundError,
  InvalidStatusTransitionError,
  REVIEW_STATUSES,
  isAlertId,
  type AlertStatus,
  type AnomalyAlertStore,
  type ReviewStatus,
} from '../anomaly/alerts.js'
import { createFirestoreAlertStore } from '../anomaly/alertStore.js'
import { MAX_EVALUATION_DAYS } from '../anomaly/config.js'
import { runDetection } from '../anomaly/service.js'
import { ApiError, requireAuth } from '../middleware/auth.js'
import { createSlidingWindowRateLimiter } from '../middleware/rateLimit.js'

export const DEFAULT_ALERT_LIMIT = 50
export const MAX_ALERT_LIMIT = 100

/** One detection run can read thousands of documents, so runs are limited per administrator. */
const DETECTION_RUNS_PER_MINUTE = 5

export interface AnomaliesRouterDependencies {
  getDb: () => Firestore
  getStore: () => AnomalyAlertStore
  now?: () => Date
}

function invalidRequest(message: string): ApiError {
  return new ApiError(400, message, 'invalid_request')
}

function isOneOf<T extends string>(values: readonly T[], value: unknown): value is T {
  return (values as readonly unknown[]).includes(value)
}

function parseListQuery(query: Record<string, unknown>): { status?: AlertStatus; limit: number } {
  const { status, limit = String(DEFAULT_ALERT_LIMIT) } = query
  if (status !== undefined && !isOneOf(ALERT_STATUSES, status)) {
    throw invalidRequest(`status must be one of: ${ALERT_STATUSES.join(', ')}.`)
  }
  if (typeof limit !== 'string' || !/^\d{1,3}$/.test(limit) || Number(limit) < 1 || Number(limit) > MAX_ALERT_LIMIT) {
    throw invalidRequest(`limit must be a whole number from 1 to ${MAX_ALERT_LIMIT}.`)
  }
  return { status, limit: Number(limit) }
}

/** Rejects unknown fields so a caller is never misled into thinking one took effect. */
function parseBody(body: unknown, allowedFields: readonly string[]): Record<string, unknown> {
  if (body === undefined) return {}
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw invalidRequest('The request body must be a JSON object.')
  }
  if (Object.keys(body).some(key => !allowedFields.includes(key))) {
    throw invalidRequest(`Only these fields are allowed: ${allowedFields.join(', ')}.`)
  }
  return body as Record<string, unknown>
}

function parseDetectionBody(body: unknown): { evaluationDays?: number } {
  const { evaluationDays } = parseBody(body, ['evaluationDays'])
  if (evaluationDays === undefined) return {}
  if (typeof evaluationDays !== 'number' || !Number.isInteger(evaluationDays) ||
      evaluationDays < 1 || evaluationDays > MAX_EVALUATION_DAYS) {
    throw invalidRequest(`evaluationDays must be a whole number from 1 to ${MAX_EVALUATION_DAYS}.`)
  }
  return { evaluationDays }
}

function parseReviewStatus(body: unknown): ReviewStatus {
  const { status } = parseBody(body, ['status'])
  if (!isOneOf(REVIEW_STATUSES, status)) {
    throw invalidRequest(`status must be one of: ${REVIEW_STATUSES.join(', ')}.`)
  }
  return status
}

/** Unrecognised errors pass through and become a generic 500 in the shared handler. */
function toApiError(error: unknown): unknown {
  if (error instanceof AlertNotFoundError) return new ApiError(404, error.message, 'anomaly_not_found')
  if (error instanceof InvalidStatusTransitionError) {
    return new ApiError(409, error.message, 'invalid_status_transition')
  }
  return error
}

export function createAnomaliesRouter({
  getDb,
  getStore,
  now = () => new Date(),
}: AnomaliesRouterDependencies): Router {
  const router = Router()
  router.use(requireAuth(['admin']))

  router.get('/', async (req, res, next) => {
    try {
      const filter = parseListQuery(req.query)
      const store = getStore()
      const [alerts, activeCounts] = await Promise.all([store.list(filter), store.countActive()])
      return res.json({ success: true, data: { alerts, activeCounts } })
    } catch (error) {
      return next(toApiError(error))
    }
  })

  const limitDetectionRuns = createSlidingWindowRateLimiter({
    windowMs: 60_000,
    maxRequests: DETECTION_RUNS_PER_MINUTE,
  })
  router.post('/detect', limitDetectionRuns, async (req, res, next) => {
    try {
      const options = parseDetectionBody(req.body)
      const store = getStore()
      const data = await runDetection({ db: getDb(), store, now: now(), ...options })
      return res.json({ success: true, data })
    } catch (error) {
      return next(toApiError(error))
    }
  })

  router.patch('/:id/status', async (req, res, next) => {
    try {
      const { id } = req.params
      if (!isAlertId(id)) throw invalidRequest('The anomaly ID is not valid.')
      const status = parseReviewStatus(req.body)
      // requireAuth has verified the token, so the reviewer never comes from the request body.
      const reviewerUid = req.user?.uid
      if (!reviewerUid) throw new ApiError(401, 'A valid Bearer token is required.', 'unauthenticated')
      const alert = await getStore().review(id, status, reviewerUid, now())
      return res.json({ success: true, data: { alert } })
    } catch (error) {
      return next(toApiError(error))
    }
  })

  return router
}

export const anomaliesRouter = createAnomaliesRouter({
  getDb: getAdminFirestore,
  getStore: () => createFirestoreAlertStore(getAdminFirestore()),
})
