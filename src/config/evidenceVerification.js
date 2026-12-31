export const VERIFICATION_STATUSES = [
  { id: 'PENDING', label: 'Pending Review', badgeClass: 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-200' },
  { id: 'VERIFIED', label: 'Verified', badgeClass: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300' },
  { id: 'REQUIRES_REVIEW', label: 'Requires Review', badgeClass: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300' },
  { id: 'INSUFFICIENT_EVIDENCE', label: 'Insufficient Evidence', badgeClass: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300' },
]

export const VERIFICATION_STATUS_MAP = Object.fromEntries(
  VERIFICATION_STATUSES.map((s) => [s.id, s])
)

export const ADMIN_DECISIONS = [
  { id: 'approve', label: 'Approve Resolution', targetStatus: 'VERIFIED' },
  { id: 'request_evidence', label: 'Request Additional Evidence', targetStatus: 'INSUFFICIENT_EVIDENCE' },
  { id: 'reject', label: 'Reject Resolution', targetStatus: 'REQUIRES_REVIEW' },
]

export const EVIDENCE_DISTANCE_WARNING_METERS = 250

export const EVIDENCE_ANALYSIS_API_URL =
  import.meta.env?.VITE_EVIDENCE_ANALYSIS_API_URL || ''

export const VERIFICATION_DISCLAIMER =
  'Automated checks verify evidence completeness, duplication, and metadata consistency. Missing metadata does not prove fraud, and automated findings never automatically reject a resolution.'
