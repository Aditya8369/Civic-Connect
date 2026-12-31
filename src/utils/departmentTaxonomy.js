/**
 * Single canonical municipal department taxonomy and alias normalizer.
 * Unifies conflicting department strings previously defined across wardRouting,
 * workOrderClustering, dashboardStats, and imageTriage.
 */

export const CANONICAL_DEPARTMENTS = Object.freeze([
  'Roads',
  'Sanitation',
  'Water',
  'Electricity',
  'Public Safety',
  'Parks & Gardens',
  'Town Planning',
  'General Municipal Operations',
])

export const DEPARTMENT_ALIASES = Object.freeze({
  // Roads
  roads: 'Roads',
  'roads & infrastructure': 'Roads',
  'public works department': 'Roads',
  'potholes & roads': 'Roads',
  'potholes & road damage': 'Roads',

  // Sanitation
  sanitation: 'Sanitation',
  'sanitation & waste management': 'Sanitation',
  'waste management & sanitation': 'Sanitation',
  'public health & sanitation': 'Sanitation',
  garbage: 'Sanitation',
  'garbage & sanitation': 'Sanitation',

  // Water
  water: 'Water',
  'water supply': 'Water',
  'water supply & drainage': 'Water',
  'water works & sewerage board': 'Water',
  'water leakage': 'Water',
  drainage: 'Water',

  // Electricity
  electricity: 'Electricity',
  'street lighting': 'Electricity',
  'street lighting & electrical': 'Electricity',
  'electrical & power infrastructure': 'Electricity',
  'streetlight issues': 'Electricity',

  // Public Safety & Enforcement
  'public safety': 'Public Safety',
  'municipal enforcement': 'Public Safety',
  'traffic & mobility': 'Public Safety',
  'traffic issues': 'Public Safety',
  'noise pollution': 'Public Safety',

  // Parks
  'parks & gardens': 'Parks & Gardens',
  'horticulture & city greening': 'Parks & Gardens',

  // Planning / Enforcement
  'town planning': 'Town Planning',
  'urban planning & building': 'Town Planning',
  'enforcement & town planning': 'Town Planning',
  'illegal construction': 'Town Planning',
  encroachment: 'Town Planning',

  // Fallback
  'general municipal operations': 'General Municipal Operations',
  'central municipal administration': 'General Municipal Operations',
  other: 'General Municipal Operations',
})

export const CANONICAL_CATEGORY_TO_DEPARTMENT = Object.freeze({
  Roads: 'Roads',
  'Potholes & Roads': 'Roads',
  'Potholes & Road Damage': 'Roads',
  Sanitation: 'Sanitation',
  Garbage: 'Sanitation',
  'Garbage & Sanitation': 'Sanitation',
  Health: 'Sanitation',
  'Water Supply': 'Water',
  'Water Leakage': 'Water',
  Drainage: 'Water',
  Electricity: 'Electricity',
  'Street Lighting': 'Electricity',
  'Streetlight Issues': 'Electricity',
  'Traffic Issues': 'Public Safety',
  'Noise Pollution': 'Public Safety',
  'Parks & Gardens': 'Parks & Gardens',
  Encroachment: 'Town Planning',
  'Illegal Construction': 'Town Planning',
  Other: 'General Municipal Operations',
})

/**
 * Returns the canonical department name for any legacy alias or raw string.
 */
export function normalizeDepartmentName(rawDepartment) {
  if (!rawDepartment || typeof rawDepartment !== 'string') {
    return 'General Municipal Operations'
  }
  const trimmed = rawDepartment.trim()
  if (!trimmed) return 'General Municipal Operations'
  return DEPARTMENT_ALIASES[trimmed.toLowerCase()] || trimmed
}

/**
 * Resolves the canonical municipal department for a given complaint category.
 */
export function resolveDepartmentForCategory(category) {
  if (!category || typeof category !== 'string') {
    return 'General Municipal Operations'
  }
  const trimmed = category.trim()
  return (
    CANONICAL_CATEGORY_TO_DEPARTMENT[trimmed] ||
    DEPARTMENT_ALIASES[trimmed.toLowerCase()] ||
    'General Municipal Operations'
  )
}

/**
 * Returns all known historical aliases that map to a canonical department,
 * useful for alias-aware Firestore `in` queries.
 */
export function getDepartmentAliases(canonicalDepartment) {
  const canonical = normalizeDepartmentName(canonicalDepartment)
  const matches = new Set([canonical])
  for (const [alias, target] of Object.entries(DEPARTMENT_ALIASES)) {
    if (target === canonical) {
      matches.add(alias)
    }
  }
  return [...matches]
}

