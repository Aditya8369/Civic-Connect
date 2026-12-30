// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { getPurifier, sanitizeMarkdown, sanitizeText } from './sanitize'

describe('sanitizeText and sanitizeMarkdown (Issue #876)', () => {
  it('returns empty string for null, undefined, empty, and whitespace-only inputs', () => {
    expect(sanitizeText(null)).toBe('')
    expect(sanitizeText(undefined)).toBe('')
    expect(sanitizeText('')).toBe('')
    expect(sanitizeText('   \n\t  ')).toBe('')
    expect(sanitizeMarkdown(null)).toBe('')
    expect(sanitizeMarkdown(undefined)).toBe('')
    expect(sanitizeMarkdown('   ')).toBe('')
  })

  it('strips HTML tags, script payloads, and event handlers in sanitizeText', () => {
    expect(sanitizeText('<b>Hello</b> <script>alert(1)</script>World')).toBe('Hello World')
    expect(sanitizeText('<img src=x onerror=alert(1)>Safe')).toBe('Safe')
    expect(sanitizeText('<svg onload=alert(1)>Text</svg>')).toBe('Text')
  })

  it('preserves safe markdown tags while stripping scripts and dangerous URLs in sanitizeMarkdown', () => {
    const safe = sanitizeMarkdown('<p><strong>Bold</strong> and <em>italic</em></p>')
    expect(safe).toContain('<strong>Bold</strong>')
    expect(safe).toContain('<em>italic</em>')

    const xss = sanitizeMarkdown('<a href="javascript:alert(1)" onclick="alert(2)">Click</a>')
    expect(xss).not.toContain('javascript:')
    expect(xss).not.toContain('onclick')
  })

  it('provides a working purifier instance', () => {
    const purifier = getPurifier()
    expect(typeof purifier?.sanitize).toBe('function')
  })
})
