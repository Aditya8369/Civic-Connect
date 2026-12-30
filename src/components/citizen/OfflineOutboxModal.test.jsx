// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { OfflineOutboxModal } from './OfflineOutboxModal'

const mocks = vi.hoisted(() => ({
  getQueuedSubmissions: vi.fn(),
  removeSyncedSubmission: vi.fn(),
  subscribeOfflineQueueChanges: vi.fn(() => () => {}),
  getSavedComplaintDrafts: vi.fn(),
  removeOfflineDraftWithIdb: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}))

vi.mock('@/utils/offlineSyncQueue', () => ({
  SYNC_STATES: {
    QUEUED: 'QUEUED',
    SYNCING: 'SYNCING',
    FAILED: 'FAILED',
    CONFLICT: 'CONFLICT',
  },
  getQueuedSubmissions: mocks.getQueuedSubmissions,
  removeSyncedSubmission: mocks.removeSyncedSubmission,
  subscribeOfflineQueueChanges: mocks.subscribeOfflineQueueChanges,
}))

vi.mock('@/utils/idbOfflineDrafts', () => ({
  getSavedComplaintDrafts: mocks.getSavedComplaintDrafts,
  removeOfflineDraftWithIdb: mocks.removeOfflineDraftWithIdb,
}))

vi.mock('react-hot-toast', () => ({
  default: {
    success: mocks.toastSuccess,
    error: mocks.toastError,
  },
}))

function renderModal(props = {}) {
  return render(
    <MemoryRouter>
      <OfflineOutboxModal
        open={true}
        onOpenChange={vi.fn()}
        userId="user-1"
        onSyncNow={vi.fn().mockResolvedValue(undefined)}
        isOnline={true}
        {...props}
      />
    </MemoryRouter>
  )
}

