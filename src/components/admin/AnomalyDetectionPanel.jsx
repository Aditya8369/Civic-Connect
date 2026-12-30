import { useEffect, useState } from 'react'
import { toast } from 'react-hot-toast'
import { AlertTriangle, Info, RefreshCw, Search } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import {
  ANOMALY_ACTIONS,
  ANOMALY_DISCLAIMER,
  ANOMALY_LIST_LIMIT,
  ANOMALY_SEVERITY_MAP,
  ANOMALY_STATUSES,
  ANOMALY_STATUS_MAP,
  DETECTION_RANGES,
} from '@/config/anomalyDetection'
import { fetchAnomalies, runAnomalyDetection, updateAnomalyStatus } from '@/firebase/anomalyDetection'

const CARD_CLASS = 'rounded-xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900'
const SELECT_CLASS =
  'h-9 rounded-lg border border-gray-300 bg-white px-3 text-sm dark:border-gray-700 dark:bg-gray-900 dark:text-white'

/** `day` is a calendar date without a time, so it must not shift with the viewer's timezone. */
function formatDay(day) {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString(undefined, { dateStyle: 'medium', timeZone: 'UTC' })
}

function formatTime(iso) {
  return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

function plural(count, noun) {
  return `${count} ${noun}${count === 1 ? '' : 's'}`
}

function ActiveCounts({ counts }) {
  const items = [
    { label: 'Active Anomalies', value: counts?.total, color: 'text-gray-900 dark:text-white' },
    { label: 'High Severity', value: counts?.HIGH, color: 'text-red-600 dark:text-red-400' },
    { label: 'Medium Severity', value: counts?.MEDIUM, color: 'text-amber-600 dark:text-amber-400' },
    { label: 'Low Severity', value: counts?.LOW, color: 'text-gray-600 dark:text-gray-300' },
  ]
  return (
    <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {items.map((item) => (
        <div key={item.label} className={`${CARD_CLASS} p-4`}>
          <dt className="text-xs font-medium text-gray-500 dark:text-gray-400">{item.label}</dt>
          <dd className={`mt-1 text-2xl font-bold ${item.color}`}>{item.value ?? '—'}</dd>
        </div>
      ))}
    </dl>
  )
}

/** Says what the run could not check, so "no new alerts" is never mistaken for "all clear". */
function DetectionSummary({ summary }) {
  const { outcomes, skippedComplaints, uncoveredTargetDates } = summary
  const checked = outcomes.anomaly + outcomes.normal
  const skipped = Object.values(skippedComplaints).reduce((sum, count) => sum + count, 0)
  const gaps = [
    outcomes.insufficient_history > 0 &&
      `${plural(outcomes.insufficient_history, 'ward and category check')} skipped: not enough history yet.`,
    uncoveredTargetDates.length > 0 &&
      `Not checked because complaint data is incomplete: ${uncoveredTargetDates.map(formatDay).join(', ')}.`,
    summary.truncated && 'The read limit was reached, so older history was left out.',
    skipped > 0 && `${plural(skipped, 'complaint')} ignored: missing ward, category or valid date.`,
  ].filter(Boolean)

  return (
    <div role="status" className={`${CARD_CLASS} px-4 py-3 text-sm text-gray-700 dark:text-gray-300`}>
      <p>
        <span className="font-semibold text-gray-900 dark:text-white">Detection finished.</span>{' '}
        {plural(checked, 'ward and category check')} completed, {plural(summary.alertsCreated, 'new alert')},{' '}
        {summary.alertsUpdated} updated.
      </p>
      {gaps.length > 0 && (
        <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-xs text-amber-800 dark:text-amber-300">
          {gaps.map((gap) => <li key={gap}>{gap}</li>)}
        </ul>
      )}
    </div>
  )
}

function Figure({ label, children }) {
  return (
    <div>
      <dt className="text-xs text-gray-500 dark:text-gray-400">{label}</dt>
      <dd className="mt-0.5 text-sm font-semibold text-gray-900 dark:text-white">{children}</dd>
    </div>
  )
}

function AnomalyCard({ alert, busy, onReview }) {
  const severity = ANOMALY_SEVERITY_MAP[alert.severity]
  const status = ANOMALY_STATUS_MAP[alert.status]
  const { baseline } = alert
  const ward = alert.wardName ? `${alert.wardName} (${alert.wardId})` : alert.wardId

  return (
    <article className={`${CARD_CLASS} p-4`} aria-label={`${alert.category}, ${ward}, ${formatDay(alert.targetDate)}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold text-gray-900 first-letter:uppercase dark:text-white">{alert.category}</h3>
          <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">{ward} &bull; {formatDay(alert.targetDate)}</p>
        </div>
        <div className="flex gap-1.5">
          <Badge variant={severity.badgeVariant}>{severity.label} severity</Badge>
          <Badge variant={status.badgeVariant}>{status.label}</Badge>
        </div>
      </div>

      <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Figure label="Complaints that day">{alert.observedCount}</Figure>
        <Figure label="Usual per day (median)">{baseline.median}</Figure>
        <Figure label="Anomaly score">{alert.score === null ? 'Not available' : alert.score.toFixed(2)}</Figure>
        <Figure label="Detected">{formatTime(alert.firstDetectedAt)}</Figure>
      </dl>

      <div className="mt-3 rounded-lg bg-gray-50 px-3 py-2 text-xs text-gray-700 dark:bg-gray-800/60 dark:text-gray-300">
        <p className="font-semibold text-gray-900 dark:text-white">Why this was flagged</p>
        <p className="mt-0.5">{alert.explanation}</p>
        <p className="mt-1 text-gray-500 dark:text-gray-400">
          Baseline: {formatDay(baseline.windowStart)} to {formatDay(baseline.windowEnd)}, average {baseline.mean.toFixed(1)} per day.
        </p>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-gray-500 dark:text-gray-400">
          {alert.reviewedAt ? `Last reviewed ${formatTime(alert.reviewedAt)}` : 'Not reviewed yet'}
        </p>
        <div className="flex flex-wrap gap-2">
          {ANOMALY_ACTIONS[alert.status].map((action, index) => (
            <Button
              key={action.status}
              type="button"
              size="sm"
              variant={index === 0 ? 'default' : 'outline'}
              disabled={busy}
              onClick={() => onReview(alert, action)}
            >
              {action.label}
            </Button>
          ))}
        </div>
      </div>
    </article>
  )
}

export function AnomalyDetectionPanel() {
  const [statusFilter, setStatusFilter] = useState('all')
  const [reloadKey, setReloadKey] = useState(0)
  // `data` is null until the current filter has loaded once.
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const [detectionDays, setDetectionDays] = useState(1)
  const [detecting, setDetecting] = useState(false)
  const [summary, setSummary] = useState(null)
  const [reviewing, setReviewing] = useState(false)

  useEffect(() => {
    // Ignores answers that arrive after the filter changed or the tab closed.
    let current = true
    fetchAnomalies({ status: statusFilter })
      .then((result) => {
        if (!current) return
        setData(result)
        setError(null)
      })
      .catch((err) => {
        if (current) setError(err.message)
      })
      .finally(() => {
        if (current) setLoading(false)
      })
    return () => {
      current = false
    }
  }, [statusFilter, reloadKey])

  const reload = () => {
    setLoading(true)
    setReloadKey((key) => key + 1)
  }

  const handleFilterChange = (event) => {
    setLoading(true)
    setError(null)
    setData((previous) => previous && { ...previous, alerts: null })
    setStatusFilter(event.target.value)
  }

  const handleDetect = async () => {
    setDetecting(true)
    setSummary(null)
    try {
      setSummary(await runAnomalyDetection(detectionDays))
      reload()
    } catch (err) {
      toast.error(err.message)
    } finally {
      setDetecting(false)
    }
  }

  const handleReview = async (alert, action) => {
    setReviewing(true)
    try {
      await updateAnomalyStatus(alert.id, action.status)
      toast.success(`Alert ${ANOMALY_STATUS_MAP[action.status].label.toLowerCase()}.`)
    } catch (err) {
      toast.error(err.message)
    } finally {
      setReviewing(false)
      // Also after a failure: another administrator may have changed this alert.
      reload()
    }
  }

  const alerts = data?.alerts

  return (
    <section className="space-y-4" aria-label="Complaint anomaly detection">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white">Complaint Anomalies</h2>
          <p className="mt-0.5 text-sm text-gray-600 dark:text-gray-400">
            Days when a ward received unusually many complaints in one category.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Days to check"
            value={detectionDays}
            disabled={detecting}
            onChange={(event) => setDetectionDays(Number(event.target.value))}
            className={SELECT_CLASS}
          >
            {DETECTION_RANGES.map((range) => <option key={range.days} value={range.days}>{range.label}</option>)}
          </select>
          <Button type="button" size="sm" onClick={handleDetect} disabled={detecting}>
            <Search className={detecting ? 'animate-pulse' : ''} />
            {detecting ? 'Checking complaints...' : 'Run Detection'}
          </Button>
        </div>
      </div>

      <p className="flex items-start gap-2 text-xs text-gray-600 dark:text-gray-400">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        {ANOMALY_DISCLAIMER}
      </p>

      {summary && <DetectionSummary summary={summary} />}

      <ActiveCounts counts={data?.activeCounts} />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <select aria-label="Filter by review status" value={statusFilter} onChange={handleFilterChange} className={SELECT_CLASS}>
          <option value="all">All review statuses</option>
          {ANOMALY_STATUSES.map((status) => <option key={status.id} value={status.id}>{status.label}</option>)}
        </select>
        <Button type="button" size="sm" variant="outline" onClick={reload} disabled={loading}>
          <RefreshCw className={loading ? 'animate-spin' : ''} />
          Refresh
        </Button>
      </div>

      {error && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-200">
          <p className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{alerts ? `Showing earlier results. ${error}` : error}</span>
          </p>
          <Button type="button" size="sm" variant="outline" onClick={reload} disabled={loading}>Try again</Button>
        </div>
      )}

      {!alerts && loading && (
        <div className="space-y-3" role="status" aria-label="Loading anomalies">
          <Skeleton className="h-40 w-full rounded-xl" />
          <Skeleton className="h-40 w-full rounded-xl" />
        </div>
      )}

      {alerts?.length === 0 && (
        <div className={`${CARD_CLASS} p-8 text-center text-sm text-gray-500 dark:text-gray-400`}>
          {statusFilter === 'all'
            ? 'No anomalies recorded yet. Run detection to check recent complaints.'
            : `No ${ANOMALY_STATUS_MAP[statusFilter].label.toLowerCase()} anomalies.`}
        </div>
      )}

      {alerts?.length > 0 && (
        <div className="space-y-3" aria-busy={loading}>
          {alerts.map((alert) => (
            <AnomalyCard key={alert.id} alert={alert} busy={reviewing || loading} onReview={handleReview} />
          ))}
          {alerts.length === ANOMALY_LIST_LIMIT && (
            <p className="text-center text-xs text-gray-500 dark:text-gray-400">
              Showing the {ANOMALY_LIST_LIMIT} most recent. Filter by status to narrow the list.
            </p>
          )}
        </div>
      )}
    </section>
  )
}
