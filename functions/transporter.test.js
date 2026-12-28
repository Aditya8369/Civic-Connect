import { describe, it, expect, vi } from 'vitest'
import nodemailer from 'nodemailer'
import {
  DEFAULT_SMTP_TIMEOUTS,
  createEmailCircuitBreaker,
  createFallbackTransport,
  createTransporter,
  isRetryableEmailError,
  sendEmail,
} from './transporter.js'

describe('transporter pooling, retries, circuit breaker & honest fallback (#704)', () => {
  it('classifies transient SMTP/network errors vs permanent 5xx errors', () => {
    expect(isRetryableEmailError({ responseCode: 421, message: 'Try again later' })).toBe(true)
    expect(isRetryableEmailError({ code: 'ETIMEDOUT', message: 'timeout' })).toBe(true)
    expect(isRetryableEmailError({ responseCode: 550, message: 'Mailbox unavailable' })).toBe(false)
  })

  it('uses honest fallback semantics with empty accepted array and delivered=false', async () => {
    const transport = createFallbackTransport('no creds')
    const info = await transport.sendMail({ to: 'a@example.test', subject: 'Test' })
    expect(info.fallback).toBe(true)
    expect(info.delivered).toBe(false)
    expect(info.accepted).toEqual([])
    expect(info.messageId).toMatch(/^<mock-[a-f0-9-]+@civicconnect\.local>$/i)
  })

  it('applies SMTP timeouts and pooling when creating nodemailer transport', () => {
    const spy = vi.spyOn(nodemailer, 'createTransport').mockReturnValue({ sendMail: vi.fn() })
    createTransporter({ env: { SMTP_HOST: 'smtp.example.test', SMTP_PORT: '587' } })
    expect(spy).toHaveBeenCalledWith(expect.objectContaining({
      ...DEFAULT_SMTP_TIMEOUTS,
      pool: true,
      host: 'smtp.example.test',
    }))
    spy.mockRestore()
  })

  it('retries transient errors and fails fast on permanent 5xx errors', async () => {
    const transient = {
      sendMail: vi.fn()
        .mockRejectedValueOnce(Object.assign(new Error('421 busy'), { responseCode: 421 }))
        .mockResolvedValueOnce({ messageId: 'ok-1' }),
    }
    const ok = await sendEmail({ to: 'a@example.test', subject: 'Hi' }, transient)
    expect(ok.success).toBe(true)
    expect(ok.attempts).toBe(2)

    const permanent = {
      sendMail: vi.fn().mockRejectedValue(Object.assign(new Error('550 bad recipient'), { responseCode: 550 })),
    }
    const fail = await sendEmail({ to: 'bad@example.test', subject: 'Hi' }, permanent)
    expect(fail.success).toBe(false)
    expect(fail.retryable).toBe(false)
    expect(permanent.sendMail).toHaveBeenCalledTimes(1)
  })

  it('opens and half-opens circuit breaker across consecutive failures', async () => {
    let now = 1000
    const cb = createEmailCircuitBreaker({ failureThreshold: 2, resetMs: 5000, nowFn: () => now })
    const broken = { sendMail: vi.fn().mockRejectedValue(Object.assign(new Error('550'), { responseCode: 550 })) }

    await sendEmail({ to: 'a@example.test', subject: '1' }, broken, {}, { circuitBreaker: cb })
    await sendEmail({ to: 'a@example.test', subject: '2' }, broken, {}, { circuitBreaker: cb })
    expect(cb.getState()).toBe('open')

    const blocked = await sendEmail({ to: 'a@example.test', subject: '3' }, broken, {}, { circuitBreaker: cb })
    expect(blocked).toMatchObject({ success: false, circuitOpen: true })
    expect(broken.sendMail).toHaveBeenCalledTimes(2)

    now += 6000
    expect(cb.getState()).toBe('half_open')
  })
})
