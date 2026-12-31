import { getFunctions, httpsCallable } from 'firebase/functions'
import { app } from './appInstance'

const functions = getFunctions(app, 'us-central1')
const translateCallable = httpsCallable(functions, 'translateComplaint')

export async function translateComplaint(input = {}) {
  const safeInput = input && typeof input === 'object' ? input : {}
  const title = typeof safeInput.title === 'string' ? safeInput.title : ''
  const description = typeof safeInput.description === 'string' ? safeInput.description : ''
  const sourceLanguage = safeInput.sourceLanguage || 'auto'
  const targetLanguage = safeInput.targetLanguage || 'en'

  if (!title.trim() && !description.trim()) {
    return {
      status: 'fallback',
      reason: 'empty_input',
      title: '',
      description: '',
    }
  }

  try {
    const result = await translateCallable({
      title,
      description,
      sourceLanguage,
      targetLanguage,
    })

    if (!result?.data || typeof result.data !== 'object') {
      return {
        status: 'fallback',
        reason: 'invalid_response',
      }
    }

    return result.data
  } catch (error) {
    console.error('Complaint translation unavailable:', error)
    return {
      status: 'failed',
      reason: error?.code || 'translation_request_failed',
    }
  }
}
