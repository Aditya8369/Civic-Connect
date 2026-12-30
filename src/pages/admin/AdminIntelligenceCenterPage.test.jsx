// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { uid: 'admin-1', role: 'admin' } }) }))
vi.mock('@/firebase/rootCauseIntelligence', () => ({
  fetchAllComplaintsForIntelligence: vi.fn(), persistAnalysisResults: vi.fn(), reviewRootCauseHypothesis: vi.fn(),
}))
vi.mock('@/firebase/anomalyDetection', () => ({
  fetchAnomalies: vi.fn(), runAnomalyDetection: vi.fn(), updateAnomalyStatus: vi.fn(),
}))

import { fetchAnomalies } from '@/firebase/anomalyDetection'
import { fetchAllComplaintsForIntelligence, persistAnalysisResults } from '@/firebase/rootCauseIntelligence'
import { AdminIntelligenceCenterPage } from './AdminIntelligenceCenterPage'

const openTab = (name) => act(async () => { fireEvent.click(screen.getByRole('tab', { name })) })

beforeEach(async () => {
  fetchAllComplaintsForIntelligence.mockResolvedValue([])
  persistAnalysisResults.mockResolvedValue()
  fetchAnomalies.mockRejectedValue(new Error('Service down.'))
  await act(async () => {
    render(<MemoryRouter><AdminIntelligenceCenterPage /></MemoryRouter>)
  })
})
afterEach(cleanup)

it('opens on the existing graph and loads anomalies only when their tab is opened', async () => {
  expect(screen.getByRole('tab', { name: 'Intelligence Graph' }).getAttribute('aria-selected')).toBe('true')
  expect(fetchAnomalies).not.toHaveBeenCalled()
  await openTab('Complaint Anomalies')
  expect(fetchAnomalies).toHaveBeenCalledOnce()
  expect(screen.getByRole('heading', { name: 'Complaint Anomalies' })).toBeTruthy()
})

it('keeps root-cause analysis working when the anomaly service is down', async () => {
  await openTab('Complaint Anomalies')
  expect(screen.getByRole('alert').textContent).toContain('Service down.')
  await openTab(/Investigation Queue/)
  expect(screen.getByText(/No suspected root causes/)).toBeTruthy()
  await openTab(/Interventions/)
  expect(screen.getByText(/No preventive interventions/)).toBeTruthy()
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Run Analysis & Save/ })) })
  expect(persistAnalysisResults).toHaveBeenCalledOnce()
})
