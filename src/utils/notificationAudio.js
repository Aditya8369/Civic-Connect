
export const DEFAULT_AUDIO_COOLDOWN_MS = 750

export const AUDIO_TONE_PROFILES = Object.freeze({
  default: Object.freeze({ frequency: 880, durationSec: 0.2, gain: 0.15, type: 'sine' }),
  warning: Object.freeze({ frequency: 660, durationSec: 0.25, gain: 0.18, type: 'triangle' }),
  emergency: Object.freeze({ frequency: 1046.5, durationSec: 0.35, gain: 0.2, type: 'sine' }),
})

let audioContext = null
let lastPlayedAtMs = 0

/**
 * Initializes audio after a user interaction, such as enabling the sound
 * preference. Browsers may block audio until the user interacts with the page.
 */
export async function initializeNotificationAudio() {
  const AudioContextClass =
    globalThis.AudioContext || globalThis.webkitAudioContext

  if (!AudioContextClass) {
    return false
  }

  try {
    if (!audioContext) {
      audioContext = new AudioContextClass()
    }

    if (audioContext.state === 'suspended') {
      await audioContext.resume()
    }

    return audioContext.state === 'running'
  } catch (error) {
    console.warn('Could not initialize notification audio:', error)
    return false
  }
}

/**
 * Plays a short notification chime with burst-cooldown throttling and node cleanup.
 * Audio must have been initialized through a user interaction first.
 */
export function playNotificationSound({
  tone = 'default',
  cooldownMs = DEFAULT_AUDIO_COOLDOWN_MS,
  bypassCooldown = false,
  nowMs = Date.now(),
} = {}) {
  if (!audioContext || audioContext.state !== 'running') {
    return false
  }

  if (!bypassCooldown && cooldownMs > 0 && lastPlayedAtMs > 0 && nowMs - lastPlayedAtMs < cooldownMs) {
    return false
  }

  const profile = AUDIO_TONE_PROFILES[tone] || AUDIO_TONE_PROFILES.default

  try {
    const oscillator = audioContext.createOscillator()
    const gain = audioContext.createGain()

    oscillator.type = profile.type
    oscillator.frequency.setValueAtTime(profile.frequency, audioContext.currentTime)

    gain.gain.setValueAtTime(profile.gain, audioContext.currentTime)
    gain.gain.exponentialRampToValueAtTime(
      0.001,
      audioContext.currentTime + profile.durationSec
    )

    oscillator.connect(gain)
    gain.connect(audioContext.destination)

    oscillator.onended = () => {
      try {
        oscillator.disconnect?.()
        gain.disconnect?.()
      } catch {
        // Ignore already-disconnected nodes
      }
    }

    oscillator.start()
    oscillator.stop(audioContext.currentTime + profile.durationSec)
    lastPlayedAtMs = nowMs

    return true
  } catch (error) {
    console.warn('Could not play notification sound:', error)
    return false
  }
}

/**
 * Closes and releases the shared AudioContext during application teardown.
 */
export async function disposeNotificationAudio() {
  const ctx = audioContext
  audioContext = null
  lastPlayedAtMs = 0
  if (ctx && typeof ctx.close === 'function') {
    try {
      await ctx.close()
    } catch {
      // Ignore close errors on already-closed contexts
    }
  }
}

/** Resets the audio context between tests. */
export function _resetNotificationAudioForTests() {
  audioContext = null
  lastPlayedAtMs = 0
}
