import { toCsv, escapeCsvCell, downloadCsv, formatDateStamp } from './csv'
import { parseTimestamp } from './sla'
import { getDisplayId } from '@/firebase/complaintId'

export const DEFAULT_CSV_CHUNK_SIZE = 500

export const COMPLAINT_CSV_HEADERS = [
  'Tracking ID',
  'Title',
  'Category',
  'Department',
  'Status',
  'Address',
  'Created Date',
]

// Same wording the admin UI and the PDF report use for a missing department.
const NOT_ASSIGNED = 'Not assigned'

export const CSV_COLUMN_ACCESSORS = Object.freeze({
  'Tracking ID': (c) => getDisplayId(c),
  Title: (c) => c?.title || '',
  Category: (c) => c?.category || '',
  Department: (c) => c?.department || NOT_ASSIGNED,
  Status: (c) => c?.status || '',
  Priority: (c) => c?.priority || c?.severity || '',
  'Ward ID': (c) => c?.wardId || c?.ward || '',
  Address: (c) => c?.address || '',
  'Created Date': (c, language) => formatReportDate(c?.createdAt, language),
  'Resolved Date': (c, language) => formatReportDate(c?.resolvedAt, language),
})

export function formatReportDate(value, language) {
  const ms = parseTimestamp(value)
  if (!Number.isFinite(ms)) return ''

  return new Date(ms).toLocaleDateString(
    language === 'hi' ? 'hi-IN' : 'en-US',
    { month: 'short', day: 'numeric', year: 'numeric' }
  )
}

export function complaintToCsvRow(complaint, language) {
  return [
    getDisplayId(complaint),
    complaint?.title || '',
    complaint?.category || '',
    complaint?.department || NOT_ASSIGNED,
    complaint?.status || '',
    complaint?.address || '',
    formatReportDate(complaint?.createdAt, language),
  ]
}

/** Returns the full CSV text (header + one row per complaint) without downloading it. */
export function buildComplaintsCsv(complaints = [], language) {
  const list = Array.isArray(complaints) ? complaints : []
  return toCsv(COMPLAINT_CSV_HEADERS, list.map((item) => complaintToCsvRow(item, language)))
}

export function buildComplaintsCsvFilename(date = new Date()) {
  const stamp = formatDateStamp(date)
  return stamp ? `civic-reports-${stamp}.csv` : 'civic-reports.csv'
}

// Export only the rows supplied by the filtered reports query.
export function exportComplaintsToCSV(complaints = [], language) {
  if (!Array.isArray(complaints) || complaints.length === 0) return 0
  downloadCsv(buildComplaintsCsvFilename(), buildComplaintsCsv(complaints, language))
  return complaints.length
}

function yieldToEventLoop() {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

/**
 * Builds CSV output in bounded chunks so large municipal archives never block the main thread
 * or allocate one monolithic intermediate string.
 */
export async function buildComplaintsCsvChunks(
  complaints = [],
  language,
  {
    chunkSize = DEFAULT_CSV_CHUNK_SIZE,
    columns = COMPLAINT_CSV_HEADERS,
    signal = null,
    onProgress = null,
  } = {}
) {
  const list = Array.isArray(complaints) ? complaints : []
  const headers = (Array.isArray(columns) && columns.length > 0 ? columns : COMPLAINT_CSV_HEADERS).filter(
    (col) => Object.hasOwn(CSV_COLUMN_ACCESSORS, col)
  )
  const effectiveHeaders = headers.length > 0 ? headers : COMPLAINT_CSV_HEADERS
  const safeChunkSize = Math.max(1, Number(chunkSize) || DEFAULT_CSV_CHUNK_SIZE)

  if (signal?.aborted) {
    const err = new Error('CSV export cancelled.')
    err.name = 'AbortError'
    throw err
  }

  const chunks = [effectiveHeaders.map(escapeCsvCell).join(',')]
  const total = list.length

  for (let offset = 0; offset < total; offset += safeChunkSize) {
    if (signal?.aborted) {
      const err = new Error('CSV export cancelled.')
      err.name = 'AbortError'
      throw err
    }

    const slice = list.slice(offset, offset + safeChunkSize)
    const lines = slice.map((item) =>
      effectiveHeaders.map((header) => escapeCsvCell(CSV_COLUMN_ACCESSORS[header](item, language))).join(',')
    )
    chunks.push(`\r\n${lines.join('\r\n')}`)

    const processed = Math.min(total, offset + slice.length)
    onProgress?.({ processed, total })

    if (processed < total) {
      await yieldToEventLoop()
    }
  }

  return chunks
}

/**
 * Streams chunked CSV output into a UTF-8 BOM Blob download without blocking the UI thread.
 */
export async function exportComplaintsToCSVChunked(complaints = [], language, options = {}) {
  const list = Array.isArray(complaints) ? complaints : []
  if (list.length === 0) return { exportedCount: 0, aborted: false }

  try {
    const chunks = await buildComplaintsCsvChunks(list, language, options)
    const blob = new Blob(['\uFEFF', ...chunks], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = buildComplaintsCsvFilename()
    link.style.display = 'none'
    document.body.appendChild(link)
    try {
      link.click()
    } finally {
      link.remove()
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
    }
    return { exportedCount: list.length, aborted: false }
  } catch (err) {
    if (err?.name === 'AbortError') {
      return { exportedCount: 0, aborted: true }
    }
    throw err
  }
}
