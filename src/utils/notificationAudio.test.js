
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  AUDIO_TONE_PROFILES,
  disposeNotificationAudio,
  initializeNotificationAudio,
  playNotificationSound,
  _resetNotificationAudioForTests,
} from './notificationAudio'

describe('notificationAudio', () => {
  let mockContext

  beforeEach(() => {
    mockContext = {
      state: 'running',
      currentTime: 0,
      destination: {},
      resume: vi.fn().mockResolvedValue(undefined),
      createOscillator: vi.fn(() => ({
        type: '',
        frequency: { setValueAtTime: vi.fn() },
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      })),
      createGain: vi.fn(() => ({
        gain: {
          setValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
      })),
    }

    const MockAudioContext = vi.fn(() => mockContext)
    vi.stubGlobal('AudioContext', MockAudioContext)
  })

  afterEach(() => {
    _resetNotificationAudioForTests()
    vi.unstubAllGlobals()
  })

  it('initializes the audio context', async () => {
    expect(await initializeNotificationAudio()).toBe(true)
    expect(globalThis.AudioContext).toHaveBeenCalledOnce()
  })

  it('resumes a suspended audio context', async () => {
  mockContext.state = 'suspended'
  mockContext.resume.mockImplementation(async () => {
    mockContext.state = 'running'
  })

  const result = await initializeNotificationAudio()

  expect(mockContext.resume).toHaveBeenCalledOnce()
  expect(result).toBe(true)
 })

  it('does not play sound before initialization', () => {
    expect(playNotificationSound()).toBe(false)
  })

  it('plays a chime after initialization', async () => {
    await initializeNotificationAudio()

    expect(playNotificationSound()).toBe(true)
    expect(mockContext.createOscillator).toHaveBeenCalledOnce()
    expect(mockContext.createGain).toHaveBeenCalledOnce()
  })

  it('returns false when audio is unsupported', async () => {
    vi.stubGlobal('AudioContext', undefined)

    expect(await initializeNotificationAudio()).toBe(false)
  })
})


describe('notificationAudio cooldown, node cleanup, profiles & disposal (#793)', () => {
  it('throttles rapid bursts within cooldown unless bypassCooldown is set', async () => {
    const osc = {
      type: '',
      frequency: { setValueAtTime: vi.fn() },
      connect: vi.fn(),
      disconnect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
      onended: null,
    }
    const gain = {
      gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
      connect: vi.fn(),
      disconnect: vi.fn(),
    }
    const close = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('AudioContext', vi.fn(() => ({
      state: 'running',
      currentTime: 0,
      destination: {},
      close,
      createOscillator: vi.fn(() => osc),
      createGain: vi.fn(() => gain),
    })))

    await initializeNotificationAudio()
    expect(playNotificationSound({ nowMs: 1_000 })).toBe(true)
    expect(playNotificationSound({ nowMs: 1_200 })).toBe(false)
    expect(playNotificationSound({ nowMs: 1_200, tone: 'emergency', bypassCooldown: true })).toBe(true)
    expect(osc.frequency.setValueAtTime).toHaveBeenLastCalledWith(AUDIO_TONE_PROFILES.emergency.frequency, 0)

    osc.onended()
    expect(osc.disconnect).toHaveBeenCalled()
    expect(gain.disconnect).toHaveBeenCalled()

    await disposeNotificationAudio()
    expect(close).toHaveBeenCalledOnce()
    expect(playNotificationSound({ nowMs: 5_000 })).toBe(false)
    _resetNotificationAudioForTests()
    vi.unstubAllGlobals()
  })
})
