import { describe, it, expect, vi } from 'vitest'

vi.mock('../admin.js', () => ({
  getAdminAuth: vi.fn(),
}))
vi.mock('firebase-admin/app-check', () => ({
  getAppCheck: vi.fn(() => ({ verifyToken: vi.fn() })),
}))

import { getAdminAuth } from '../admin.js'
import { ApiError, classifyAuthError, requireAppCheck, requireAuth } from './auth.ts'

function makeReq(headers: Record<string, string> = {}) {
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]))
  return { get: (name: string) => lower[name.toLowerCase()] } as never
}

describe('Express auth middleware hardening (#708)', () => {
  it('classifies revoked, expired, disabled, and transient Admin SDK errors precisely', () => {
    expect(classifyAuthError({ code: 'auth/id-token-revoked' })).toMatchObject({ status: 401, code: 'token_revoked' })
    expect(classifyAuthError({ code: 'auth/id-token-expired' })).toMatchObject({ status: 401, code: 'token_expired' })
    expect(classifyAuthError({ code: 'auth/user-disabled' })).toMatchObject({ status: 403, code: 'account_disabled' })
    expect(classifyAuthError({ code: 'auth/internal-error' })).toMatchObject({ status: 503, code: 'auth_service_unavailable' })
    expect(classifyAuthError({ code: 'auth/argument-error' })).toMatchObject({ status: 401, code: 'unauthenticated' })
  })

  it('normalizes role casing and honors super_admin hierarchy', async () => {
    vi.mocked(getAdminAuth).mockReturnValue({
      verifyIdToken: vi.fn().mockResolvedValue({ uid: 'u1', role: 'Admin' }),
    } as never)
    const nextAdmin = vi.fn()
    await requireAuth(['admin'])(makeReq({ Authorization: 'Bearer tok' }), {} as never, nextAdmin)
    expect(nextAdmin).toHaveBeenCalledWith()

    vi.mocked(getAdminAuth).mockReturnValue({
      verifyIdToken: vi.fn().mockResolvedValue({ uid: 'u2', role: 'super_admin' }),
    } as never)
    const nextSuper = vi.fn()
    await requireAuth(['officer'])(makeReq({ Authorization: 'Bearer tok' }), {} as never, nextSuper)
    expect(nextSuper).toHaveBeenCalledWith()

    vi.mocked(getAdminAuth).mockReturnValue({
      verifyIdToken: vi.fn().mockResolvedValue({ uid: 'u3', role: 'citizen' }),
    } as never)
    const nextDenied = vi.fn()
    await requireAuth(['admin'])(makeReq({ Authorization: 'Bearer tok' }), {} as never, nextDenied)
    expect(nextDenied.mock.calls[0][0]).toBeInstanceOf(ApiError)
    expect(nextDenied.mock.calls[0][0]).toMatchObject({ status: 403, code: 'permission_denied' })
  })

  it('verifies X-Firebase-AppCheck in requireAppCheck and supports optional mode', async () => {
    const nextMissing = vi.fn()
    await requireAppCheck()(makeReq(), {} as never, nextMissing)
    expect(nextMissing.mock.calls[0][0]).toMatchObject({ status: 401, code: 'app_check_missing' })

    const nextOptional = vi.fn()
    await requireAppCheck({ optional: true })(makeReq(), {} as never, nextOptional)
    expect(nextOptional).toHaveBeenCalledWith()

    const verifier = vi.fn().mockResolvedValue({ appId: 'app-1' })
    const nextValid = vi.fn()
    await requireAppCheck({ verifyToken: verifier })(makeReq({ 'X-Firebase-AppCheck': 'good-tok' }), {} as never, nextValid)
    expect(verifier).toHaveBeenCalledWith('good-tok')
    expect(nextValid).toHaveBeenCalledWith()

    const badVerifier = vi.fn().mockRejectedValue(new Error('expired'))
    const nextInvalid = vi.fn()
    await requireAppCheck({ verifyToken: badVerifier })(makeReq({ 'X-Firebase-AppCheck': 'bad' }), {} as never, nextInvalid)
    expect(nextInvalid.mock.calls[0][0]).toMatchObject({ status: 401, code: 'app_check_invalid' })
  })
})
