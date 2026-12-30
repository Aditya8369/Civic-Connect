// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { exportConflictsToCsv, exportConflictsToPdf } from './utilityConflictExport'

const mocks = vi.hoisted(() => ({
  save: vi.fn(),
  text: vi.fn(),
  setFontSize: vi.fn(),
  setTextColor: vi.fn(),
  autoTable: vi.fn(),
}))

vi.mock('jspdf', () => ({
  default: class {
    setFontSize = mocks.setFontSize
    text = mocks.text
    setTextColor = mocks.setTextColor
    save = mocks.save
  },
}))

vi.mock('jspdf-autotable', () => ({
  default: mocks.autoTable,
}))

describe('utilityConflictExport empty-dataset guardrails and CSV/PDF formatting (Issue #873)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    URL.createObjectURL = vi.fn(() => 'blob:mock-url')
    URL.revokeObjectURL = vi.fn()
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('returns false and skips export for empty, null, or undefined datasets', () => {
    expect(exportConflictsToCsv([])).toBe(false)
    expect(exportConflictsToCsv(null)).toBe(false)
    expect(exportConflictsToPdf([])).toBe(false)
    expect(exportConflictsToPdf(undefined)).toBe(false)
    expect(URL.createObjectURL).not.toHaveBeenCalled()
    expect(mocks.save).not.toHaveBeenCalled()
  })

  it('exports valid conflict records to CSV and PDF', () => {
    const conflicts = [
      {
        id: 'c-1',
        excavationCode: 'EX-1',
        utilityCode: 'UT-1',
        utilityCategory: 'water',
        riskLevel: 'high',
        status: 'open',
        distanceMeters: 2.5,
        intersects: false,
        reasons: ['Near main', 'Shallow depth'],
      },
    ]

    expect(exportConflictsToCsv(conflicts)).toBe(true)
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1)

    exportConflictsToPdf(conflicts)
    expect(mocks.autoTable).toHaveBeenCalledTimes(1)
    expect(mocks.save).toHaveBeenCalledTimes(1)
  })
})
