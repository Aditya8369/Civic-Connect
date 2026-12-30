import { describe, expect, it } from 'vitest'
import {
  anonymizeComplaintRecord,
  fuzzCoordinate,
  scrubPiiText,
} from './openDataScrubber'

describe('openDataScrubber PII redaction, coordinate bounds, and anonymization (Issue #774)', () => {
  describe('fuzzCoordinate', () => {
    it('fuzzes valid coordinates and clamps decimal precision', () => {
      expect(fuzzCoordinate(19.07609)).toBe(19.076)
      expect(fuzzCoordinate(-72.87771, 2)).toBe(-72.88)
      expect(fuzzCoordinate(19.07609, -2)).toBe(19)
      expect(fuzzCoordinate(19.07609, Number.NaN)).toBe(19.076)
    })

    it('rejects out-of-bounds, NaN, Infinity, null, and non-numeric coordinates', () => {
      expect(fuzzCoordinate(91, 3, 90)).toBeNull()
      expect(fuzzCoordinate(-91, 3, 90)).toBeNull()
      expect(fuzzCoordinate(181, 3, 180)).toBeNull()
      expect(fuzzCoordinate(-181, 3, 180)).toBeNull()
      expect(fuzzCoordinate(Number.NaN)).toBeNull()
      expect(fuzzCoordinate(Infinity)).toBeNull()
      expect(fuzzCoordinate(-Infinity)).toBeNull()
      expect(fuzzCoordinate(null)).toBeNull()
      expect(fuzzCoordinate(undefined)).toBeNull()
      expect(fuzzCoordinate('')).toBeNull()
      expect(fuzzCoordinate('abc')).toBeNull()
    })
  })

  describe('scrubPiiText', () => {
    it('redacts multiple emails and phone numbers while preserving non-PII text', () => {
      const input =
        'Contact Alice@Example.com or bob.smith@city.gov, call +91-9876543210 or (555) 123-4567 about #42.'
      const scrubbed = scrubPiiText(input)

      expect(scrubbed).not.toContain('Alice@Example.com')
      expect(scrubbed).not.toContain('bob.smith@city.gov')
      expect(scrubbed).not.toContain('9876543210')
      expect(scrubbed).not.toContain('123-4567')
      expect(scrubbed).toContain('[REDACTED_EMAIL]')
      expect(scrubbed).toContain('[REDACTED_PHONE]')
      expect(scrubbed).toContain('#42')
    })

    it('handles null, undefined, empty, and non-string inputs safely', () => {
      expect(scrubPiiText(null)).toBe('')
      expect(scrubPiiText(undefined)).toBe('')
      expect(scrubPiiText('')).toBe('')
      expect(scrubPiiText(12345)).toBe('')
    })
  })

  describe('anonymizeComplaintRecord', () => {
    it('removes direct identifiers, scrubs free-text, and fuzzes coordinates without mutating input', () => {
      const original = {
        id: 'cmp-1',
        userId: 'user-secret',
        citizenEmail: 'citizen@example.com',
        title: 'Pothole near john@example.com',
        category: 'Roads',
        latitude: 19.07609,
        longitude: 72.87771,
        upvotesCount: 5,
      }
      const snapshot = { ...original }

      const anonymized = anonymizeComplaintRecord(original, Date.now())

      expect(original).toEqual(snapshot)
      expect(anonymized.userId).toBeUndefined()
      expect(anonymized.citizenEmail).toBeUndefined()
      expect(anonymized.title).toBe('Pothole near [REDACTED_EMAIL]')
      expect(anonymized.latitude).toBe(19.076)
      expect(anonymized.longitude).toBe(72.878)
      expect(anonymized.upvotesCount).toBe(5)
    })

    it('handles null complaint records safely', () => {
      const result = anonymizeComplaintRecord(null)
      expect(result.id).toBe('UNKNOWN')
      expect(result.latitude).toBeNull()
      expect(result.longitude).toBeNull()
    })
  })
})
