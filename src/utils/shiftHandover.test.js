import { describe, expect, it } from 'vitest'
import {
  HANDOVER_STATUSES,
  buildHandoverRecord,
  canTransitionHandover,
  validateHandoverInput,
} from './shiftHandover'

const validInput = {
  outgoingOfficerId: 'off-1',
  outgoingOfficerName: 'Officer A',
  receivingOfficerId: 'off-2',
  receivingOfficerName: 'Officer B',
  workOrderIds: ['wo-1', 'wo-2'],
  progressSummary: 'Completed pothole patching on Main St.',
}

describe('shiftHandover sanitization, deduplication, and guardrails (Issue #770)', () => {
  describe('validateHandoverInput', () => {
    it('accepts valid handover input', () => {
      expect(validateHandoverInput(validInput)).toEqual({ valid: true })
    })

    it('rejects missing officers, same-officer handover, empty work orders, and blank summary', () => {
      expect(validateHandoverInput({ ...validInput, outgoingOfficerId: '' }).valid).toBe(false)
      expect(validateHandoverInput({ ...validInput, receivingOfficerId: '' }).valid).toBe(false)
      expect(
        validateHandoverInput({ ...validInput, receivingOfficerId: 'off-1' }).valid
      ).toBe(false)
      expect(validateHandoverInput({ ...validInput, workOrderIds: [] }).valid).toBe(false)
      expect(
        validateHandoverInput({ ...validInput, workOrderIds: ['   ', null, undefined] }).valid
      ).toBe(false)
      expect(validateHandoverInput({ ...validInput, progressSummary: '   \n\t  ' }).valid).toBe(
        false
      )
    })

    it('rejects overly long free-text fields', () => {
      const tooLong = 'a'.repeat(4001)
      expect(validateHandoverInput({ ...validInput, progressSummary: tooLong }).valid).toBe(false)
      expect(validateHandoverInput({ ...validInput, fieldObservations: tooLong }).valid).toBe(
        false
      )
    })
  })

  describe('canTransitionHandover', () => {
    it.each([
      [HANDOVER_STATUSES.PENDING, HANDOVER_STATUSES.ACCEPTED, true],
      [HANDOVER_STATUSES.PENDING, HANDOVER_STATUSES.REJECTED, true],
      [HANDOVER_STATUSES.PENDING, HANDOVER_STATUSES.REASSIGNED, true],
      [HANDOVER_STATUSES.PENDING, HANDOVER_STATUSES.PENDING, false],
      [HANDOVER_STATUSES.ACCEPTED, HANDOVER_STATUSES.REJECTED, false],
      [HANDOVER_STATUSES.REJECTED, HANDOVER_STATUSES.ACCEPTED, false],
      [HANDOVER_STATUSES.REASSIGNED, HANDOVER_STATUSES.ACCEPTED, false],
      ['unknown', HANDOVER_STATUSES.ACCEPTED, false],
      [HANDOVER_STATUSES.PENDING, 'unknown', false],
    ])('transition %s -> %s returns %s', (from, to, expected) => {
      expect(canTransitionHandover(from, to)).toBe(expected)
    })
  })

  describe('buildHandoverRecord', () => {
    it('filters, trims, and deduplicates workOrderIds while preserving order', () => {
      const originalIds = ['  wo-1 ', null, 'wo-2', 'wo-1', '', '   ', undefined, 42, 42]
      const record = buildHandoverRecord(
        { ...validInput, workOrderIds: originalIds },
        '2026-01-01T00:00:00.000Z'
      )

      expect(record.workOrderIds).toEqual(['wo-1', 'wo-2', 42])
      expect(originalIds).toEqual(['  wo-1 ', null, 'wo-2', 'wo-1', '', '   ', undefined, 42, 42])
      expect(record.status).toBe(HANDOVER_STATUSES.PENDING)
      expect(record.createdAtIso).toBe('2026-01-01T00:00:00.000Z')
    })

    it('sanitizes free-text fields, normalizes line endings, and strips control characters', () => {
      const record = buildHandoverRecord({
        ...validInput,
        progressSummary: '  Line 1\r\nLine 2\u0000  ',
        fieldObservations: '  Observed\rissue  ',
      })

      expect(record.progressSummary).toBe('Line 1\nLine 2')
      expect(record.fieldObservations).toBe('Observed\nissue')
    })
  })
})
