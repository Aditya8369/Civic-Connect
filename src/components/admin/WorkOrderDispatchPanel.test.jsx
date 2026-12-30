// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { WorkOrderDispatchPanel } from './WorkOrderDispatchPanel'

const mocks = vi.hoisted(() => ({
  getDocs: vi.fn(),
  collection: vi.fn(() => 'officers-ref'),
  createWorkOrder: vi.fn(),
  subscribeWorkOrders: vi.fn((onData) => {
    onData([])
    return () => {}
  }),
  clusterPendingIssuesIntoWorkOrders: vi.fn(),
  buildWorkOrderNavigationUrls: vi.fn(() => ({ googleMapsMultiStopUrl: '' })),
  normalizeDepartmentName: vi.fn((d) => String(d || '').toLowerCase()),
  useAuth: vi.fn(() => ({ user: { uid: 'admin-1' } })),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}))

vi.mock('firebase/firestore', () => ({
  collection: mocks.collection,
  getDocs: mocks.getDocs,
}))

vi.mock('@/firebase/services', () => ({
  db: {},
}))

vi.mock('@/hooks/useAuth', () => ({
  useAuth: mocks.useAuth,
}))

vi.mock('@/utils/workOrderClustering', () => ({
  clusterPendingIssuesIntoWorkOrders: mocks.clusterPendingIssuesIntoWorkOrders,
  buildWorkOrderNavigationUrls: mocks.buildWorkOrderNavigationUrls,
  normalizeDepartmentName: mocks.normalizeDepartmentName,
}))

vi.mock('@/firebase/workOrders', () => ({
  createWorkOrder: mocks.createWorkOrder,
  subscribeWorkOrders: mocks.subscribeWorkOrders,
}))

vi.mock('react-hot-toast', () => ({
  default: {
    success: mocks.toastSuccess,
    error: mocks.toastError,
  },
}))

const sampleCluster = {
  tempId: 'cluster-1',
  wardId: 'Ward 1',
  issueWardId: 'ward-1',
  department: 'Roads',
  ticketIds: ['t-1', 't-2'],
  stops: [
    { issueId: 't-1', order: 1, title: 'Pothole A', priority: 'High' },
    { issueId: 't-2', order: 2, title: 'Pothole B', priority: 'Urgent' },
  ],
}

const sampleComplaint = { id: 't-1', title: 'Pothole A', status: 'Pending' }

describe('WorkOrderDispatchPanel recovery, validation, and rollback (Issue #767)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.useAuth.mockReturnValue({ user: { uid: 'admin-1' } })
    mocks.getDocs.mockResolvedValue({
      docs: [
        {
          id: 'off-1',
          data: () => ({ name: 'Officer Priya', department: 'Roads', wardId: 'ward-1', active: true }),
        },
      ],
    })
    mocks.clusterPendingIssuesIntoWorkOrders.mockReturnValue([sampleCluster])
    mocks.createWorkOrder.mockResolvedValue('wo-123')
  })

  afterEach(() => {
    cleanup()
  })

  it('shows inline error with Retry when officer loading fails and recovers on retry', async () => {
    mocks.getDocs
      .mockRejectedValueOnce(new Error('Firestore unavailable'))
      .mockResolvedValueOnce({
        docs: [{ id: 'off-1', data: () => ({ name: 'Officer Priya', department: 'Roads' }) }],
      })

    render(<WorkOrderDispatchPanel complaints={[sampleComplaint]} />)

    expect(await screen.findByRole('alert')).toHaveTextContent('Firestore unavailable')
    const retryBtn = screen.getByRole('button', { name: 'Retry' })
    fireEvent.click(retryBtn)

    await waitFor(() => {
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })
    expect(mocks.getDocs).toHaveBeenCalledTimes(2)
  })

  it('blocks dispatch when no valid officer is selected', async () => {
    mocks.getDocs.mockResolvedValue({ docs: [] })
    render(<WorkOrderDispatchPanel complaints={[sampleComplaint]} />)

    await waitFor(() => {
      expect(screen.queryByText(/Loading officers/i)).not.toBeInTheDocument()
    })

    fireEvent.click(screen.getByTestId('generate-work-orders-btn'))
    const dispatchBtn = await screen.findByRole('button', { name: /Dispatch|Save Draft/i })
    fireEvent.click(dispatchBtn)

    expect(mocks.createWorkOrder).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('Please select a valid officer before dispatching.')
  })

  it('blocks dispatch when scheduledDate is in the past', async () => {
    render(<WorkOrderDispatchPanel complaints={[sampleComplaint]} />)
    await waitFor(() => {
      expect(screen.queryByText(/Loading officers/i)).not.toBeInTheDocument()
    })

    const dateInput = screen.getByLabelText(/Scheduled Date/i)
    fireEvent.change(dateInput, { target: { value: '2020-01-01' } })

    fireEvent.click(screen.getByTestId('generate-work-orders-btn'))
    const dispatchBtn = await screen.findByRole('button', { name: /Dispatch|Save Draft/i })
    fireEvent.click(dispatchBtn)

    expect(mocks.createWorkOrder).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('Scheduled date cannot be in the past.')
  })

  it('optimistically dispatches and rolls back on createWorkOrder failure', async () => {
    mocks.createWorkOrder.mockRejectedValueOnce(new Error('Write failed'))
    render(<WorkOrderDispatchPanel complaints={[sampleComplaint]} />)

    await waitFor(() => {
      expect(screen.queryByText(/Loading officers/i)).not.toBeInTheDocument()
    })

    fireEvent.click(screen.getByTestId('generate-work-orders-btn'))
    const dispatchBtn = await screen.findByRole('button', { name: /Dispatch|Save Draft/i })
    fireEvent.click(dispatchBtn)

    expect(await screen.findByRole('alert')).toHaveTextContent('Write failed')
    expect(screen.getByText('Ward 1')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Dispatch/i })).toBeEnabled()
  })

  it('handles empty complaints and clustering errors without crashing', async () => {
    render(<WorkOrderDispatchPanel complaints={[]} />)
    fireEvent.click(screen.getByTestId('generate-work-orders-btn'))
    expect(mocks.toastError).toHaveBeenCalledWith('No complaints available for clustering.')

    mocks.clusterPendingIssuesIntoWorkOrders.mockImplementationOnce(() => {
      throw new Error('Clustering boom')
    })

    cleanup()
    render(<WorkOrderDispatchPanel complaints={[sampleComplaint]} />)
    fireEvent.click(screen.getByTestId('generate-work-orders-btn'))
    expect(mocks.toastError).toHaveBeenCalledWith('Clustering boom')
  })

  it('blocks dispatch when admin user is unauthenticated', async () => {
    mocks.useAuth.mockReturnValue({ user: null })
    render(<WorkOrderDispatchPanel complaints={[sampleComplaint]} />)

    await waitFor(() => {
      expect(screen.queryByText(/Loading officers/i)).not.toBeInTheDocument()
    })

    fireEvent.click(screen.getByTestId('generate-work-orders-btn'))
    const dispatchBtn = await screen.findByRole('button', { name: /Dispatch|Save Draft/i })
    fireEvent.click(dispatchBtn)

    expect(mocks.createWorkOrder).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Admin authentication is required to dispatch work orders.'
    )
  })
})
