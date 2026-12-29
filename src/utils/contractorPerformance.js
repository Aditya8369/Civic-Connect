const toMillis = (value) => {
  if (value == null) return null
  if (typeof value.toMillis === 'function') return value.toMillis()
  if (value instanceof Date) return value.getTime()
  if (typeof value === 'number') return value
  const parsed = new Date(value).getTime()
  return Number.isFinite(parsed) ? parsed : null
}

const isCompleted = (status) =>
  ['resolved', 'closed', 'completed'].includes(
    String(status || '').toLowerCase()
  )

export function getContractorPerformance(
  complaints = [],
  contractors = [],
  { nowMs = Date.now(), delayedThreshold = 2 } = {}
) {
  const records = new Map()

  for (const contractor of contractors) {
    if (!contractor?.id) continue
    records.set(String(contractor.id), {
      contractorId: String(contractor.id),
      contractorName: contractor.name || contractor.companyName || 'Unnamed contractor',
      assignedCount: 0,
      completedCount: 0,
      overdueCount: 0,
      qualityPassedCount: 0,
      qualityFailedCount: 0,
    })
  }

  for (const complaint of complaints) {
    const contractorId = complaint?.contractorId
    if (!contractorId) continue

    const key = String(contractorId)
    if (!records.has(key)) {
      records.set(key, {
        contractorId: key,
        contractorName: complaint.contractorName || 'Unknown contractor',
        assignedCount: 0,
        completedCount: 0,
        overdueCount: 0,
        qualityPassedCount: 0,
        qualityFailedCount: 0,
      })
    }

    const record = records.get(key)
    record.assignedCount += 1

    const completed = isCompleted(complaint.status)
    if (completed) record.completedCount += 1

    const deadline = toMillis(complaint.deadlineAt ?? complaint.dueDate)
    const completion = toMillis(complaint.resolvedAt ?? complaint.completedAt)

    if (deadline != null && (completed
      ? completion == null || completion > deadline
      : nowMs > deadline)) {
      record.overdueCount += 1
    }

    const quality = String(
      complaint.qualityInspectionStatus || ''
    ).toLowerCase()

    if (['passed', 'approved', 'pass'].includes(quality)) {
      record.qualityPassedCount += 1
    } else if (['failed', 'rejected', 'fail'].includes(quality)) {
      record.qualityFailedCount += 1
    }
  }

  return [...records.values()].map((record) => ({
    ...record,
    completionRate: record.assignedCount
      ? Number((record.completedCount / record.assignedCount * 100).toFixed(1))
      : 0,
    deadlineComplianceRate: record.assignedCount
      ? Number(((record.assignedCount - record.overdueCount) / record.assignedCount * 100).toFixed(1))
      : 0,
    isConsistentlyDelayed: record.overdueCount >= delayedThreshold,
  })).sort((a, b) =>
    b.overdueCount - a.overdueCount ||
    a.contractorName.localeCompare(b.contractorName)
  )
}
