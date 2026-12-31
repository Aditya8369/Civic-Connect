import type { Firestore } from 'firebase-admin/firestore'
import { toAnomalyInputs } from './aggregation.js'
import { createAlertId, type AlertDraft, type AnomalyAlertStore } from './alerts.js'
import { loadComplaintHistory, type ComplaintHistory } from './complaintSource.js'
import { ALGORITHM_VERSION, resolveAnomalyConfig } from './config.js'
import { detectAnomaly } from './engine.js'
import type { DetectionResult } from './types.js'

export interface DetectionSummary {
  algorithmVersion: string
  timeZone: string
  targetDates: string[]
  /** Target days left out because their data was incomplete. */
  uncoveredTargetDates: string[]
  coverageStart: string | null
  coverageEnd: string | null
  /** True when the read limit shortened the history. */
  truncated: boolean
  countedComplaints: number
  skippedComplaints: ComplaintHistory['skippedRecords']
  /** Ward, category and day combinations by outcome. */
  outcomes: Record<DetectionResult['status'], number>
  alertsCreated: number
  alertsUpdated: number
}

/** Reads complaint history, judges each ward and category, then stores any alerts. */
export async function runDetection({ db, store, now, evaluationDays }: {
  db: Firestore
  store: AnomalyAlertStore
  now: Date
  evaluationDays?: number
}): Promise<DetectionSummary> {
  const config = resolveAnomalyConfig()
  const history = await loadComplaintHistory(db, {
    now,
    historyWindowDays: config.historyWindowDays,
    config: evaluationDays === undefined ? {} : { evaluationDays },
  })

  const outcomes = { anomaly: 0, normal: 0, insufficient_history: 0, invalid_input: 0 }
  const drafts: AlertDraft[] = []
  for (const series of history.series) {
    for (const input of toAnomalyInputs(series, history.window.targetDates)) {
      const result = detectAnomaly(input, config)
      outcomes[result.status] += 1
      if (result.status !== 'anomaly') continue
      const { status: _status, ...detection } = result
      drafts.push({
        ...detection,
        id: createAlertId(result.wardId, result.category, result.targetDate),
        wardName: series.wardName,
        timeZone: history.timeZone,
      })
    }
  }

  const { created, updated } = await store.save(drafts, now)
  return {
    algorithmVersion: ALGORITHM_VERSION,
    timeZone: history.timeZone,
    targetDates: history.window.targetDates,
    uncoveredTargetDates: history.uncoveredTargetDates,
    coverageStart: history.coverageStart,
    coverageEnd: history.coverageEnd,
    truncated: history.truncated,
    countedComplaints: history.countedRecords,
    skippedComplaints: history.skippedRecords,
    outcomes,
    alertsCreated: created,
    alertsUpdated: updated,
  }
}
