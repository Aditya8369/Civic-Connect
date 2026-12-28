// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  buildBilingualComplaintFields,
  mapUiLanguageToSpeechLocale,
  speakResolutionUpdate,
  stopSpeechSynthesis,
} from './voiceTranslation'

describe('voiceTranslation locale, bilingual formatting, and speech cleanup (Issue #775)', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  describe('mapUiLanguageToSpeechLocale', () => {
    it('maps supported short and full locale codes case-insensitively with trimming', () => {
      expect(mapUiLanguageToSpeechLocale('en')).toBe('en-US')
      expect(mapUiLanguageToSpeechLocale('hi')).toBe('hi-IN')
      expect(mapUiLanguageToSpeechLocale('  HI-in  ')).toBe('hi-IN')
      expect(mapUiLanguageToSpeechLocale('es')).toBe('es-ES')
    })

    it('falls back to en-US for unknown, empty, null, undefined, or non-string inputs', () => {
      expect(mapUiLanguageToSpeechLocale('fr')).toBe('en-US')
      expect(mapUiLanguageToSpeechLocale('')).toBe('en-US')
      expect(mapUiLanguageToSpeechLocale('   ')).toBe('en-US')
      expect(mapUiLanguageToSpeechLocale(null)).toBe('en-US')
      expect(mapUiLanguageToSpeechLocale(undefined)).toBe('en-US')
      expect(mapUiLanguageToSpeechLocale(123)).toBe('en-US')
    })
  })

  describe('buildBilingualComplaintFields', () => {
    it('handles empty, null, and undefined inputs safely', () => {
      expect(buildBilingualComplaintFields({})).toEqual({ title: '', description: '' })
      expect(buildBilingualComplaintFields(null)).toEqual({ title: '', description: '' })
      expect(
        buildBilingualComplaintFields({ transcript: '   ', englishSummary: null })
      ).toEqual({ title: '', description: '' })
    })

    it('formats non-English bilingual title and description and respects 80-char title limit', () => {
      const longVernacular = 'सड़क पर बड़ा गड्ढा है '.repeat(5)
      const longEnglish = 'Large pothole on main road '.repeat(5)

      const result = buildBilingualComplaintFields({
        transcript: longVernacular,
        englishSummary: longEnglish,
        englishTitle: longEnglish,
        speechLanguage: 'hi-IN',
      })

      expect(result.title.length).toBeLessThanOrEqual(80)
      expect(result.title).toContain(' / ')
      expect(result.description).toContain('[Original (hi-IN)]:')
      expect(result.description).toContain('[English Summary]:')
    })

    it('avoids duplicate bilingual description when source and translated text are identical', () => {
      const result = buildBilingualComplaintFields({
        transcript: 'Pothole',
        englishSummary: 'Pothole',
        speechLanguage: 'hi-IN',
      })
      expect(result.description).toBe('Pothole')
    })
  })

  describe('speakResolutionUpdate & stopSpeechSynthesis', () => {
    it('cancels existing speech and speaks with mapped locale', () => {
      const cancel = vi.fn()
      const speak = vi.fn()
      vi.stubGlobal('speechSynthesis', { cancel, speak })
      vi.stubGlobal(
        'SpeechSynthesisUtterance',
        class {
          constructor(text) {
            this.text = text
          }
        }
      )

      const ok = speakResolutionUpdate('Issue resolved', 'hi')
      expect(ok).toBe(true)
      expect(cancel).toHaveBeenCalledTimes(1)
      expect(speak).toHaveBeenCalledTimes(1)
      expect(speak.mock.calls[0][0].text).toBe('Issue resolved')
      expect(speak.mock.calls[0][0].lang).toBe('hi-IN')

      stopSpeechSynthesis()
      expect(cancel).toHaveBeenCalledTimes(2)
    })

    it('does not speak empty or whitespace-only text and handles missing SpeechSynthesisUtterance', () => {
      expect(speakResolutionUpdate('   ')).toBe(false)

      const onError = vi.fn()
      vi.stubGlobal('SpeechSynthesisUtterance', undefined)
      expect(speakResolutionUpdate('Hello', 'en', { onError })).toBe(false)
      expect(onError).toHaveBeenCalledTimes(1)
    })
  })
})
