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
