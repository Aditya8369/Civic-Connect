import type { RequestHandler } from 'express'
import { getAppCheck } from 'firebase-admin/app-check'
import { getAdminAuth } from '../admin.js'

export class ApiError extends Error {
  constructor(public status: number, message: string, public code = 'request_error') {
    super(message)
    this.name = 'ApiError'
  }
}

export function normalizeRoleList(input: unknown): string[] {
  if (!Array.isArray(input)) return []
  return input
    .filter((r): r is string => typeof r === 'string' && r.trim().length > 0)
    .map((r) => r.trim().toLowerCase())
}

/**
 * Classifies Firebase Admin token verification failures into precise HTTP status codes
 * so transient outages return 503 instead of forcing clients to log out with 401.
 */
export function classifyAuthError(error: unknown): ApiError {
  const err = error as { code?: string; message?: string } | null
  const code = String(err?.code || '').toLowerCase()

  if (code === 'auth/id-token-revoked') {
    return new ApiError(401, 'Your session has been revoked. Please sign in again.', 'token_revoked')
  }
  if (code === 'auth/id-token-expired') {
    return new ApiError(401, 'The Bearer token has expired.', 'token_expired')
  }
  if (code === 'auth/user-disabled') {
    return new ApiError(403, 'This account has been disabled.', 'account_disabled')
  }
  if (
    code === 'auth/internal-error' ||
    code === 'app/network-error' ||
    code === 'auth/project-not-found' ||
    code === 'econnreset' ||
    code === 'etimedout'
  ) {
    return new ApiError(503, 'Authentication service is temporarily unavailable.', 'auth_service_unavailable')
  }
  return new ApiError(401, 'The Bearer token is invalid or expired.', 'unauthenticated')
}

export function requireAuth(roles: string[] = []): RequestHandler {
  const requiredRoles = normalizeRoleList(roles)

  return async (req, _res, next) => {
    const authorization = req.get('authorization')
    const match = authorization?.match(/^Bearer\s+(\S+)$/i)
    if (!match) return next(new ApiError(401, 'A valid Bearer token is required.', 'unauthenticated'))

    try {
      const decoded = await getAdminAuth().verifyIdToken(match[1], requiredRoles.length > 0)
      req.user = decoded

      if (requiredRoles.length) {
        const claims = decoded as typeof decoded & { role?: string; roles?: string[] }
        const userRoles = normalizeRoleList([
          claims.role,
          ...(Array.isArray(claims.roles) ? claims.roles : []),
        ])
        const hasAccess =
          userRoles.includes('super_admin') ||
          requiredRoles.some((role) => userRoles.includes(role))

        if (!hasAccess) {
          return next(new ApiError(403, 'You do not have permission to access this resource.', 'permission_denied'))
        }
      }
      return next()
    } catch (error) {
      return next(classifyAuthError(error))
    }
  }
}

export function requireAppCheck(options: {
  optional?: boolean
  verifyToken?: (token: string) => Promise<unknown>
} = {}): RequestHandler {
  const optional = Boolean(options.optional)
  const verifier = options.verifyToken ?? ((token: string) => getAppCheck().verifyToken(token))

  return async (req, _res, next) => {
    const token = req.get('x-firebase-appcheck')?.trim()
    if (!token) {
      if (optional) return next()
      return next(new ApiError(401, 'A valid App Check token is required.', 'app_check_missing'))
    }
    try {
      await verifier(token)
      return next()
    } catch {
      return next(new ApiError(401, 'The App Check token is invalid or expired.', 'app_check_invalid'))
    }
  }
}
