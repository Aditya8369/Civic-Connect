export function calculateBudgetSummary(entries = []) {
  const departments = new Map()

  for (const entry of entries) {
    const department = String(entry?.department || '').trim()
    const ward = String(entry?.ward || entry?.wardId || 'Unassigned').trim()
    const budget = Number(entry?.allocatedBudget)
    const expenditure = Number(entry?.actualExpenditure ?? 0)

    if (
      !department ||
      !Number.isFinite(budget) ||
      !Number.isFinite(expenditure) ||
      budget < 0 ||
      expenditure < 0
    ) continue

    const key = `${department.toLowerCase()}::${ward.toLowerCase()}`
    const current = departments.get(key) || {
      department,
      ward,
      allocatedBudget: 0,
      actualExpenditure: 0,
    }

    current.allocatedBudget += budget
    current.actualExpenditure += expenditure
    departments.set(key, current)
  }

  return [...departments.values()].map((item) => {
    const remainingBalance = item.allocatedBudget - item.actualExpenditure

    return {
      ...item,
      remainingBalance,
      utilizationPercentage: item.allocatedBudget > 0
        ? Number((item.actualExpenditure / item.allocatedBudget * 100).toFixed(2))
        : 0,
      isOverBudget: remainingBalance < 0,
    }
  }).sort((a, b) => b.utilizationPercentage - a.utilizationPercentage)
}

export function validateBudgetExpenditure(
  allocatedBudget,
  currentExpenditure,
  proposedExpenditure,
  { allowOverride = false } = {}
) {
  const values = [allocatedBudget, currentExpenditure, proposedExpenditure]

  if (values.some((value) =>
    !Number.isFinite(Number(value)) || Number(value) < 0
  )) {
    return { valid: false, reason: 'Budget values must be non-negative numbers.' }
  }

  const total = Number(currentExpenditure) + Number(proposedExpenditure)

  if (total > Number(allocatedBudget) && !allowOverride) {
    return {
      valid: false,
      reason: 'Expenditure exceeds the allocated budget.',
      remainingBalance: Number(allocatedBudget) - Number(currentExpenditure),
    }
  }

  return {
    valid: true,
    overridden: total > Number(allocatedBudget),
    remainingBalance: Number(allocatedBudget) - total,
  }
}
