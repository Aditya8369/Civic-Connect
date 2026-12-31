import { useState, useEffect, useMemo } from 'react'
import { toast } from 'react-hot-toast'
import {
  AlertTriangle,
  CheckCircle2,
  FileWarning,
  ShieldCheck,
  XCircle,
} from 'lucide-react'
import { useAuth } from '@/hooks/useAuth'
import {
  VERIFICATION_DISCLAIMER,
  VERIFICATION_STATUS_MAP,
} from '@/config/evidenceVerification'
import {
  checkEvidenceIntegrity,
  evaluateResolutionEvidence,
} from '@/utils/evidenceIntegrity'
import {
  fetchComplaintsForVerification,
  fetchVerificationHistory,
  recordVerificationDecision,
} from '@/firebase/evidenceVerification'

export function AdminEvidenceVerificationPage() {
  const { user } = useAuth()
  const [complaints, setComplaints] = useState([])
  const [loading, setLoading] = useState(true)
  const [selected, setSelected] = useState(null)
  const [evaluation, setEvaluation] = useState(null)
  const [evaluating, setEvaluating] = useState(false)
  const [history, setHistory] = useState([])
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let active = true
    fetchComplaintsForVerification()
      .then((data) => {
        if (active) setComplaints(data)
      })
      .catch((err) => {
        console.error('Failed to load complaints:', err)
        toast.error('Failed to load resolution verification cases.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  const cases = useMemo(() => {
    return complaints.map((c) => ({
      complaint: c,
      integrity: checkEvidenceIntegrity(c),
    }))
  }, [complaints])

  const handleSelectCase = async (complaint) => {
    setSelected(complaint)
    setReason('')
    setEvaluating(true)
    try {
      const [ev, hist] = await Promise.all([
        evaluateResolutionEvidence(complaint),
        fetchVerificationHistory(complaint.id),
      ])
      setEvaluation(ev)
      setHistory(hist)
    } finally {
      setEvaluating(false)
    }
  }

  const handleDecision = async (decision, targetStatus) => {
    if (!selected) return
    if (decision === 'reject' && !reason.trim()) {
      toast.error('Please provide a written explanation before rejecting a resolution.')
      return
    }
    try {
      setSaving(true)
      await recordVerificationDecision(
        selected.id,
        {
          decision,
          status: targetStatus,
          reason,
          findings: evaluation?.findings || [],
          warnings: evaluation?.warnings || [],
          confidenceScore: evaluation?.confidenceScore ?? null,
        },
        user
      )
      toast.success(`Verification decision saved (${targetStatus}).`)
      setReason('')
      const hist = await fetchVerificationHistory(selected.id)
      setHistory(hist)
    } catch (err) {
      toast.error(err.message || 'Failed to save verification decision.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-gray-900 dark:text-white">
          <ShieldCheck className="h-6 w-6 text-primary-600" />
          Resolution Evidence Verification
        </h1>
        <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
          Compare original complaint photographs against resolution evidence and record auditable administrator decisions.
        </p>
      </div>

      <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
        <p>{VERIFICATION_DISCLAIMER}</p>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* Case List */}
        <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900">
          <div className="border-b border-gray-100 px-4 py-3 text-xs font-semibold text-gray-700 dark:border-gray-800 dark:text-gray-200">
            Complaints ({loading ? '…' : cases.length})
          </div>
          <div className="max-h-[540px] divide-y divide-gray-100 overflow-y-auto dark:divide-gray-800">
            {cases.length === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-gray-500">
                {loading ? 'Loading cases...' : 'No complaint records available.'}
              </p>
            ) : (
              cases.map(({ complaint, integrity }) => {
                const st = VERIFICATION_STATUS_MAP[integrity.status] || VERIFICATION_STATUS_MAP.PENDING
                return (
                  <button
                    key={complaint.id}
                    type="button"
                    onClick={() => handleSelectCase(complaint)}
                    className={`w-full px-4 py-3 text-left hover:bg-gray-50 dark:hover:bg-gray-800/40 ${
                      selected?.id === complaint.id ? 'bg-primary-50/60 dark:bg-primary-950/30' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-medium text-gray-900 dark:text-white">
                        {complaint.ticketId || complaint.id}
                      </span>
                      <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${st.badgeClass}`}>
                        {st.label}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-xs text-gray-500">
                      {complaint.title || complaint.category || 'Civic Complaint'}
                    </p>
                    {integrity.warnings.length > 0 && (
                      <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">
                        {integrity.warnings.length} integrity warning(s)
                      </p>
                    )}
                  </button>
                )
              })
            )}
          </div>
        </div>

        {/* Comparison & Review Panel */}
        <div className="space-y-4 lg:col-span-2">
          {!selected ? (
            <div className="rounded-xl border border-gray-200 bg-white p-12 text-center text-sm text-gray-500 dark:border-gray-800 dark:bg-gray-900">
              Select a complaint on the left to inspect before-and-after evidence and integrity checks.
            </div>
          ) : (
            <div className="space-y-4 rounded-xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-lg font-semibold text-gray-900 dark:text-white">
                    {selected.title || selected.category || selected.id}
                  </h2>
                  <p className="text-xs text-gray-500">
                    Ticket: {selected.ticketId || selected.id} &bull; Status: {selected.status || 'pending'}
                  </p>
                </div>
                {evaluation && (
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                      (VERIFICATION_STATUS_MAP[evaluation.status] || VERIFICATION_STATUS_MAP.PENDING).badgeClass
                    }`}
                  >
                    {(VERIFICATION_STATUS_MAP[evaluation.status] || VERIFICATION_STATUS_MAP.PENDING).label}
                  </span>
                )}
              </div>

              {/* Before / After Side-by-Side */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="rounded-lg border border-gray-200 p-3 dark:border-gray-800">
                  <p className="mb-2 text-xs font-semibold text-gray-700 dark:text-gray-300">
                    Original Complaint Evidence
                  </p>
                  {evaluation?.originalEvidence?.length > 0 ? (
                    <img
                      src={evaluation.originalEvidence[0].url}
                      alt="Original complaint evidence"
                      className="h-48 w-full rounded object-cover"
                    />
                  ) : (
                    <div className="flex h-48 items-center justify-center rounded bg-gray-100 text-xs text-gray-500 dark:bg-gray-800">
                      No original photo uploaded
                    </div>
                  )}
                </div>
                <div className="rounded-lg border border-gray-200 p-3 dark:border-gray-800">
                  <p className="mb-2 text-xs font-semibold text-gray-700 dark:text-gray-300">
                    Resolution Evidence
                  </p>
                  {evaluation?.resolutionEvidence?.length > 0 ? (
                    <img
                      src={evaluation.resolutionEvidence[0].url}
                      alt="Resolution evidence"
                      className="h-48 w-full rounded object-cover"
                    />
                  ) : (
                    <div className="flex h-48 items-center justify-center rounded bg-gray-100 text-xs text-gray-500 dark:bg-gray-800">
                      No resolution photo uploaded
                    </div>
                  )}
                </div>
              </div>

              {/* Warnings & Findings */}
              {evaluating ? (
                <p className="text-xs text-gray-500">Running evidence integrity checks...</p>
              ) : (
                evaluation && (
                  <div className="space-y-3 text-xs">
                    {evaluation.warnings.length > 0 && (
                      <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                        <p className="mb-1 font-semibold">Integrity Warnings:</p>
                        <ul className="list-disc space-y-0.5 pl-4">
                          {evaluation.warnings.map((w, i) => (
                            <li key={i}>{w.message}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    <div className="rounded-lg bg-gray-50 p-3 text-gray-700 dark:bg-gray-800 dark:text-gray-300">
                      <p className="mb-1 font-semibold">Verification Findings:</p>
                      <ul className="list-disc space-y-0.5 pl-4">
                        {evaluation.findings.map((f, i) => (
                          <li key={i}>{f}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                )
              )}

              {/* Admin Decision Controls */}
              <div className="space-y-3 border-t border-gray-200 pt-4 dark:border-gray-800">
                <textarea
                  rows={2}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Review notes or explanation (required when rejecting resolution)..."
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleDecision('approve', 'VERIFIED')}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    Approve Resolution
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleDecision('request_evidence', 'INSUFFICIENT_EVIDENCE')}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-2 text-xs font-medium text-white hover:bg-amber-700 disabled:opacity-50"
                  >
                    <FileWarning className="h-4 w-4" />
                    Request More Evidence
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleDecision('reject', 'REQUIRES_REVIEW')}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-2 text-xs font-medium text-white hover:bg-red-700 disabled:opacity-50"
                  >
                    <XCircle className="h-4 w-4" />
                    Reject Resolution
                  </button>
                </div>
              </div>

              {/* Decision History */}
              {history.length > 0 && (
                <div className="border-t border-gray-200 pt-3 dark:border-gray-800">
                  <p className="mb-2 text-xs font-semibold text-gray-700 dark:text-gray-200">
                    Verification History ({history.length})
                  </p>
                  <div className="space-y-1.5 text-xs">
                    {history.map((h) => (
                      <div key={h.id} className="rounded border border-gray-100 p-2 dark:border-gray-800">
                        <span className="font-medium">{h.reviewerName}</span> &bull; {h.status} — {h.reason}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
