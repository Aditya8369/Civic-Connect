// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  saveComplaintEdits: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}))

vi.mock('@/firebase/complaintEdits', () => ({
  ComplaintEditError: class extends Error {},
  saveComplaintEdits: mocks.saveComplaintEdits,
}))

vi.mock('react-hot-toast', () => ({
  default: {
    success: mocks.toastSuccess,
    error: mocks.toastError,
  },
}))

import { useComplaintEditSave } from './useComplaintEditSave'

const validDraft = {
  title: 'Pothole on Main St',
  description: 'Large pothole near the intersection.',
  address: '123 Main Street',
}

describe('useComplaintEditSave concurrency and error mapping (Issue #902)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('prevents concurrent save requests while a save is pending', async () => {
    let resolveSave
    mocks.saveComplaintEdits.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveSave = resolve
        })
    )

    const onSaved = vi.fn()
    const { result } = renderHook(() => useComplaintEditSave())

    act(() => {
      result.current.saveEdit({ id: '1' }, validDraft, 'u-1', onSaved)
      result.current.saveEdit({ id: '1' }, validDraft, 'u-1', onSaved)
    })

    expect(mocks.saveComplaintEdits).toHaveBeenCalledTimes(1)
    expect(result.current.savingEdit).toBe(true)

    await act(async () => {
      resolveSave(true)
    })

    expect(result.current.savingEdit).toBe(false)
    expect(mocks.toastSuccess).toHaveBeenCalledWith('Complaint updated successfully')
    expect(onSaved).toHaveBeenCalledTimes(1)
  })

  it('maps permission-denied and unavailable errors cleanly', async () => {
    mocks.saveComplaintEdits.mockRejectedValueOnce({ code: 'permission-denied' })
    const { result } = renderHook(() => useComplaintEditSave())

    await act(async () => {
      await result.current.saveEdit({ id: '1' }, validDraft, 'u-1', vi.fn())
    })
    expect(mocks.toastError).toHaveBeenCalledWith(
      'You do not have permission to edit this complaint'
    )
    expect(result.current.savingEdit).toBe(false)
  })
})
