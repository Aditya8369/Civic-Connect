export const SUPPORTED_SPEECH_LANGUAGES = [
  { code: 'en-US', short: 'en', label: 'English' },
  { code: 'hi-IN', short: 'hi', label: 'हिन्दी (Hindi)' },
  { code: 'mr-IN', short: 'mr', label: 'मराठी (Marathi)' },
  { code: 'ta-IN', short: 'ta', label: 'தமிழ் (Tamil)' },
  { code: 'te-IN', short: 'te', label: 'తెలుగు (Telugu)' },
  { code: 'bn-IN', short: 'bn', label: 'বাংলা (Bengali)' },
  { code: 'es-ES', short: 'es', label: 'Español (Spanish)' },
]

const MAX_TITLE_LENGTH = 80

export function mapUiLanguageToSpeechLocale(uiLang = 'en') {
  if (typeof uiLang !== 'string') return 'en-US'
  const normalized = uiLang.trim().toLowerCase()
  if (!normalized) return 'en-US'
  const match = SUPPORTED_SPEECH_LANGUAGES.find(
    (l) => l.short.toLowerCase() === normalized || l.code.toLowerCase() === normalized
  )
  return match ? match.code : 'en-US'
}

/**
 * Formats bilingual complaint title & description from vernacular transcript and optional English summary.
 */
export function buildBilingualComplaintFields(input = {}) {
  const safeInput = input && typeof input === 'object' ? input : {}
  const cleanTranscript = typeof safeInput.transcript === 'string' ? safeInput.transcript.trim() : ''
  const cleanEnglish =
    typeof safeInput.englishSummary === 'string' ? safeInput.englishSummary.trim() : ''
  const cleanEnglishTitle =
    typeof safeInput.englishTitle === 'string' ? safeInput.englishTitle.trim() : ''
  const speechLanguage =
    typeof safeInput.speechLanguage === 'string' && safeInput.speechLanguage.trim()
      ? safeInput.speechLanguage.trim()
      : 'en-US'

  if (!cleanTranscript && !cleanEnglish && !cleanEnglishTitle) {
    return { title: '', description: '' }
  }

  const isNonEnglish = !speechLanguage.toLowerCase().startsWith('en')
  const firstSentence =
    cleanTranscript.split(/[.!?\n।]+/).find((s) => s.trim())?.trim() || cleanTranscript

  let title = (cleanEnglishTitle || firstSentence).slice(0, MAX_TITLE_LENGTH)
  if (
    isNonEnglish &&
    cleanEnglishTitle &&
    firstSentence &&
    cleanEnglishTitle !== firstSentence
  ) {
    title = `${firstSentence.slice(0, 38)} / ${cleanEnglishTitle.slice(0, 38)}`
  }

  let description = cleanTranscript || cleanEnglish
  if (isNonEnglish && cleanTranscript && cleanEnglish && cleanEnglish !== cleanTranscript) {
    description = `[Original (${speechLanguage})]: ${cleanTranscript}\n\n[English Summary]: ${cleanEnglish}`
  }

  return { title, description }
}

/**
 * Speaks resolution/status update aloud via Web Speech Synthesis API for accessibility.
 */
export function speakResolutionUpdate(text, lang = 'en-US', { onStart, onEnd, onError } = {}) {
  const cleanText = typeof text === 'string' ? text.trim() : ''
  if (!cleanText) return false

  if (
    typeof window === 'undefined' ||
    !('speechSynthesis' in window) ||
    typeof SpeechSynthesisUtterance === 'undefined'
  ) {
    onError?.(new Error('Text-to-Speech is not supported in this browser.'))
    return false
  }

  try {
    window.speechSynthesis.cancel()
    const utterance = new SpeechSynthesisUtterance(cleanText)
    utterance.lang = mapUiLanguageToSpeechLocale(lang)
    utterance.rate = 0.95
    utterance.onstart = () => onStart?.()
    utterance.onend = () => onEnd?.()
    utterance.onerror = (err) => onError?.(err)
    window.speechSynthesis.speak(utterance)
    return true
  } catch (err) {
    onError?.(err)
    return false
  }
}

export function stopSpeechSynthesis() {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel()
    } catch {
      // Safe ignore
    }
  }
}
