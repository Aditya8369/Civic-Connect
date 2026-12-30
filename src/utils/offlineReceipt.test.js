import { describe, expect, it } from 'vitest'
import { generateDraftId, generateLocalReceiptId } from './offlineReceipt'

describe('offlineReceipt identifier generation and invalid-date guardrails (Issue #872)', () => {
  it('generates formatted receipt IDs for valid dates', () => {
    const id = generateLocalReceiptId(new Date(2026, 0, 5))
    expect(id).toMatch(/^OFF-20260105-[A-Z0-9]{4}$/)
  })

  it('falls back safely for null, undefined, and invalid dates without NaN', () => {
    for (const bad of [null, undefined, 'invalid-date', new Date('invalid')]) {
      const id = generateLocalReceiptId(bad)
      expect(id).toMatch(/^OFF-\d{8}-[A-Z0-9]{4}$/)
      expect(id).not.toContain('NaN')

      const draftId = generateDraftId(bad)
      expect(draftId).toBeTruthy()
      expect(draftId).not.toContain('NaN')
    }
  })
})
