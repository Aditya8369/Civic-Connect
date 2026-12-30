// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { OfficerWorkOrderPage } from './OfficerWorkOrderPage'

const mocks = vi.hoisted(() => ({
  subscribeWorkOrderById: vi.fn(),
  updateWorkOrderFieldStatus: vi.fn(),
  completeWorkOrderBatch: vi.fn(),
  uploadResolutionProof: vi.fn(),
  useAuth: vi.fn(() => ({ user: { uid: 'officer-1' } })),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}))

vi.mock('@/hooks/useAuth', () => ({
  useAuth: mocks.useAuth,
}))

vi.mock('@/firebase/storage', () => ({
  uploadResolutionProof: mocks.uploadResolutionProof,
}))

vi.mock('@/firebase/workOrders', () => ({
  FIELD_PROGRESS_STATES: ['En Route', 'On Site', 'Work In Progress'],
  subscribeWorkOrderById: mocks.subscribeWorkOrderById,
  updateWorkOrderFieldStatus: mocks.updateWorkOrderFieldStatus,
  completeWorkOrderBatch: mocks.completeWorkOrderBatch,
}))

vi.mock('@/utils/workOrderClustering', () => ({
  buildStopGeoIntentUrl: vi.fn(() => 'geo:0,0'),
  buildStopGoogleMapsUrl: vi.fn(() => 'https://maps.google.com'),
  buildWorkOrderNavigationUrls: vi.fn(() => ({ googleMapsMultiStopUrl: '' })),
}))

vi.mock('react-hot-toast', () => ({
  default: {
    success: mocks.toastSuccess,
    error: mocks.toastError,
  },
}))

const sampleWorkOrder = {
  id: 'wo-1',
  department: 'Roads',
  wardId: 'Ward 1',
  status: 'In Progress',
  fieldProgressStatus: 'En Route',
  scheduledDate: '2026-12-28',
  stops: [
    { issueId: 'iss-1', order: 1, title: 'Pothole 1', status: 'In Progress' },
  ],
}

function renderPage(id = 'wo-1') {
  return render(
    <MemoryRouter initialEntries={[`/officer/work-orders/${id}`]}>
      <Routes>
        <Route path="/officer/work-orders/:id" element={<OfficerWorkOrderPage />} />
      </Routes>
    </MemoryRouter>
  )
}

describe('OfficerWorkOrderPage offline reconciliation, proof retry, and status guardrails (Issue #771)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
    mocks.subscribeWorkOrderById.mockImplementation(() => () => {})
    mocks.updateWorkOrderFieldStatus.mockResolvedValue(undefined)
    mocks.uploadResolutionProof.mockResolvedValue('https://storage.test/proof.jpg')
    mocks.completeWorkOrderBatch.mockResolvedValue(undefined)
  })

  afterEach(() => {
    cleanup()
    localStorage.clear()
  })

  it('displays cached work-order data with indicator and reconciles when live data arrives', async () => {
    localStorage.setItem('civic-work-order-cache-wo-1', JSON.stringify(sampleWorkOrder))
    let onDataCb
    mocks.subscribeWorkOrderById.mockImplementation((_id, onData) => {
      onDataCb = onData
      return () => {}
    })

    renderPage('wo-1')

    expect(screen.getByRole('status')).toHaveTextContent(/cached work-order data/i)
    expect(screen.getByText('Roads')).toBeInTheDocument()

    onDataCb({ ...sampleWorkOrder, department: 'Roads & Bridges' })

    await waitFor(() => {
      expect(screen.getByText('Roads & Bridges')).toBeInTheDocument()
      expect(screen.queryByText(/cached work-order data/i)).not.toBeInTheDocument()
    })
  })

  it('handles malformed cache JSON and subscription errors gracefully', async () => {
    localStorage.setItem('civic-work-order-cache-wo-1', '{bad-json')
    mocks.subscribeWorkOrderById.mockImplementation((_id, _onData, onError) => {
      onError(new Error('Network error'))
      return () => {}
    })

    renderPage('wo-1')

    await waitFor(() => {
      expect(screen.queryByText('Roads')).not.toBeInTheDocument()
    })
  })

  it('rolls back optimistic status update when updateWorkOrderFieldStatus fails', async () => {
    localStorage.setItem('civic-work-order-cache-wo-1', JSON.stringify(sampleWorkOrder))
    mocks.updateWorkOrderFieldStatus.mockRejectedValueOnce(new Error('Permission denied'))

    renderPage('wo-1')

    const onSiteBtn = screen.getByRole('button', { name: 'On Site' })
    fireEvent.click(onSiteBtn)

    await waitFor(() => {
      expect(mocks.toastError).toHaveBeenCalledWith('Permission denied')
    })

    const cached = JSON.parse(localStorage.getItem('civic-work-order-cache-wo-1'))
    expect(cached.fieldProgressStatus).toBe('En Route')
  })

  it('prevents duplicate status updates when clicking the current status', async () => {
    localStorage.setItem('civic-work-order-cache-wo-1', JSON.stringify(sampleWorkOrder))
    renderPage('wo-1')

    fireEvent.click(screen.getByRole('button', { name: 'En Route' }))
    expect(mocks.updateWorkOrderFieldStatus).not.toHaveBeenCalled()
  })
})
