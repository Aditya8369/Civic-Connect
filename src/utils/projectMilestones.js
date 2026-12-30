const toMillis = (value) => {
  if (value == null) return null
  if (typeof value.toMillis === 'function') return value.toMillis()
  if (value instanceof Date) return value.getTime()
  if (typeof value === 'number') return value

  const parsed = new Date(value).getTime()
  return Number.isFinite(parsed) ? parsed : null
}

export function calculateProjectProgress(
  milestones = [],
  { nowMs = Date.now() } = {}
) {
  if (!Array.isArray(milestones) || milestones.length === 0) {
    return {
      totalMilestones: 0,
      completedMilestones: 0,
      progressPercentage: 0,
      delayedMilestones: [],
      status: 'Not Started',
    }
  }

  const completed = (milestone) =>
    ['completed', 'done'].includes(
      String(milestone?.status || '').toLowerCase()
    )

  const completedMilestones = milestones.filter(completed).length

  const delayedMilestones = milestones
    .filter((milestone) => {
      const deadline = toMillis(milestone?.deadline)
      return !completed(milestone) && deadline != null && deadline < nowMs
    })
    .map((milestone) => ({
      id: milestone.id,
      title: milestone.title || 'Untitled milestone',
      deadline: milestone.deadline,
    }))

  return {
    totalMilestones: milestones.length,
    completedMilestones,
    progressPercentage: Math.round(
      completedMilestones / milestones.length * 100
    ),
    delayedMilestones,
    status: completedMilestones === milestones.length
      ? 'Completed'
      : delayedMilestones.length > 0
        ? 'Delayed'
        : completedMilestones > 0
          ? 'In Progress'
          : 'Not Started',
  }
}