/**
 * Normalizes a department identifier into a consistent lowercase slug.
 */
export function normalizeDepartmentId(rawId) {
  if (typeof rawId !== 'string') return ''
  return rawId
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
}

/**
 * Normalizes a municipal department record while preserving legacy fields.
 */
export function normalizeDepartmentRecord(record) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    return record
  }

  const rawId = record.departmentId ?? record.id
  const rawName = record.departmentName ?? record.name

  return {
    ...record,
    departmentId: normalizeDepartmentId(rawId),
    departmentName:
      typeof rawName === 'string' && rawName.trim()
        ? normalizeDepartmentName(rawName)
        : '',
    ...(typeof record.email === 'string'
      ? { email: record.email.trim().toLowerCase() }
      : {}),
    ...(typeof record.contactEmail === 'string'
      ? { contactEmail: record.contactEmail.trim().toLowerCase() }
      : {}),
    ...(typeof record.phone === 'string'
      ? { phone: record.phone.trim() }
      : {}),
    ...(typeof record.contactPhone === 'string'
      ? { contactPhone: record.contactPhone.trim() }
      : {}),
  }
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const PHONE_PATTERN = /^\+?[0-9\s().-]{7,20}$/

/**
 * Returns structured validation errors for a department record.
 */
export function validateDepartmentRecord(record) {
  const errors = []

  const addError = (field, code, message) => {
    errors.push({ field, code, message })
  }

  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    return [{
      field: 'record',
      code: 'INVALID_RECORD',
      message: 'Department record must be an object.',
    }]
  }

  const id = record.departmentId ?? record.id
  const name = record.departmentName ?? record.name

  if (typeof id !== 'string' || !normalizeDepartmentId(id)) {
    addError('departmentId', 'REQUIRED_ID', 'A valid department identifier is required.')
  }

  if (typeof name !== 'string' || !name.trim()) {
    addError('departmentName', 'REQUIRED_NAME', 'A department name is required.')
  }

  for (const field of ['email', 'contactEmail']) {
    const value = record[field]
    if (value !== undefined && value !== null && value !== '') {
      if (typeof value !== 'string' || !EMAIL_PATTERN.test(value.trim())) {
        addError(field, 'INVALID_EMAIL', 'A valid email address is required.')
      }
    }
  }

  for (const field of ['phone', 'contactPhone']) {
    const value = record[field]
    if (value !== undefined && value !== null && value !== '') {
      if (typeof value !== 'string' || !PHONE_PATTERN.test(value.trim())) {
        addError(field, 'INVALID_PHONE', 'A valid phone number is required.')
      }
    }
  }

  if (
    record.officeHours !== undefined &&
    record.officeHours !== null &&
    typeof record.officeHours !== 'string' &&
    (typeof record.officeHours !== 'object' || Array.isArray(record.officeHours))
  ) {
    addError(
      'officeHours',
      'INVALID_OFFICE_HOURS',
      'Office hours must be a string or an object.'
    )
  }

  if (
    record.officeHours &&
    typeof record.officeHours === 'object' &&
    !Array.isArray(record.officeHours)
  ) {
    for (const [field, value] of Object.entries(record.officeHours)) {
      if (value !== undefined && value !== null && typeof value !== 'string') {
        addError(
          `officeHours.${field}`,
          'INVALID_OFFICE_HOURS_FIELD',
          'Office hours values must be strings.'
        )
      }
    }
  }

  return errors
}

/**
 * Validates and normalizes a complete department directory.
 * Duplicate identifiers are detected after normalization.
 */
export function validateDepartmentDirectory(records) {
  if (!Array.isArray(records)) {
    return {
      records: [],
      errors: [{
        index: -1,
        field: 'records',
        code: 'INVALID_DIRECTORY',
        message: 'Department directory must be an array.',
      }],
      isValid: false,
    }
  }

  const normalizedRecords = records.map(normalizeDepartmentRecord)
  const errors = []
  const seenIds = new Set()

  normalizedRecords.forEach((record, index) => {
    const recordErrors = validateDepartmentRecord(record)

    recordErrors.forEach(error => {
      errors.push({ index, ...error })
    })

    if (!record || typeof record !== 'object' || Array.isArray(record)) {
      return
    }

    const id = normalizeDepartmentId(record.departmentId ?? record.id)

    if (id && seenIds.has(id)) {
      errors.push({
        index,
        field: 'departmentId',
        code: 'DUPLICATE_DEPARTMENT_ID',
        message: `Duplicate department identifier: ${id}.`,
      })
    } else if (id) {
      seenIds.add(id)
    }
  })

  return {
    records: normalizedRecords,
    errors,
    isValid: errors.length === 0,
  }
}
