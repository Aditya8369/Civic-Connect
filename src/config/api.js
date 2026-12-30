const FUNCTION_NAME = 'api'
const DEFAULT_REGION = 'us-central1'
const LOCAL_HOSTS = ['localhost', '127.0.0.1']

/**
 * Base URL of the Express API in functions/src/app.ts, without a trailing slash.
 *
 * vite.config.js uses this too, to allow the same origin in the Content Security
 * Policy, so it takes the environment as an argument and imports nothing.
 */
export function resolveApiBaseUrl(env = {}) {
  const configured = env.VITE_API_BASE_URL?.trim()
  if (configured) return parseBaseUrl(configured)

  const projectId = env.VITE_FIREBASE_PROJECT_ID || 'civicconnect-ci'

  return env.VITE_USE_EMULATORS === 'true'
    ? `http://127.0.0.1:5001/${projectId}/${DEFAULT_REGION}/${FUNCTION_NAME}`
    : `https://${DEFAULT_REGION}-${projectId}.cloudfunctions.net/${FUNCTION_NAME}`
}

/** Requests carry a sign-in token, so plain HTTP is accepted only on this machine. */
function parseBaseUrl(value) {
  let url

  try {
    url = new URL(value)
  } catch {
    throw new Error('VITE_API_BASE_URL must be a full URL.')
  }

  if (
    url.protocol !== 'https:' &&
    !(url.protocol === 'http:' && LOCAL_HOSTS.includes(url.hostname))
  ) {
    throw new Error('VITE_API_BASE_URL must use https, or http on localhost.')
  }

  return `${url.origin}${url.pathname}`.replace(/\/+$/, '')
}

/** Adds one exact origin to connect-src, leaving the rest of the policy unchanged. */
export function allowApiOriginInCsp(html, baseUrl) {
  const { origin } = new URL(baseUrl)

  return html.replace(/connect-src [^;"]*/, (directive) =>
    directive.split(' ').includes(origin)
      ? directive
      : `${directive.trimEnd()} ${origin}`
  )
}
