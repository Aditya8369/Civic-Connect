const FIELD_LIMITS = {
  title: { min: 3, max: 200 },
  description: { min: 10, max: 2000 },
  address: { min: 5, max: 300 },
}

export function getComplaintEditError(input = {}) {
  if (!input || typeof input !== 'object') {
    return 'Please enter a complaint title'
  }
  const { title, description, address } = input
  for (const [field, value] of Object.entries({ title, description, address })) {
    if (typeof value !== 'string' || !value.trim()) {
      return `Please enter a complaint ${field}`
    }
    const trimmed = value.trim()
    const { min, max } = FIELD_LIMITS[field]
    if (trimmed.length < min) {
      return `Complaint ${field} must be at least ${min} characters`
    }
    if (trimmed.length > max) {
      return `Complaint ${field} must not exceed ${max} characters`
    }
  }
  return null
}
