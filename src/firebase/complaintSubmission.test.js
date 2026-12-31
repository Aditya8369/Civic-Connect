// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  auth: { currentUser: { uid: 'user-1' } },
}))

vi.mock('./services', () => ({
  auth: mocks.auth,
  db: {},
  ensureAppCheckToken: vi.fn(),
}))

import { checkSubmissionSession, prepareComplaint } from './complaintSubmission'

describe('complaintSubmission input preparation and session guardrails (Issue #910)', () => {
  beforeEach(() => {
    mocks.auth.currentUser = { uid: 'user-1' }
  })

  it('prepares and sanitizes valid complaint input, returning null for missing required fields', () => {
    const prepared = prepareComplaint({
      title: '<b>Pothole</b>',
      description: '<p>Large pothole</p><script>alert(1)</script>',
      address: '123 Main St',
      category: 'Roads',
    })
    expect(prepared).not.toBeNull()
    expect(prepared.title).toBe('Pothole')
    expect(prepared.description).not.toContain('<script>')

    expect(
      prepareComplaint({ title: '   ', description: 'Desc', address: 'Addr', category: 'Roads' })
    ).toBeNull()
  })

  it('enforces matching active session in checkSubmissionSession', () => {
    expect(() => checkSubmissionSession(mocks.auth.currentUser, 'user-1')).not.toThrow()
    expect(() => checkSubmissionSession(null, 'user-1')).toThrow(/session changed/i)
    expect(() => checkSubmissionSession({ uid: 'user-1' }, 'user-1')).toThrow(/session changed/i)
    expect(() => checkSubmissionSession(mocks.auth.currentUser, 'user-2')).toThrow(
      /session changed/i
    )
  })
})
