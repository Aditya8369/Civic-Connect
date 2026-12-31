// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  saveEdit: vi.fn(),
}))

vi.mock('./useComplaintEditSave', () => ({
  useComplaintEditSave: () => ({
    savingEdit: false,
    saveEdit: mocks.saveEdit,
  }),
}))

import { useComplaintEdit } from './useComplaintEdit'

describe('useComplaintEdit state synchronization (Issue #901)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('synchronizes edit state on openEdit, resets on closeEdit, and delegates handleEditSave', () => {
    const { result } = renderHook(() => useComplaintEdit('owner-1'))

    expect(result.current.editTarget).toBeNull()
    expect(result.current.editTitle).toBe('')

    const complaint = {
      id: 'c-1',
      title: 'Pothole',
      description: 'Big pothole',
      address: '12 Main St',
    }

    act(() => {
      result.current.openEdit(complaint)
    })

    expect(result.current.editTarget).toEqual(complaint)
    expect(result.current.editTitle).toBe('Pothole')
    expect(result.current.editDescription).toBe('Big pothole')
    expect(result.current.editAddress).toBe('12 Main St')

    act(() => {
      result.current.handleEditSave()
    })

    expect(mocks.saveEdit).toHaveBeenCalledWith(
      complaint,
      { title: 'Pothole', description: 'Big pothole', address: '12 Main St' },
      'owner-1',
      expect.any(Function)
    )

    act(() => {
      result.current.closeEdit()
    })
    expect(result.current.editTarget).toBeNull()
  })
})
