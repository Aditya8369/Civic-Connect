import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  OCR_WORKER_IDLE_MS,
  createIdleWorkerEvictor,
  mapLocaleToOcrLanguage,
  raceWithAbortSignal,
} from './ocr'

describe('OCR multi-language mapping, idle eviction & AbortSignal (#709)', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('maps CivicConnect locales to Tesseract packs with optional +eng fallback', () => {
    expect(mapLocaleToOcrLanguage('hi-IN')).toBe('hin')
    expect(mapLocaleToOcrLanguage('mr')).toBe('mar')
    expect(mapLocaleToOcrLanguage('ta-IN', { includeEnglishFallback: true })).toBe('tam+eng')
    expect(mapLocaleToOcrLanguage('en-US', { includeEnglishFallback: true })).toBe('eng')
    expect(mapLocaleToOcrLanguage('xx-UNKNOWN')).toBe('eng')
  })

  it('evicts idle WASM worker only after all active tasks finish and TTL elapses', () => {
    const onEvict = vi.fn()
    const evictor = createIdleWorkerEvictor({ onEvict, idleMs: OCR_WORKER_IDLE_MS })

    evictor.beginTask()
    evictor.beginTask()
    evictor.endTask()
    vi.advanceTimersByTime(OCR_WORKER_IDLE_MS * 2)
    expect(onEvict).not.toHaveBeenCalled()

    evictor.endTask()
    vi.advanceTimersByTime(OCR_WORKER_IDLE_MS - 1)
    expect(onEvict).not.toHaveBeenCalled()

    vi.advanceTimersByTime(1)
    expect(onEvict).toHaveBeenCalledTimes(1)
  })

  it('cancels pending OCR promise cleanly on AbortSignal', async () => {
    const already = new AbortController()
    already.abort()
    await expect(raceWithAbortSignal(Promise.resolve('late'), already.signal)).rejects.toMatchObject({
      name: 'AbortError',
    })

    const active = new AbortController()
    const never = new Promise(() => {})
    const raced = raceWithAbortSignal(never, active.signal)
    active.abort()
    await expect(raced).rejects.toMatchObject({ name: 'AbortError' })
  })
})
