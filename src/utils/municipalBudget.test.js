import { describe, expect, it } from 'vitest'
import {
  calculateBudgetSummary,
  validateBudgetExpenditure,
} from './municipalBudget'

describe('Municipal budget management', () => {
  it('calculates utilization and remaining balance', () => {
    const result = calculateBudgetSummary([
      {
        department: 'Roads',
        ward: 'Ward 1',
        allocatedBudget: 100000,
        actualExpenditure: 65000,
      },
    ])

    expect(result[0]).toMatchObject({
      department: 'Roads',
      allocatedBudget: 100000,
      actualExpenditure: 65000,
      remainingBalance: 35000,
      utilizationPercentage: 65,
      isOverBudget: false,
    })
  })

  it('identifies budget overruns', () => {
    const result = calculateBudgetSummary([
      {
        department: 'Water',
        ward: 'Ward 2',
        allocatedBudget: 50000,
        actualExpenditure: 60000,
      },
    ])

    expect(result[0].isOverBudget).toBe(true)
    expect(result[0].remainingBalance).toBe(-10000)
  })

  it('rejects expenditure beyond budget without override', () => {
    expect(validateBudgetExpenditure(10000, 8000, 3000).valid).toBe(false)
  })

  it('allows explicit budget override', () => {
    expect(
      validateBudgetExpenditure(10000, 8000, 3000, {
        allowOverride: true,
      })
    ).toMatchObject({
      valid: true,
      overridden: true,
      remainingBalance: -1000,
    })
  })

  it('handles empty and invalid budget entries', () => {
    expect(calculateBudgetSummary([])).toEqual([])
    expect(calculateBudgetSummary([
      { department: '', allocatedBudget: 100, actualExpenditure: 20 },
      { department: 'Roads', allocatedBudget: -10, actualExpenditure: 5 },
    ])).toEqual([])
  })
})
