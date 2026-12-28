import crypto from 'node:crypto'
import nodemailer from 'nodemailer'

export const DEFAULT_FROM_EMAIL = 'CivicConnect <noreply@civicconnect.gov>'

export const DEFAULT_SMTP_TIMEOUTS = Object.freeze({
  connectionTimeout: 5_000,
  greetingTimeout: 5_000,
  socketTimeout: 10_000,
})

const RETRYABLE_ERROR_CODES = new Set(['ETIMEDOUT', 'ECONNRESET', 'ECONNREFUSED', 'EAI_AGAIN', 'ESOCKET'])

/**
 * Classifies whether an SMTP / network error is transient and safe to retry.
 */
export function isRetryableEmailError(error) {
  if (!error) return false
  const responseCode = Number(error.responseCode ?? error.statusCode ?? 0)
  if (responseCode >= 500 && responseCode < 600) return false
  if (responseCode >= 400 && responseCode < 500) return true
  const code = String(error.code || '').toUpperCase()
  if (RETRYABLE_ERROR_CODES.has(code)) return true
  return /\b(421|450|451|452|timeout|econnreset)\b/i.test(String(error.message || ''))
}

/**
 * Lightweight in-process circuit breaker to prevent cascading SMTP timeouts.
 */
export function createEmailCircuitBreaker({
  failureThreshold = 5,
  resetMs = 30_000,
  nowFn = () => Date.now(),
} = {}) {
  let failures = 0
  let openedAt = null

  return {
    getState() {
      if (openedAt === null) return 'closed'
      return nowFn() - openedAt >= resetMs ? 'half_open' : 'open'
    },
    canAttempt() {
      return this.getState() !== 'open'
    },
    recordSuccess() {
      failures = 0
      openedAt = null
    },
    recordFailure() {
      failures += 1
      if (failures >= failureThreshold) {
        openedAt = nowFn()
      }
    },
  }
}

/**
 * Determine email provider configuration from environment variables
 *
 * Supported providers:
 * - sendgrid: SENDGRID_API_KEY
 * - postmark: POSTMARK_SERVER_TOKEN
 * - smtp: SMTP_HOST (plus SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_SECURE)
 * - fallback: when no credentials or unconfigured
 */
export function getEmailConfig(env = process.env) {
  const from = env.EMAIL_FROM || env.FROM_EMAIL || DEFAULT_FROM_EMAIL
  const provider = (env.EMAIL_PROVIDER || '').toLowerCase()

  if (provider === 'sendgrid' || env.SENDGRID_API_KEY) {
    const apiKey = env.SENDGRID_API_KEY
    if (!apiKey) {
      return { provider: 'fallback', from, reason: 'Missing SENDGRID_API_KEY' }
    }
    return {
      provider: 'sendgrid',
      from,
      apiKey,
      transportOptions: {
        host: env.SENDGRID_HOST || 'smtp.sendgrid.net',
        port: Number(env.SENDGRID_PORT) || 587,
        secure: env.SENDGRID_SECURE === 'true',
        auth: {
          user: 'apikey',
          pass: apiKey,
        },
      },
    }
  }

  if (provider === 'postmark' || env.POSTMARK_SERVER_TOKEN) {
    const serverToken = env.POSTMARK_SERVER_TOKEN
    if (!serverToken) {
      return { provider: 'fallback', from, reason: 'Missing POSTMARK_SERVER_TOKEN' }
    }
    return {
      provider: 'postmark',
      from,
      serverToken,
      transportOptions: {
        host: env.POSTMARK_HOST || 'smtp.postmarkapp.com',
        port: Number(env.POSTMARK_PORT) || 587,
        secure: env.POSTMARK_SECURE === 'true',
        auth: {
          user: serverToken,
          pass: serverToken,
        },
      },
    }
  }

  if (provider === 'smtp' || env.SMTP_HOST) {
    const host = env.SMTP_HOST
    if (!host) {
      return { provider: 'fallback', from, reason: 'Missing SMTP_HOST' }
    }
    const transportOptions = {
      host,
      port: Number(env.SMTP_PORT) || 587,
      secure: env.SMTP_SECURE === 'true' || env.SMTP_PORT === '465',
    }
    if (env.SMTP_USER || env.SMTP_PASS) {
      transportOptions.auth = {
        user: env.SMTP_USER || '',
        pass: env.SMTP_PASS || '',
      }
    }
    return {
      provider: 'smtp',
      from,
      transportOptions,
    }
  }

  return {
    provider: 'fallback',
    from,
    reason: 'No SMTP or provider credentials configured',
  }
}

