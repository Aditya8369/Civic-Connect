import { describe, expect, it } from 'vitest'
import {
  buildMaintenanceIdempotencyKey,
  computeNextDueDate,
  daysBetween,
  scoreAssetForMaintenance,
} from './preventiveMaintenance'

describe('preventiveMaintenance date guardrails, idempotency, and risk scoring (Issue #773)', () => {
  describe('daysBetween', () => {
    it('calculates days between valid dates and clamps future fromIso to 0', () => {
      expect(daysBetween('2026-01-01', new Date('2026-01-11'))).toBe(10)
      expect(daysBetween('2026-01-11', new Date('2026-01-11'))).toBe(0)
      expect(daysBetween('2026-01-20', new Date('2026-01-11'))).toBe(0)
    })

    it('returns null for missing, null, undefined, or malformed dates', () => {
      expect(daysBetween(null, new Date('2026-01-11'))).toBeNull()
      expect(daysBetween(undefined, new Date('2026-01-11'))).toBeNull()
      expect(daysBetween('', new Date('2026-01-11'))).toBeNull()
      expect(daysBetween('not-a-date', new Date('2026-01-11'))).toBeNull()
      expect(daysBetween('2026-01-01', new Date('invalid'))).toBeNull()
    })
  })

  describe('computeNextDueDate', () => {
    it('computes next due date across month/year boundaries', () => {
      expect(computeNextDueDate('2026-12-20', 15)).toBe('2027-01-04')
    })

    it('returns null for invalid dates or non-positive/non-finite intervals', () => {
      expect(computeNextDueDate('bad-date', 30)).toBeNull()
      expect(computeNextDueDate('2026-01-01', 0)).toBeNull()
      expect(computeNextDueDate('2026-01-01', -10)).toBeNull()
      expect(computeNextDueDate('2026-01-01', Number.NaN)).toBeNull()
      expect(computeNextDueDate('2026-01-01', Infinity)).toBeNull()
    })
  })

  describe('buildMaintenanceIdempotencyKey', () => {
    it('builds deterministic keys and trims surrounding whitespace', () => {
      expect(buildMaintenanceIdempotencyKey('  sched-1 ', ' 2026-05-01 ')).toBe(
        'pm-sched-1-2026-05-01'
      )
    })

    it('rejects missing, whitespace-only, or invalid inputs', () => {
      expect(() => buildMaintenanceIdempotencyKey('', '2026-05-01')).toThrow()
      expect(() => buildMaintenanceIdempotencyKey('   ', '2026-05-01')).toThrow()
      expect(() => buildMaintenanceIdempotencyKey(null, '2026-05-01')).toThrow()
      expect(() => buildMaintenanceIdempotencyKey('sched-1', '')).toThrow()
      expect(() => buildMaintenanceIdempotencyKey('sched-1', 'not-a-date')).toThrow()
    })
  })

  describe('scoreAssetForMaintenance', () => {
    it('scores valid assets and clamps score between 0 and 100', () => {
      const result = scoreAssetForMaintenance(
        {
          id: 'asset-1',
          name: 'Main St Lamp',
          category: 'Streetlight',
          condition: 'Critical',
          linkedComplaintIds: ['c1', 'c2', 'c3', 'c4', 'c5', 'c6'],
          repairHistory: ['r1', 'r2', 'r3', 'r4', 'r5'],
          lastMaintenanceDate: '2025-01-01',
        },
        {},
        new Date('2026-01-01')
      )

      expect(result.score).toBe(100)
      expect(result.priority).toBe('Critical')
      expect(result.recommended).toBe(true)
    })

    it('handles null/missing asset and malformed arrays safely without NaN', () => {
      const result = scoreAssetForMaintenance(null, {}, new Date('2026-01-01'))
      expect(result.score).toBeGreaterThanOrEqual(0)
      expect(result.score).toBeLessThanOrEqual(100)
      expect(Number.isNaN(result.score)).toBe(false)
    })
  })
})
