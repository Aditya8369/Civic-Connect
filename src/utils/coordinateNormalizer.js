const DEFAULT_PRECISION = 6
const MAX_PRECISION = 10

function failure(code, message) {
  return {
    valid: false,
    latitude: null,
    longitude: null,
    error: { code, message },
  }
}

function extractCoordinates(input) {
  if (Array.isArray(input) && input.length === 2) {
    return { latitude: input[0], longitude: input[1] }
  }

  if (typeof input === 'string') {
    const parts = input.split(',').map((part) => part.trim())
    if (parts.length !== 2) return null
    return { latitude: parts[0], longitude: parts[1] }
  }

  if (input && typeof input === 'object') {
    return {
      latitude: input.latitude ?? input.lat,
      longitude: input.longitude ?? input.lng ?? input.lon,
    }
  }

  return null
}

export function normalizeCoordinates(input, precision = DEFAULT_PRECISION) {
  if (!Number.isInteger(precision) || precision < 0 || precision > MAX_PRECISION) {
    return failure('INVALID_PRECISION', 'Precision must be an integer between 0 and 10.')
  }

  const coordinates = extractCoordinates(input)

  if (!coordinates || coordinates.latitude == null || coordinates.longitude == null) {
    return failure('MISSING_COORDINATES', 'Both latitude and longitude are required.')
  }

  const latitude = Number(coordinates.latitude)
  const longitude = Number(coordinates.longitude)

  if (
    coordinates.latitude === '' ||
    coordinates.longitude === '' ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude)
  ) {
    return failure('INVALID_COORDINATES', 'Coordinates must be finite numeric values.')
  }

  if (latitude < -90 || latitude > 90) {
    return failure('LATITUDE_OUT_OF_RANGE', 'Latitude must be between -90 and 90.')
  }

  if (longitude < -180 || longitude > 180) {
    return failure('LONGITUDE_OUT_OF_RANGE', 'Longitude must be between -180 and 180.')
  }

  const factor = 10 ** precision
  const normalizedLatitude = Math.round(latitude * factor) / factor
  const normalizedLongitude = Math.round(longitude * factor) / factor

  return {
    valid: true,
    latitude: Object.is(normalizedLatitude, -0) ? 0 : normalizedLatitude,
    longitude: Object.is(normalizedLongitude, -0) ? 0 : normalizedLongitude,
    error: null,
  }
}
