import { describe, expect, it } from 'vitest'
import { validateMunicipalPerformanceReport } from './municipalReportValidator'

const validReport = {
  totalComplaints: 100,
  statusBreakdown: {
    Pending: 20,
    Resolved: 60,
    Rejected: 20,
  },
  resolvedComplaints: 60,
  unresolvedComplaints: 40,
  resolvedPercentage: 60,
  unresolvedPercentage: 40,
  departmentMetrics: {
    Roads: { total: 30 },
    Water: { total: 20 },
  },
  isComplete: true,
}

describe('municipalReportValidator (#871)', () => {
  it('accepts a consistent report', () => {
    const result = validateMunicipalPerformanceReport(validReport, {
      requiredDepartments: ['Roads', 'Water'],
    })

    expect(result.valid).toBe(true)
    expect(result.errorCount).toBe(0)
    expect(result.warningCount).toBe(0)
  })

  it('detects status breakdown total mismatch', () => {
    const result = validateMunicipalPerformanceReport({
      ...validReport,
      statusBreakdown: { Pending: 20, Resolved: 50, Rejected: 20 },
    })

    expect(result.findings.some(
      (item) => item.code === 'STATUS_TOTAL_MISMATCH'
    )).toBe(true)
  })

  it('detects resolved and unresolved total mismatch', () => {
    const result = validateMunicipalPerformanceReport({
      ...validReport,
      unresolvedComplaints: 30,
    })

    expect(result.findings.some(
      (item) => item.code === 'RESOLUTION_TOTAL_MISMATCH'
    )).toBe(true)
  })

  it('detects missing department metrics', () => {
    const result = validateMunicipalPerformanceReport(validReport, {
      requiredDepartments: ['Roads', 'Water', 'Electricity'],
    })

    expect(result.findings.some(
      (item) =>
        item.code === 'MISSING_DEPARTMENT_METRIC' &&
        item.message.includes('Electricity')
    )).toBe(true)
  })

  it('detects incorrect resolved percentage', () => {
    const result = validateMunicipalPerformanceReport({
      ...validReport,
      resolvedPercentage: 70,
    })

    expect(result.findings.some(
      (item) => item.code === 'RESOLVEDPERCENTAGE_MISMATCH'
    )).toBe(true)
  })

  it('detects incorrect unresolved percentage', () => {
    const result = validateMunicipalPerformanceReport({
      ...validReport,
      unresolvedPercentage: 30,
    })

    expect(result.findings.some(
      (item) => item.code === 'UNRESOLVEDPERCENTAGE_MISMATCH'
    )).toBe(true)
  })

  it('supports configurable percentage tolerance', () => {
    const report = {
      ...validReport,
      resolvedPercentage: 60.05,
    }

    expect(
      validateMunicipalPerformanceReport(report, {
        percentageTolerance: 0.1,
      }).valid
    ).toBe(true)
  })

  it('reports missing metrics as warnings for incomplete periods', () => {
    const report = {
      ...validReport,
      isComplete: false,
      resolvedComplaints: undefined,
      unresolvedComplaints: undefined,
      resolvedPercentage: undefined,
      unresolvedPercentage: undefined,
    }

    const result = validateMunicipalPerformanceReport(report)

    expect(result.warningCount).toBeGreaterThan(0)
    expect(result.errorCount).toBe(0)
    expect(result.valid).toBe(true)
  })

  it('detects invalid status counts', () => {
    const result = validateMunicipalPerformanceReport({
      ...validReport,
      statusBreakdown: { Pending: -1, Resolved: 60, Rejected: 20 },
    })

    expect(result.findings.some(
      (item) => item.code === 'INVALID_STATUS_COUNT'
    )).toBe(true)
  })

  it('rejects invalid percentages', () => {
    const result = validateMunicipalPerformanceReport({
      ...validReport,
      resolvedPercentage: 120,
    })

    expect(result.findings.some(
      (item) => item.code === 'INVALID_RESOLVEDPERCENTAGE'
    )).toBe(true)
  })

  it('handles zero complaint totals safely', () => {
    const result = validateMunicipalPerformanceReport({
      totalComplaints: 0,
      statusBreakdown: {},
      resolvedComplaints: 0,
      unresolvedComplaints: 0,
      resolvedPercentage: 0,
      unresolvedPercentage: 0,
      departmentMetrics: {},
    })

    expect(result.valid).toBe(true)
  })

  it('rejects an invalid report input', () => {
    const result = validateMunicipalPerformanceReport(null)

    expect(result.valid).toBe(false)
    expect(result.findings[0].code).toBe('INVALID_REPORT')
  })

  it('returns structured findings', () => {
    const result = validateMunicipalPerformanceReport({
      ...validReport,
      totalComplaints: 90,
    })

    expect(result).toHaveProperty('valid')
    expect(result).toHaveProperty('findings')
    expect(result).toHaveProperty('errorCount')
    expect(result).toHaveProperty('warningCount')
  })

  it('does not mutate the original report', () => {
    const report = structuredClone(validReport)
    validateMunicipalPerformanceReport(report)

    expect(report).toEqual(validReport)
  })
})
