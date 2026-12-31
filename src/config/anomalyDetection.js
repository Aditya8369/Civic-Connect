/** Review statuses, matching ALERT_STATUSES in functions/src/anomaly/alerts.ts. */
export const ANOMALY_STATUSES = [
  { id: 'new', label: 'New', badgeVariant: 'default' },
  { id: 'acknowledged', label: 'Acknowledged', badgeVariant: 'warning' },
  { id: 'resolved', label: 'Resolved', badgeVariant: 'success' },
  { id: 'dismissed', label: 'Dismissed', badgeVariant: 'secondary' },
]

export const ANOMALY_STATUS_MAP = Object.fromEntries(ANOMALY_STATUSES.map((s) => [s.id, s]))

export const ANOMALY_SEVERITY_MAP = {
  HIGH: { label: 'High', badgeVariant: 'destructive' },
  MEDIUM: { label: 'Medium', badgeVariant: 'warning' },
  LOW: { label: 'Low', badgeVariant: 'secondary' },
}

const RESOLVE = { status: 'resolved', label: 'Resolve' }
const DISMISS = { status: 'dismissed', label: 'Dismiss' }
const REOPEN = { status: 'acknowledged', label: 'Reopen' }

/** Actions offered for each status. The server enforces the same transitions. */
export const ANOMALY_ACTIONS = {
  new: [{ status: 'acknowledged', label: 'Acknowledge' }, RESOLVE, DISMISS],
  acknowledged: [RESOLVE, DISMISS],
  resolved: [REOPEN],
  dismissed: [REOPEN],
}

export const DETECTION_RANGES = [
  { days: 1, label: 'Yesterday' },
  { days: 3, label: 'Last 3 days' },
  { days: 7, label: 'Last 7 days' },
]

/** The largest list the API returns. */
export const ANOMALY_LIST_LIMIT = 100

export const ANOMALY_DISCLAIMER =
  'Alerts come from a statistical comparison with each ward’s own recent history. They show that complaints rose unusually, not why. Confirm the cause before acting.'
