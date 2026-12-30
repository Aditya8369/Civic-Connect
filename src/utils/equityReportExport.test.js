import { beforeEach, describe, expect, it, vi } from 'vitest'
import { exportEquityReportCsv, exportEquityReportPdf } from './equityReportExport'

const mocks = vi.hoisted(() => ({
  save: vi.fn(),
  text: vi.fn(),
  setFontSize: vi.fn(),
  setTextColor: vi.fn(),
  autoTable: vi.fn(),
  downloadCsv: vi.fn(),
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

vi.mock('./csv', () => ({
  toCsv: vi.fn((rows) => rows.map((r) => r.join(',')).join('\n')),
  downloadCsv: mocks.downloadCsv,
  formatDateStamp: vi.fn(() => '2026-12-29'),
}))

describe('equityReportExport empty-dataset and numeric formatting guardrails (Issue #819)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns false and skips export for empty, null, or undefined datasets', () => {
    expect(exportEquityReportCsv([])).toBe(false)
    expect(exportEquityReportCsv(null)).toBe(false)
    expect(exportEquityReportPdf([])).toBe(false)
    expect(exportEquityReportPdf(undefined)).toBe(false)
    expect(mocks.downloadCsv).not.toHaveBeenCalled()
    expect(mocks.save).not.toHaveBeenCalled()
  })

  it('handles NaN and Infinity numeric fields safely without leaking into CSV/PDF output', () => {
    const wards = [
      {
        wardId: 'W1',
        wardName: 'Central',
        totalComplaints: 10,
        resolvedComplaints: 0,
        resolutionRate: Number.NaN,
        slaCompliance: Infinity,
        avgResolutionHours: null,
        scorecard: { score: Number.NaN },
      },
    ]

    expect(exportEquityReportCsv(wards)).toBe(true)
    const csvArg = mocks.downloadCsv.mock.calls[0][1]
    expect(csvArg).not.toContain('NaN')
    expect(csvArg).not.toContain('Infinity')

    expect(exportEquityReportPdf(wards)).toBe(true)
    expect(mocks.autoTable).toHaveBeenCalledTimes(1)
    expect(mocks.save).toHaveBeenCalledTimes(1)
  })
})
