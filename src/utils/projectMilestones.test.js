import { describe, expect, it } from 'vitest'
import { calculateProjectProgress } from './projectMilestones'

describe('calculateProjectProgress', () => {
  const now = new Date('2026-12-29T12:00:00Z').getTime()

  it('calculates milestone completion percentage', () => {
    const result = calculateProjectProgress([
      { id: '1', status: 'Completed' },
      { id: '2', status: 'Completed' },
      { id: '3', status: 'In Progress' },
      { id: '4', status: 'Pending' },
    ], { nowMs: now })

    expect(result.progressPercentage).toBe(50)
    expect(result.completedMilestones).toBe(2)
    expect(result.status).toBe('In Progress')
  })

  it('identifies delayed milestones', () => {
    const result = calculateProjectProgress([
      {
        id: '1',
        title: 'Road construction',
        status: 'In Progress',
        deadline: '2026-12-20',
      },
    ], { nowMs: now })

    expect(result.status).toBe('Delayed')
    expect(result.delayedMilestones).toHaveLength(1)
  })

  it('does not flag completed overdue milestones', () => {
    const result = calculateProjectProgress([
      { id: '1', status: 'Completed', deadline: '2026-12-01' },
    ], { nowMs: now })

    expect(result.delayedMilestones).toEqual([])
    expect(result.status).toBe('Completed')
  })

  it('handles empty milestone lists', () => {
    expect(calculateProjectProgress()).toMatchObject({
      totalMilestones: 0,
      progressPercentage: 0,
      status: 'Not Started',
    })
  })
})