/**
 * Fallback transport that logs warnings instead of crashing and never reports fake deliveries.
 */
export function createFallbackTransport(reason = 'Credentials not configured') {
  return {
    isFallback: true,
    async sendMail(mailOptions) {
      console.warn(
        `[EmailNotification] Fallback transport: email to ${mailOptions.to} ("${mailOptions.subject}") not sent. Reason: ${reason}`
      )
      return {
        messageId: `<mock-${crypto.randomUUID()}@civicconnect.local>`,
        accepted: [],
        rejected: [],
        pending: [],
        delivered: false,
        response: 'Fallback transport: email not sent',
        fallback: true,
      }
    },
  }
}

/**
 * Create a Nodemailer transporter with explicit timeouts and optional pooling.
 */
export function createTransporter(options = {}) {
  const env = options.env || process.env
  const config = options.config || getEmailConfig(env)

  if (config.provider === 'fallback') {
    console.warn(`[EmailNotification] Warning: ${config.reason || 'No email credentials configured'}. Using fallback transporter.`)
    return createFallbackTransport(config.reason)
  }

  try {
    const transportOptions = {
      ...DEFAULT_SMTP_TIMEOUTS,
      ...(options.pool !== false ? { pool: true, maxConnections: 5, maxMessages: 100 } : {}),
      ...config.transportOptions,
    }
    return nodemailer.createTransport(transportOptions)
  } catch (err) {
    console.warn('[EmailNotification] Failed to initialize nodemailer transporter, falling back:', err.message)
    return createFallbackTransport(err.message)
  }
}

/**
 * Dispatch an email with transient retry, optional circuit breaker, and graceful error recovery (never throws).
 */
export async function sendEmail(
  mailOptions,
  customTransporter = null,
  env = process.env,
  { maxRetries = 2, retryDelayMs = 0, circuitBreaker = null } = {}
) {
  try {
    if (circuitBreaker && !circuitBreaker.canAttempt()) {
      return { success: false, error: 'Email circuit breaker is open', circuitOpen: true }
    }

    const config = getEmailConfig(env)
    const transporter = customTransporter || createTransporter({ config, env })

    const finalMailOptions = {
      from: mailOptions.from || config.from || DEFAULT_FROM_EMAIL,
      to: mailOptions.to,
      subject: mailOptions.subject,
      text: mailOptions.text,
      html: mailOptions.html,
      replyTo: mailOptions.replyTo || config.from || DEFAULT_FROM_EMAIL,
      ...mailOptions,
    }

    if (!finalMailOptions.to) {
      console.warn('[EmailNotification] sendEmail skipped: recipient "to" address is missing')
      return { success: false, error: 'Recipient "to" address is required' }
    }

    const maxAttempts = Math.max(1, 1 + Number(maxRetries || 0))
    let lastError = null

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const info = await transporter.sendMail(finalMailOptions)
        circuitBreaker?.recordSuccess()
        return {
          success: true,
          messageId: info.messageId,
          fallback: Boolean(info.fallback),
          delivered: info.delivered !== false,
          attempts: attempt,
          info,
        }
      } catch (err) {
        lastError = err
        if (attempt >= maxAttempts || !isRetryableEmailError(err)) {
          break
        }
        if (retryDelayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, retryDelayMs * attempt))
        }
      }
    }

    circuitBreaker?.recordFailure()
    console.warn('[EmailNotification] Error occurred while sending email:', lastError?.message)
    return {
      success: false,
      error: lastError?.message || 'Unknown email delivery error',
      retryable: isRetryableEmailError(lastError),
    }
  } catch (error) {
    circuitBreaker?.recordFailure()
    console.warn('[EmailNotification] Error occurred while sending email:', error.message)
    return {
      success: false,
      error: error.message,
    }
  }
}

