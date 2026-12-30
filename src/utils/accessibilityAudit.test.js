import { describe, expect, it } from 'vitest'
import { auditAccessibility } from './accessibilityAudit'

describe('accessibilityAudit', () => {
  it('detects images without alternative text', () => {
    const root = document.createElement('main')
    root.innerHTML = '<img src="photo.png"><img src="logo.png" alt="Logo">'

    const result = auditAccessibility(root)

    expect(result.total).toBe(1)
    expect(result.findings[0].rule).toBe('missing-image-alt')
    expect(result.findings[0].severity).toBe('serious')
  })

  it('detects form controls without accessible labels', () => {
    const root = document.createElement('main')
    root.innerHTML = `
      <input id="name">
      <label for="email">Email</label>
      <input id="email">
    `

    const result = auditAccessibility(root)

    expect(result.findings).toHaveLength(1)
    expect(result.findings[0].rule).toBe('missing-form-label')
  })

  it('detects unnamed interactive elements', () => {
    const root = document.createElement('main')
    root.innerHTML = '<button></button><a href="/home">Home</a>'

    const result = auditAccessibility(root)

    expect(result.findings).toHaveLength(1)
    expect(result.findings[0].rule).toBe('missing-interactive-name')
  })

  it('detects skipped heading levels', () => {
    const root = document.createElement('main')
    root.innerHTML = '<h1>Page</h1><h3>Section</h3>'

    const result = auditAccessibility(root)

    expect(result.findings).toHaveLength(1)
    expect(result.findings[0].rule).toBe('heading-order')
  })

  it('returns an empty report for accessible markup', () => {
    const root = document.createElement('main')
    root.innerHTML = `
      <h1>Page</h1>
      <h2>Section</h2>
      <img src="logo.png" alt="Logo">
      <label for="name">Name</label>
      <input id="name">
      <button>Submit</button>
    `

    const result = auditAccessibility(root)

    expect(result.total).toBe(0)
    expect(result.findings).toEqual([])
  })
})
