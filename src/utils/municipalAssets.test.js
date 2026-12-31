import { describe, expect, it } from 'vitest'
import { generateAssetId, validateAssetInput } from './municipalAssets'

describe('municipalAssets validation and ID generation (Issue #822)', () => {
  it('validates valid asset input and rejects missing or out-of-range fields', () => {
    expect(validateAssetInput({ name: 'Main St Lamp', category: 'Streetlight' })).toEqual({
      valid: true,
    })
    expect(validateAssetInput(null).valid).toBe(false)
    expect(validateAssetInput({ name: '   ', category: 'Streetlight' }).valid).toBe(false)
    expect(validateAssetInput({ name: 'Lamp', category: 'Invalid' }).valid).toBe(false)
    expect(
      validateAssetInput({ name: 'Lamp', category: 'Streetlight', latitude: 95 }).valid
    ).toBe(false)
    expect(
      validateAssetInput({ name: 'Lamp', category: 'Streetlight', longitude: -181 }).valid
    ).toBe(false)
  })

  it('generates formatted asset IDs and handles invalid dates safely', () => {
    expect(generateAssetId('Streetlight', new Date(2026, 4, 1))).toMatch(
      /^STR-202605-[A-Z0-9]{4}$/
    )
    expect(generateAssetId(null, new Date('invalid'))).toMatch(/^AST-\d{6}-[A-Z0-9]{4}$/)
  })
})

import {
  normalizeInspectionSnapshot,
  compareInspectionSnapshots,
} from './municipalAssets'

describe('municipal asset inspection snapshot comparison (Issue #864)', () => {
  it('normalizes inspection fields', () => {
    expect(
      normalizeInspectionSnapshot({
        assetId: ' AST-101 ',
        condition: ' POOR ',
        status: ' Active ',
      })
    ).toEqual({
      assetId: 'ast-101',
      condition: 'poor',
      maintenanceStatus: null,
      status: 'active',
    })
  })

  it('detects condition and maintenance changes', () => {
    expect(
      compareInspectionSnapshots(
        { assetId: 'AST-1', condition: 'good', maintenanceStatus: 'active' },
        { assetId: 'AST-1', condition: 'poor', maintenanceStatus: 'pending' }
      )
    ).toEqual([
      {
        field: 'condition',
        previousValue: 'good',
        currentValue: 'poor',
      },
      {
        field: 'maintenanceStatus',
        previousValue: 'active',
        currentValue: 'pending',
      },
    ])
  })

  it('returns an empty summary for unchanged snapshots', () => {
    expect(
      compareInspectionSnapshots(
        { assetId: 'AST-1', condition: 'good', status: 'active' },
        {
          assetId: 'AST-1',
          condition: 'good',
          status: 'active',
          updatedAt: '2026-12-31',
        }
      )
    ).toEqual([])
  })

  it('handles missing optional fields safely', () => {
    expect(
      compareInspectionSnapshots(
        { assetId: 'AST-1', condition: 'good' },
        { assetId: 'AST-1', condition: 'poor' }
      )
    ).toEqual([
      {
        field: 'condition',
        previousValue: 'good',
        currentValue: 'poor',
      },
    ])
  })

  it('does not mutate original snapshots', () => {
    const previous = { assetId: 'AST-1', condition: 'good' }
    const current = { assetId: 'AST-1', condition: 'poor' }

    compareInspectionSnapshots(previous, current)

    expect(previous.condition).toBe('good')
    expect(current.condition).toBe('poor')
  })

  it('handles invalid snapshots safely', () => {
    expect(normalizeInspectionSnapshot(null)).toBeNull()
    expect(compareInspectionSnapshots(null, {})).toEqual([])
  })
})
