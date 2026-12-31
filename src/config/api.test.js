import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { allowApiOriginInCsp, resolveApiBaseUrl } from './api'

const indexHtml = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8')

describe('resolveApiBaseUrl', () => {
  it('derives the function URL from the Firebase project', () => {
    expect(resolveApiBaseUrl({ VITE_FIREBASE_PROJECT_ID: 'demo' })).toBe('https://us-central1-demo.cloudfunctions.net/api')
    expect(resolveApiBaseUrl()).toBe('https://us-central1-civicconnect-ci.cloudfunctions.net/api')
  })

  it('uses the Functions emulator when emulators are enabled', () => {
    expect(resolveApiBaseUrl({ VITE_FIREBASE_PROJECT_ID: 'demo', VITE_USE_EMULATORS: 'true' }))
      .toBe('http://127.0.0.1:5001/demo/us-central1/api')
  })

  it('prefers a configured URL and removes trailing slashes', () => {
    expect(resolveApiBaseUrl({ VITE_API_BASE_URL: ' https://api.example.test/v/ ' })).toBe('https://api.example.test/v')
    expect(resolveApiBaseUrl({ VITE_API_BASE_URL: 'http://localhost:9000' })).toBe('http://localhost:9000')
    expect(resolveApiBaseUrl({ VITE_API_BASE_URL: 'http://127.0.0.1:9000/api//' })).toBe('http://127.0.0.1:9000/api')
  })

  it.each(['api.example.test', '/api', 'http://api.example.test', 'ftp://localhost'])('rejects %s', (url) => {
    expect(() => resolveApiBaseUrl({ VITE_API_BASE_URL: url })).toThrow('VITE_API_BASE_URL')
  })
})

describe('allowApiOriginInCsp', () => {
  const baseUrl = 'https://us-central1-demo.cloudfunctions.net/api'

  it('adds only the exact API origin to connect-src in the real policy', () => {
    const result = allowApiOriginInCsp(indexHtml, baseUrl)
    expect(result.match(/connect-src ([^;]*);/)[1].split(' ')).toContain('https://us-central1-demo.cloudfunctions.net')
    expect(result.replace(' https://us-central1-demo.cloudfunctions.net', '')).toBe(indexHtml)
  })

  it('does not add the origin twice', () => {
    const once = allowApiOriginInCsp(indexHtml, baseUrl)
    expect(allowApiOriginInCsp(once, baseUrl)).toBe(once)
  })
})
