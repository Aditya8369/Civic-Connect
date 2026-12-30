let sampleSequence = 0

export const DEFAULT_WATER_QUALITY_LIMITS = {
  ph: { min: 6.5, max: 8.5 },
  turbidity: { max: 5 },
  tds: { max: 500 },
}

export function generateSampleReference(date = new Date()) {
  sampleSequence += 1
  const day = date.toISOString().slice(0, 10).replace(/-/g, '')
  return `WQ-${day}-${String(sampleSequence).padStart(4, '0')}`
}

export function evaluateWaterQuality(
  readings,
  limits = DEFAULT_WATER_QUALITY_LIMITS
) {
  if (!readings || typeof readings !== 'object') {
    return { valid: false, status: 'invalid', warnings: [] }
  }

  const warnings = []

  for (const [metric, value] of Object.entries(readings)) {
    const threshold = limits[metric]

    if (!threshold) continue

    if (typeof value !== 'number' || !Number.isFinite(value)) {
      warnings.push(`${metric} has an invalid reading.`)
      continue
    }

    if (
      (threshold.min !== undefined && value < threshold.min) ||
      (threshold.max !== undefined && value > threshold.max)
    ) {
      warnings.push(`${metric} reading is outside the configured limits.`)
    }
  }

  return {
    valid: true,
    status: warnings.length ? 'warning' : 'acceptable',
    warnings,
  }
}
