const DEFAULT_TOLERANCE = 0.01

function addFinding(findings, code, message, severity = 'error') {
  findings.push({ code, message, severity })
}

function isCount(value) {
  return Number.isInteger(value) && value >= 0
}

/**
 * Expected report structure:
 * {
 *   totalComplaints: 100,
 *   statusBreakdown: { Pending: 20, Resolved: 60, Rejected: 20 },
 *   resolvedComplaints: 60,
 *   unresolvedComplaints: 40,
 *   resolvedPercentage: 60,
 *   unresolvedPercentage: 40,
 *   departmentMetrics: {
 *     Roads: { total: 30 },
 *     Water: { total: 20 }
 *   },
 *   isComplete: false
 * }
 *
 * Percentage values are expressed from 0 to 100.
 * This utility only validates data; it never modifies reports.
 */
export function validateMunicipalPerformanceReport(report, options = {}) {
  const {
    requiredDepartments = [],
    percentageTolerance = DEFAULT_TOLERANCE,
  } = options

  const findings = []

  if (!report || typeof report !== 'object' || Array.isArray(report)) {
    return {
      valid: false,
      findings: [{
        code: 'INVALID_REPORT',
        message: 'A valid report object is required.',
        severity: 'error',
      }],
      errorCount: 1,
      warningCount: 0,
    }
  }

  if (
    !Number.isFinite(percentageTolerance) ||
    percentageTolerance < 0
  ) {
    addFinding(
      findings,
      'INVALID_TOLERANCE',
      'Percentage tolerance must be a non-negative number.'
    )
  }

  const incomplete = report.isComplete === false
  const missingSeverity = incomplete ? 'warning' : 'error'

  if (!isCount(report.totalComplaints)) {
    addFinding(
      findings,
      'INVALID_TOTAL',
      'Total complaints must be a non-negative integer.'
    )
  }

  const breakdown = report.statusBreakdown

  if (!breakdown || typeof breakdown !== 'object' || Array.isArray(breakdown)) {
    addFinding(
      findings,
      'MISSING_STATUS_BREAKDOWN',
      'Status breakdown is missing or invalid.',
      missingSeverity
    )
  } else {
    const counts = Object.values(breakdown)

    if (counts.some((count) => !isCount(count))) {
      addFinding(
        findings,
        'INVALID_STATUS_COUNT',
        'Every status count must be a non-negative integer.'
      )
    } else if (
      isCount(report.totalComplaints) &&
      counts.reduce((sum, count) => sum + count, 0) !== report.totalComplaints
    ) {
      addFinding(
        findings,
        'STATUS_TOTAL_MISMATCH',
        'Status breakdown does not equal the total complaint count.'
      )
    }
  }

  const resolved = report.resolvedComplaints
  const unresolved = report.unresolvedComplaints

  if (!isCount(resolved)) {
    addFinding(
      findings,
      'MISSING_RESOLVED_COUNT',
      'Resolved complaint count is missing or invalid.',
      missingSeverity
    )
  }

  if (!isCount(unresolved)) {
    addFinding(
      findings,
      'MISSING_UNRESOLVED_COUNT',
      'Unresolved complaint count is missing or invalid.',
      missingSeverity
    )
  }

  if (
    isCount(report.totalComplaints) &&
    isCount(resolved) &&
    isCount(unresolved) &&
    resolved + unresolved !== report.totalComplaints
  ) {
    addFinding(
      findings,
      'RESOLUTION_TOTAL_MISMATCH',
      'Resolved and unresolved counts do not equal the total complaint count.'
    )
  }

  const checkPercentage = (field, count, label) => {
    const percentage = report[field]

    if (percentage === undefined || percentage === null) {
      addFinding(
        findings,
        `MISSING_${field.toUpperCase()}`,
        `${label} percentage is missing.`,
        missingSeverity
      )
      return
    }

    if (
      !Number.isFinite(percentage) ||
      percentage < 0 ||
      percentage > 100
    ) {
      addFinding(
        findings,
        `INVALID_${field.toUpperCase()}`,
        `${label} percentage must be between 0 and 100.`
      )
      return
    }

    if (
      isCount(report.totalComplaints) &&
      isCount(count) &&
      report.totalComplaints > 0
    ) {
      const expected = (count / report.totalComplaints) * 100

      if (Math.abs(percentage - expected) > percentageTolerance) {
        addFinding(
          findings,
          `${field.toUpperCase()}_MISMATCH`,
          `${label} percentage does not match its complaint count.`
        )
      }
    } else if (report.totalComplaints === 0 && percentage !== 0) {
      addFinding(
        findings,
        `${field.toUpperCase()}_MISMATCH`,
        `${label} percentage must be zero when there are no complaints.`
      )
    }
  }

  checkPercentage('resolvedPercentage', resolved, 'Resolved')
  checkPercentage('unresolvedPercentage', unresolved, 'Unresolved')

  const departments = report.departmentMetrics

  if (
    !departments ||
    typeof departments !== 'object' ||
    Array.isArray(departments)
  ) {
    addFinding(
      findings,
      'MISSING_DEPARTMENT_METRICS',
      'Department metrics are missing or invalid.',
      missingSeverity
    )
  } else {
    for (const department of requiredDepartments) {
      const metric = departments[department]

      if (!metric || typeof metric !== 'object' || !isCount(metric.total)) {
        addFinding(
          findings,
          'MISSING_DEPARTMENT_METRIC',
          `Department "${department}" has missing or invalid total metrics.`,
          missingSeverity
        )
      }
    }

    for (const [department, metric] of Object.entries(departments)) {
      if (
        !metric ||
        typeof metric !== 'object' ||
        !isCount(metric.total)
      ) {
        addFinding(
          findings,
          'INVALID_DEPARTMENT_METRIC',
          `Department "${department}" has an invalid total metric.`
        )
      }
    }
  }

  const errorCount = findings.filter(
    (finding) => finding.severity === 'error'
  ).length

  const warningCount = findings.filter(
    (finding) => finding.severity === 'warning'
  ).length

  return {
    valid: errorCount === 0,
    findings,
    errorCount,
    warningCount,
  }
}
