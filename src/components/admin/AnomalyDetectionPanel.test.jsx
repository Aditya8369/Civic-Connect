// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/firebase/anomalyDetection', () => ({
  fetchAnomalies: vi.fn(), runAnomalyDetection: vi.fn(), updateAnomalyStatus: vi.fn(),
}))
vi.mock('react-hot-toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

import { toast } from 'react-hot-toast'
import { fetchAnomalies, runAnomalyDetection, updateAnomalyStatus } from '@/firebase/anomalyDetection'
import { AnomalyDetectionPanel } from './AnomalyDetectionPanel'

const alert = (overrides = {}) => ({
  id: 'a1', wardId: 'WARD-01', wardName: 'Central', category: 'Water Leakage', targetDate: '2026-03-29',
  severity: 'HIGH', status: 'new', observedCount: 12, score: 12.8155, method: 'modified_z_score',
  baseline: { median: 2.5, mean: 2.6, mad: 0.5, sampleSize: 28, windowStart: '2026-03-01', windowEnd: '2026-03-28' },
  explanation: '12 complaints received, against a median of 2.5 per day.',
  firstDetectedAt: '2026-03-30T06:00:00.000Z', reviewedAt: null, ...overrides,
})
const listOf = (...alerts) => ({ alerts, activeCounts: { total: 6, HIGH: 3, MEDIUM: 2, LOW: 1 } })
const summary = (overrides = {}) => ({
  outcomes: { anomaly: 1, normal: 4, insufficient_history: 0, invalid_input: 0 },
  skippedComplaints: { invalidTimestamp: 0, missingWard: 0, missingCategory: 0 },
  uncoveredTargetDates: [], truncated: false, alertsCreated: 1, alertsUpdated: 0, ...overrides,
})

const click = (name) => act(async () => { fireEvent.click(screen.getByRole('button', { name })) })
const show = () => act(async () => { render(<AnomalyDetectionPanel />) })

beforeEach(() => {
  fetchAnomalies.mockReset().mockResolvedValue(listOf(alert()))
  runAnomalyDetection.mockReset().mockResolvedValue(summary())
  updateAnomalyStatus.mockReset().mockResolvedValue({})
})
afterEach(cleanup)

describe('AnomalyDetectionPanel', () => {
  it('shows a loading state, then counts and the evidence for each anomaly', async () => {
    let finish
    fetchAnomalies.mockReturnValue(new Promise((resolve) => { finish = resolve }))
    await show()
    expect(screen.getByRole('status', { name: 'Loading anomalies' })).toBeTruthy()

    await act(async () => finish(listOf(alert())))
    expect(screen.queryByRole('status', { name: 'Loading anomalies' })).toBeNull()
    expect(screen.getByText('Active Anomalies').nextSibling.textContent).toBe('6')
    expect(screen.getByText('High Severity').nextSibling.textContent).toBe('3')

    const card = screen.getByRole('article').textContent
    for (const text of ['Water Leakage', 'Central (WARD-01)', '12.82', '2.5', 'High severity', 'New',
      'Why this was flagged', 'against a median', 'average 2.6']) {
      expect(card).toContain(text)
    }
  })

  it('handles a missing score and ward name', async () => {
    fetchAnomalies.mockResolvedValue(listOf(alert({ score: null, wardName: null })))
    await show()
    expect(screen.getByRole('article').textContent).toContain('Not available')
    expect(screen.getByRole('article').textContent).not.toContain('null')
  })

  it('shows an empty state instead of sample data', async () => {
    fetchAnomalies.mockResolvedValue({ alerts: [], activeCounts: { total: 0, HIGH: 0, MEDIUM: 0, LOW: 0 } })
    await show()
    expect(screen.getByText(/No anomalies recorded yet/)).toBeTruthy()
  })

  it('shows a load error without claiming there are no anomalies, and can retry', async () => {
    fetchAnomalies.mockRejectedValueOnce(new Error('Service down.'))
    await show()
    expect(screen.getByRole('alert').textContent).toContain('Service down.')
    expect(screen.queryByText(/No anomalies/)).toBeNull()
    await click('Try again')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByRole('article')).toBeTruthy()
  })

  it('keeps earlier results, labelled as such, when a refresh fails', async () => {
    await show()
    fetchAnomalies.mockRejectedValueOnce(new Error('Service down.'))
    await click('Refresh')
    expect(screen.getByRole('alert').textContent).toContain('Showing earlier results.')
    expect(screen.getByRole('article')).toBeTruthy()
  })

  it('ignores a slow answer for a filter that is no longer selected', async () => {
    let finishFirst
    fetchAnomalies.mockReturnValueOnce(new Promise((resolve) => { finishFirst = resolve }))
      .mockResolvedValueOnce(listOf(alert({ status: 'resolved', category: 'Other' })))
    await show()
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Filter by review status'), { target: { value: 'resolved' } })
    })
    expect(fetchAnomalies).toHaveBeenLastCalledWith({ status: 'resolved' })
    await act(async () => finishFirst(listOf(alert())))
    expect(screen.getByRole('article').textContent).toContain('Other')
  })

  it('runs detection for the chosen days, then reports and reloads', async () => {
    await show()
    fireEvent.change(screen.getByLabelText('Days to check'), { target: { value: '7' } })
    await click('Run Detection')
    expect(runAnomalyDetection).toHaveBeenCalledWith(7)
    expect(screen.getByRole('status').textContent).toContain('5 ward and category checks completed, 1 new alert, 0 updated')
    expect(fetchAnomalies).toHaveBeenCalledTimes(2)
  })

  it('states what a run could not check', async () => {
    runAnomalyDetection.mockResolvedValue(summary({
      outcomes: { anomaly: 0, normal: 0, insufficient_history: 2, invalid_input: 0 },
      skippedComplaints: { invalidTimestamp: 0, missingWard: 3, missingCategory: 1 },
      uncoveredTargetDates: ['2026-03-29'], truncated: true, alertsCreated: 0,
    }))
    await show()
    await click('Run Detection')
    const text = screen.getByRole('status').textContent
    for (const part of ['2 ward and category checks skipped', 'data is incomplete', 'read limit', '4 complaints ignored']) {
      expect(text).toContain(part)
    }
  })

  it('reports a failed run without a summary', async () => {
    runAnomalyDetection.mockRejectedValue(new Error('Too many requests.'))
    await show()
    await click('Run Detection')
    expect(toast.error).toHaveBeenCalledWith('Too many requests.')
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.getByRole('button', { name: 'Run Detection' }).disabled).toBe(false)
  })

  it.each([
    ['new', ['Acknowledge', 'Resolve', 'Dismiss']],
    ['acknowledged', ['Resolve', 'Dismiss']],
    ['resolved', ['Reopen']],
    ['dismissed', ['Reopen']],
  ])('offers only valid actions for a %s alert', async (status, labels) => {
    fetchAnomalies.mockResolvedValue(listOf(alert({ status })))
    await show()
    const buttons = within(screen.getByRole('article')).getAllByRole('button')
    expect(buttons.map((button) => button.textContent)).toEqual(labels)
  })

  it('saves a review once and reloads', async () => {
    let finish
    updateAnomalyStatus.mockReturnValue(new Promise((resolve) => { finish = resolve }))
    await show()
    await click('Acknowledge')
    await click('Acknowledge')
    expect(updateAnomalyStatus).toHaveBeenCalledOnce()
    expect(updateAnomalyStatus).toHaveBeenCalledWith('a1', 'acknowledged')
    await act(async () => finish({}))
    expect(toast.success).toHaveBeenCalledWith('Alert acknowledged.')
    expect(fetchAnomalies).toHaveBeenCalledTimes(2)
  })

  it('reloads after a rejected review, because someone else may have changed it', async () => {
    updateAnomalyStatus.mockRejectedValue(new Error('An alert cannot change from resolved to dismissed.'))
    await show()
    await click('Dismiss')
    expect(toast.error).toHaveBeenCalledWith('An alert cannot change from resolved to dismissed.')
    expect(toast.success).not.toHaveBeenCalled()
    expect(fetchAnomalies).toHaveBeenCalledTimes(2)
  })
})
