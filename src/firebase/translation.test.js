import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  callable: vi.fn(),
}))

vi.mock('firebase/functions', () => ({
  getFunctions: vi.fn(() => ({})),
  httpsCallable: vi.fn(() => mocks.callable),
}))

vi.mock('./appInstance', () => ({
  app: {},
}))

import { translateComplaint } from './translation'

describe('translateComplaint error recovery and fallback status (Issue #914)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns translated data on callable success', async () => {
    mocks.callable.mockResolvedValue({
      data: { status: 'ok', title: 'Pothole', description: 'Main St' },
    })
    const res = await translateComplaint({ title: 'गड्ढा', description: 'मेन रोड' })
    expect(res).toEqual({ status: 'ok', title: 'Pothole', description: 'Main St' })
  })

  it('returns fallback status for empty input without calling callable', async () => {
    const res = await translateComplaint({ title: '   ', description: '' })
    expect(res.status).toBe('fallback')
    expect(res.reason).toBe('empty_input')
    expect(mocks.callable).not.toHaveBeenCalled()
  })

  it('returns fallback status for invalid/empty callable response', async () => {
    mocks.callable.mockResolvedValue({ data: null })
    const res = await translateComplaint({ title: 'Test', description: 'Desc' })
    expect(res).toEqual({ status: 'fallback', reason: 'invalid_response' })
  })

  it('returns failed status with error code when callable rejects', async () => {
    mocks.callable.mockRejectedValue({ code: 'functions/unavailable' })
    const res = await translateComplaint({ title: 'Test', description: 'Desc' })
    expect(res).toEqual({ status: 'failed', reason: 'functions/unavailable' })
  })
})
