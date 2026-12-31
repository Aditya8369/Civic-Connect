import { auth } from './services'
import { ANOMALY_LIST_LIMIT } from '@/config/anomalyDetection'
import { resolveApiBaseUrl } from '@/config/api'

const ANOMALIES_PATH = '/api/v1/anomalies'

export class AnomalyApiError extends Error {
  constructor(message, code) {
    super(message)
    this.name = 'AnomalyApiError'
    this.code = code
  }
}

/**
 * The API accepts only the signed role claim, while this app also accepts a role
 * stored in the user's profile, so an administrator can see the page and still
 * be refused.
 */
const PERMISSION_MESSAGE =
  'Your account does not have the administrator claim this feature needs. If it was added recently, sign out and back in. Otherwise, ask a project maintainer to add it.'

async function callApi(path, { method = 'GET', body } = {}) {
  const user = auth.currentUser
  if (!user) throw new AnomalyApiError('Sign in again to continue.', 'unauthenticated')
  const token = await user.getIdToken()

  let response
  try {
    response = await fetch(`${resolveApiBaseUrl(import.meta.env)}${ANOMALIES_PATH}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
  } catch {
    throw new AnomalyApiError('The anomaly service could not be reached. Check your connection and try again.', 'network_error')
  }

  const payload = await response.json().catch(() => null)
  if (response.ok && payload?.success === true) return payload.data

  const code = payload?.error?.code || 'unexpected_response'
  const message = code === 'permission_denied' ? PERMISSION_MESSAGE : payload?.error?.message
  throw new AnomalyApiError(message || 'The anomaly service returned an unexpected response.', code)
}

/** Returns `{ alerts, activeCounts }`, newest day first. */
export function fetchAnomalies({ status = 'all' } = {}) {
  const query = new URLSearchParams({ limit: String(ANOMALY_LIST_LIMIT) })
  if (status !== 'all') query.set('status', status)
  return callApi(`?${query}`)
}

/** Checks the most recent completed days and returns a summary of the run. */
export function runAnomalyDetection(evaluationDays) {
  return callApi('/detect', { method: 'POST', body: { evaluationDays } })
}

export async function updateAnomalyStatus(id, status) {
  const { alert } = await callApi(`/${encodeURIComponent(id)}/status`, { method: 'PATCH', body: { status } })
  return alert
}