describe('OfflineOutboxModal retry recovery, discard guardrails, and announcements (Issue #766)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.getQueuedSubmissions.mockResolvedValue([])
    mocks.getSavedComplaintDrafts.mockResolvedValue([])
    mocks.removeSyncedSubmission.mockResolvedValue(undefined)
    mocks.removeOfflineDraftWithIdb.mockResolvedValue(undefined)
  })

  afterEach(() => {
    cleanup()
  })

  it('loads and renders queued submissions and saved drafts for a valid user', async () => {
    mocks.getQueuedSubmissions.mockResolvedValue([
      {
        localId: 'sub-1',
        localReceiptId: 'RCP-001',
        title: 'Broken Streetlight',
        category: 'Lighting',
        syncState: 'QUEUED',
      },
    ])
    mocks.getSavedComplaintDrafts.mockResolvedValue([
      {
        localId: 'draft-1',
        title: 'Pothole Draft',
        category: 'Roads',
      },
    ])

    renderModal()

    expect(await screen.findByText('Broken Streetlight')).toBeInTheDocument()
    expect(screen.getByText('Pothole Draft')).toBeInTheDocument()
    expect(mocks.getQueuedSubmissions).toHaveBeenCalledWith('user-1')
    expect(mocks.getSavedComplaintDrafts).toHaveBeenCalledWith('user-1')
  })

  it('displays empty state and announces it when both lists are empty', async () => {
    renderModal()

    expect(
      await screen.findByText('All offline reports have been synchronized.')
    ).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Offline outbox is empty.')
  })

  it('displays error state when loading fails', async () => {
    mocks.getQueuedSubmissions.mockRejectedValue(new Error('IndexedDB unavailable'))

    renderModal()

    expect(await screen.findByRole('alert')).toHaveTextContent('IndexedDB unavailable')
    expect(screen.getByRole('status')).toHaveTextContent('Failed to load offline outbox.')
  })

  it('does not load storage when userId is missing and clears stale data on user change', async () => {
    mocks.getQueuedSubmissions.mockResolvedValue([
      { localId: 'sub-1', title: 'User 1 Report', syncState: 'QUEUED' },
    ])

    const { rerender } = render(
      <MemoryRouter>
        <OfflineOutboxModal open={true} onOpenChange={vi.fn()} userId="user-1" isOnline={true} />
      </MemoryRouter>
    )

    expect(await screen.findByText('User 1 Report')).toBeInTheDocument()

    vi.clearAllMocks()
    rerender(
      <MemoryRouter>
        <OfflineOutboxModal open={true} onOpenChange={vi.fn()} userId={null} isOnline={true} />
      </MemoryRouter>
    )

    expect(screen.queryByText('User 1 Report')).not.toBeInTheDocument()
    expect(screen.getByText('Sign in to view and manage your offline outbox.')).toBeInTheDocument()
    expect(mocks.getQueuedSubmissions).not.toHaveBeenCalled()
  })

  it('disables sync and announces offline status when isOnline is false', async () => {
    const onSyncNow = vi.fn()
    mocks.getQueuedSubmissions.mockResolvedValue([
      { localId: 'sub-1', title: 'Queued Report', syncState: 'FAILED' },
    ])

    renderModal({ isOnline: false, onSyncNow })

    await screen.findByText('Queued Report')
    expect(screen.getByRole('button', { name: /Sync Now/i })).toBeDisabled()
    expect(screen.getByRole('button', { name: /Retry/i })).toBeDisabled()
    expect(screen.getByRole('status')).toHaveTextContent(
      'Offline. Synchronization requires an internet connection.'
    )
    expect(onSyncNow).not.toHaveBeenCalled()
  })

  it('handles per-item retry, prevents duplicate retries, and recovers from failure', async () => {
    let rejectFirst
    const onSyncNow = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise((_, reject) => {
            rejectFirst = reject
          })
      )
      .mockResolvedValueOnce(undefined)

    mocks.getQueuedSubmissions.mockResolvedValue([
      { localId: 'sub-1', title: 'Failed Report', syncState: 'FAILED' },
    ])

    renderModal({ onSyncNow })

    const retryBtn = await screen.findByRole('button', { name: /Retry/i })
    fireEvent.click(retryBtn)
    fireEvent.click(retryBtn)

    expect(onSyncNow).toHaveBeenCalledTimes(1)
    expect(retryBtn).toBeDisabled()

    rejectFirst(new Error('Network timeout'))
    expect(await screen.findByRole('alert')).toHaveTextContent('Network timeout')
    expect(screen.getByRole('status')).toHaveTextContent('Sync failed. Retry is available.')

    // Second retry clears previous error and succeeds
    fireEvent.click(screen.getByRole('button', { name: /Retry/i }))
    await waitFor(() => {
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })
    expect(screen.getByRole('status')).toHaveTextContent('Submission sync completed.')
  })

  it('requires confirmation before discarding a queued submission and supports cancel', async () => {
    mocks.getQueuedSubmissions.mockResolvedValue([
      { localId: 'sub-1', title: 'Water Leak', syncState: 'QUEUED' },
    ])

    renderModal()

    await screen.findByText('Water Leak')
    fireEvent.click(screen.getByRole('button', { name: /Discard/i }))

    const dialog = screen.getByRole('alertdialog', { name: /Confirm discard Water Leak/i })
    expect(dialog).toBeInTheDocument()

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(mocks.removeSyncedSubmission).not.toHaveBeenCalled()

    // Confirm deletion
    fireEvent.click(screen.getByRole('button', { name: /Discard/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))

    await waitFor(() => {
      expect(mocks.removeSyncedSubmission).toHaveBeenCalledWith('sub-1')
    })
  })

  it('requires confirmation before deleting a saved draft and handles deletion errors', async () => {
    mocks.getSavedComplaintDrafts.mockResolvedValue([
      { localId: 'draft-1', title: 'Draft Road Issue', category: 'Roads' },
    ])
    mocks.removeOfflineDraftWithIdb.mockRejectedValueOnce(new Error('Delete failed'))

    renderModal()

    await screen.findByText('Draft Road Issue')
    fireEvent.click(screen.getByRole('button', { name: /Delete/i }))

    const dialog = screen.getByRole('alertdialog', { name: /Confirm discard Draft Road Issue/i })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Delete failed')
    expect(screen.getByText('Draft Road Issue')).toBeInTheDocument()
  })

  it('announces conflict state when a queued submission has CONFLICT status', async () => {
    mocks.getQueuedSubmissions.mockResolvedValue([
      { localId: 'sub-c', title: 'Conflicted Report', syncState: 'CONFLICT' },
    ])

    renderModal()

    await screen.findByText('Conflicted Report')
    expect(screen.getByRole('status')).toHaveTextContent('Version conflict detected in outbox.')
  })
})
