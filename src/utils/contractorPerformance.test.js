import { describe, expect, it } from 'vitest'
import { getContractorPerformance } from './contractorPerformance'

describe('getContractorPerformance', () => {
  const now = new Date('2026-12-29T12:00:00Z').getTime()

  it('calculates completion and deadline compliance metrics', () => {
    const result = getContractorPerformance([
      {
        contractorId: 'c1',
        status: 'Resolved',
        deadlineAt: '2026-12-20',
        resolvedAt: '2026-12-19',
        qualityInspectionStatus: 'Passed',
      },
      {
        contractorId: 'c1',
        status: 'In Progress',
        deadlineAt: '2026-12-25',
      },
      {
        contractorId: 'c1',
        status: 'Pending',
        deadlineAt: '2027-01-10',
      },
    ], [
      { id: 'c1', name: 'ABC Services' },
    ], { nowMs: now })

    expect(result[0]).toMatchObject({
      contractorId: 'c1',
      contractorName: 'ABC Services',
      assignedCount: 3,
      completedCount: 1,
      overdueCount: 1,
      qualityPassedCount: 1,
      completionRate: 33.3,
      deadlineComplianceRate: 66.7,
      isConsistentlyDelayed: false,
    })
  })

  it('flags contractors with repeated overdue assignments', () => {
    const result = getContractorPerformance([
      { contractorId: 'c2', status: 'Pending', deadlineAt: '2026-12-01' },
      { contractorId: 'c2', status: 'Pending', deadlineAt: '2026-12-02' },
    ], [], { nowMs: now })

    expect(result[0].isConsistentlyDelayed).toBe(true)
    expect(result[0].overdueCount).toBe(2)
  })

  it('includes contractors with no assigned complaints', () => {
    const result = getContractorPerformance([], [
      { id: 'c3', name: 'New Contractor' },
    ])

    expect(result[0].assignedCount).toBe(0)
    expect(result[0].completionRate).toBe(0)
  })

  it('returns an empty array when no contractors or assignments exist', () => {
    expect(getContractorPerformance()).toEqual([])
  })
})
