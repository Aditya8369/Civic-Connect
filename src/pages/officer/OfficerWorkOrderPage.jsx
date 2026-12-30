import { useState, useEffect, useMemo, useRef } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import {
  ArrowLeft,
  Navigation,
  MapPin,
  CheckCircle2,
  Truck,
  Wrench,
  Upload,
  Loader2,
  WifiOff,
  ExternalLink,
  CheckSquare,
} from 'lucide-react'
import toast from 'react-hot-toast'
import { useAuth } from '@/hooks/useAuth'
import { uploadResolutionProof } from '@/firebase/storage'
import {
  FIELD_PROGRESS_STATES,
  subscribeWorkOrderById,
  updateWorkOrderFieldStatus,
  completeWorkOrderBatch,
} from '@/firebase/workOrders'
import {
  buildStopGeoIntentUrl,
  buildStopGoogleMapsUrl,
  buildWorkOrderNavigationUrls,
} from '@/utils/workOrderClustering'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Label } from '@/components/ui/label'

const CACHE_PREFIX = 'civic-work-order-cache-'

function readCachedWorkOrder(id) {
  try {
    const raw = localStorage.getItem(`${CACHE_PREFIX}${id}`)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

function writeCachedWorkOrder(id, data) {
  try {
    if (id && data) {
      localStorage.setItem(`${CACHE_PREFIX}${id}`, JSON.stringify(data))
    }
  } catch {
    // Ignore quota errors
  }
}

export function OfficerWorkOrderPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { user } = useAuth()

  const [workOrder, setWorkOrder] = useState(() => readCachedWorkOrder(id))
  const [isCachedData, setIsCachedData] = useState(() => Boolean(readCachedWorkOrder(id)))
  const [loading, setLoading] = useState(() => !readCachedWorkOrder(id))
  const [subscriptionError, setSubscriptionError] = useState('')
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  )
  const [selectedTicketIds, setSelectedTicketIds] = useState([])
  const [proofFile, setProofFile] = useState(null)
  // Storage refuses a second upload of the same file, so a retry reuses the first one.
  const uploadedProof = useRef(null)
  const activeIdRef = useRef(id)
  const [resolutionNotes, setResolutionNotes] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [updatingStatus, setUpdatingStatus] = useState(false)

  useEffect(() => {
    const onOnline = () => setIsOnline(true)
    const onOffline = () => setIsOnline(false)
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    return () => {
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
    }
  }, [])

  useEffect(() => {
    activeIdRef.current = id
    const cached = readCachedWorkOrder(id)
    setWorkOrder(cached)
    setIsCachedData(Boolean(cached))
    setLoading(!cached)
    setSubscriptionError('')
    uploadedProof.current = null

    if (!id) return undefined
    const unsub = subscribeWorkOrderById(
      id,
      (data) => {
        if (activeIdRef.current !== id) return
        if (data) {
          setWorkOrder(data)
          setIsCachedData(false)
          setSubscriptionError('')
          writeCachedWorkOrder(id, data)
          const openTicketIds = (data.stops || [])
            .filter((s) => s.status !== 'Pending Verification')
            .map((s) => s.issueId)
          setSelectedTicketIds((prev) => {
            const stillOpen = prev.filter((ticketId) => openTicketIds.includes(ticketId))
            return stillOpen.length > 0 ? stillOpen : openTicketIds
          })
        }
        setLoading(false)
      },
      (err) => {
        if (activeIdRef.current !== id) return
        setSubscriptionError(err?.message || 'Live updates unavailable.')
        setLoading(false)
      }
    )
    return () => unsub()
  }, [id])

  const stops = useMemo(() => {
    const list = Array.isArray(workOrder?.stops) ? workOrder.stops : []
    return [...list].sort((a, b) => (a.order || 0) - (b.order || 0))
  }, [workOrder?.stops])

  const navUrls = useMemo(() => buildWorkOrderNavigationUrls(stops), [stops])

  const handleStatusToggle = async (nextFieldState) => {
    if (!workOrder || updatingStatus) return
    const validStates = Object.values(FIELD_PROGRESS_STATES)
    if (!validStates.includes(nextFieldState)) {
      toast.error('Unsupported work order status.')
      return
    }
    if (workOrder.fieldProgressStatus === nextFieldState) {
      return
    }

    const previousWorkOrder = workOrder
    const updatedLocal = {
      ...workOrder,
      fieldProgressStatus: nextFieldState,
      status: workOrder.status === 'Completed' ? 'Completed' : 'In Progress',
    }
    setWorkOrder(updatedLocal)
    writeCachedWorkOrder(id, updatedLocal)

    if (!navigator.onLine) {
      toast.success(`Status cached offline: ${nextFieldState}`)
      return
    }

    setUpdatingStatus(true)
    try {
      await updateWorkOrderFieldStatus(id, { fieldProgressStatus: nextFieldState })
      toast.success(`Status updated: ${nextFieldState}`)
    } catch (err) {
      setWorkOrder(previousWorkOrder)
      writeCachedWorkOrder(id, previousWorkOrder)
      toast.error(err?.message || 'Failed to update status')
    } finally {
      setUpdatingStatus(false)
    }
  }

  const handleToggleStopCheck = async (issueId) => {
    if (!workOrder) return
    const nextStops = stops.map((s) =>
      s.issueId === issueId ? { ...s, checked: !s.checked } : s
    )
    const updatedLocal = { ...workOrder, stops: nextStops }
    setWorkOrder(updatedLocal)
    writeCachedWorkOrder(id, updatedLocal)

    setSelectedTicketIds((prev) =>
      prev.includes(issueId) ? prev.filter((x) => x !== issueId) : [...prev, issueId]
    )

    if (navigator.onLine) {
      await updateWorkOrderFieldStatus(id, { stops: nextStops }).catch(() => {})
    }
  }

  const handleBatchComplete = async (e) => {
    e.preventDefault()
    if (submitting || !workOrder) return

    if (selectedTicketIds.length === 0) {
      toast.error('Select at least one ticket to complete.')
      return
    }
    if (!proofFile) {
      toast.error('Please upload a resolution proof photo first.')
      return
    }
    if (!navigator.onLine) {
      toast.error('Reconnect to upload resolution proof and complete the work order.')
      return
    }

    setSubmitting(true)
    try {
      if (uploadedProof.current?.file !== proofFile) {
        uploadedProof.current = {
          file: proofFile,
          proof: await uploadResolutionProof(proofFile, selectedTicketIds[0]),
        }
      }
      const result = await completeWorkOrderBatch({
        workOrderId: id,
        ticketIds: selectedTicketIds,
        officerUser: user,
        resolutionNotes,
        resolutionProof: uploadedProof.current.proof,
        workOrderStops: stops,
      })

      toast.success(`Work Order completed! ${result.submittedCount} ticket(s) sent for citizen verification.`)
      setProofFile(null)
      setResolutionNotes('')
    } catch (err) {
      console.error('Batch completion failed:', err)
      toast.error(err?.message || 'Failed to complete work order')
    } finally {
      setSubmitting(false)
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16 text-sm text-gray-500">
        <Loader2 className="h-5 w-5 animate-spin mr-2" /> Loading Work Order...
      </div>
    )
  }

  if (!workOrder) {
    return (
      <div className="max-w-xl mx-auto p-4 space-y-4">
        <Button variant="ghost" size="sm" onClick={() => navigate('/officer')} className="gap-1.5">
          <ArrowLeft className="h-4 w-4" /> Back to Officer Dashboard
        </Button>
        <Card>
          <CardContent className="p-6 text-center text-sm text-gray-500">
            Work Order not found or not cached offline.
          </CardContent>
        </Card>
      </div>
    )
  }

  const isCompleted = workOrder.status === 'Completed'

  return (
    <div className="max-w-xl mx-auto pb-10 space-y-4" data-testid="officer-work-order-page">
      <div className="flex items-center justify-between gap-2">
        <Button variant="ghost" size="sm" onClick={() => navigate('/officer')} className="gap-1.5 px-2">
          <ArrowLeft className="h-4 w-4" /> Back
        </Button>
        {!isOnline && (
          <Badge variant="destructive" className="gap-1 text-xs">
            <WifiOff className="h-3 w-3" /> Offline Checklist Mode
          </Badge>
        )}
      </div>

      {(isCachedData || subscriptionError) && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200"
        >
          {subscriptionError || 'Showing cached work-order data until live sync completes.'}
        </div>
      )}

      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-mono text-xs font-semibold text-gray-500">
                  WO-{id.slice(0, 6).toUpperCase()}
                </span>
                <Badge variant={isCompleted ? 'success' : 'default'}>{workOrder.status}</Badge>
                <Badge variant="outline">{workOrder.wardId}</Badge>
              </div>
              <CardTitle className="text-base mt-1.5">{workOrder.department}</CardTitle>
              <p className="text-xs text-gray-500 mt-0.5">
                Scheduled: {workOrder.scheduledDate || 'Today'} • {stops.length} Stop(s)
              </p>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          {!isCompleted && (
            <div className="space-y-2">
              <Label className="text-xs font-semibold uppercase tracking-wider text-gray-500">
                One-Tap Field Status
              </Label>
              <div className="grid grid-cols-3 gap-2">
                {FIELD_PROGRESS_STATES.map((stateLabel) => {
                  const active = workOrder.fieldProgressStatus === stateLabel
                  return (
                    <Button
                      key={stateLabel}
                      type="button"
                      size="sm"
                      data-testid={`status-toggle-${stateLabel.toLowerCase().replace(/\s+/g, '-')}`}
                      variant={active ? 'default' : 'outline'}
                      disabled={updatingStatus}
                      onClick={() => handleStatusToggle(stateLabel)}
                      className="h-10 text-xs font-semibold"
                    >
                      {stateLabel === 'En Route' && <Truck className="h-3.5 w-3.5 mr-1 shrink-0" />}
                      {stateLabel === 'On-Site' && <MapPin className="h-3.5 w-3.5 mr-1 shrink-0" />}
                      {stateLabel === 'Work In Progress' && (
                        <Wrench className="h-3.5 w-3.5 mr-1 shrink-0" />
                      )}
                      <span className="truncate">{stateLabel}</span>
                    </Button>
                  )
                })}
              </div>
            </div>
          )}

          {navUrls.googleMapsMultiStopUrl && (
            <Button type="button" className="w-full gap-2 h-11" asChild>
              <a
                href={navUrls.googleMapsMultiStopUrl}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="full-route-nav-btn"
              >
                <Navigation className="h-4 w-4" />
                Start Full Route in Google Maps ({stops.length} Stops)
                <ExternalLink className="h-3.5 w-3.5 ml-auto" />
              </a>
            </Button>
          )}
        </CardContent>
      </Card>

      {/* Route-Sequenced Stop Checklist */}
      <div className="space-y-2.5">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-gray-500 px-1">
          Optimal Visiting Order ({stops.length} Stops)
        </h2>

        {stops.map((stop) => {
          const isSelected = selectedTicketIds.includes(stop.issueId)
          const geoUrl = buildStopGeoIntentUrl(stop.latitude, stop.longitude, stop.title)
          const gmapsUrl = buildStopGoogleMapsUrl(stop.latitude, stop.longitude)

          return (
            <Card
              key={stop.issueId}
              className={stop.checked || stop.status === 'Pending Verification' ? 'border-emerald-300 bg-emerald-50/40 dark:border-emerald-900/50 dark:bg-emerald-950/20' : ''}
            >
              <CardContent className="p-3.5 space-y-2.5">
                <div className="flex items-start gap-3">
                  <button
                    type="button"
                    disabled={isCompleted || stop.status === 'Pending Verification'}
                    onClick={() => handleToggleStopCheck(stop.issueId)}
                    aria-label={`Select stop ${stop.order}`}
                    className={`mt-0.5 h-6 w-6 rounded-md border flex items-center justify-center shrink-0 ${
                      isSelected || stop.status === 'Pending Verification'
                        ? 'bg-primary-600 border-primary-600 text-white'
                        : 'border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900'
                    }`}
                  >
                    {(isSelected || stop.status === 'Pending Verification') && (
                      <CheckSquare className="h-4 w-4" />
                    )}
                  </button>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <Badge variant="outline" className="text-[10px] font-mono">
                        Stop #{stop.order}
                      </Badge>
                      <Badge variant="secondary" className="text-[10px]">
                        {stop.priority}
                      </Badge>
                      {stop.status === 'Pending Verification' && (
                        <Badge variant="success" className="text-[10px]">
                          Pending Verification
                        </Badge>
                      )}
                    </div>
                    <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100 mt-1">
                      {stop.title}
                    </h3>
                    {stop.address && (
                      <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                        {stop.address}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-2 border-t border-gray-100 dark:border-gray-800">
                  <Button type="button" size="sm" variant="outline" className="h-8 text-xs flex-1 gap-1" asChild>
                    <a href={geoUrl}>
                      <MapPin className="h-3.5 w-3.5" /> Geo Intent
                    </a>
                  </Button>
                  <Button type="button" size="sm" variant="outline" className="h-8 text-xs flex-1 gap-1" asChild>
                    <a href={gmapsUrl} target="_blank" rel="noopener noreferrer">
                      <Navigation className="h-3.5 w-3.5" /> Google Maps
                    </a>
                  </Button>
                </div>
              </CardContent>
            </Card>
          )
        })}
      </div>

      {/* Batch Resolution Proof Upload & Completion */}
      {!isCompleted && (
        <Card className="border-emerald-200 dark:border-emerald-900/50">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              Batch Complete &amp; Submit Selected Tickets ({selectedTicketIds.length})
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleBatchComplete} className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="wo-proof-photo" className="text-xs">
                  Mandatory Resolution Proof Photo
                </Label>
                <div className="flex items-center gap-2">
                  <label
                    htmlFor="wo-proof-photo"
                    className="flex-1 cursor-pointer rounded-lg border border-dashed border-gray-300 dark:border-gray-700 px-3 py-2.5 text-xs text-gray-600 dark:text-gray-300 flex items-center gap-2 hover:bg-gray-50 dark:hover:bg-gray-900"
                  >
                    <Upload className="h-4 w-4 text-primary-600 shrink-0" />
                    <span className="truncate">
                      {proofFile ? proofFile.name : 'Tap to capture or upload proof photo'}
                    </span>
                  </label>
                  <input
                    id="wo-proof-photo"
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="sr-only"
                    onChange={(e) => setProofFile(e.target.files?.[0] || null)}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="wo-resolution-notes" className="text-xs">
                  Crew Field Notes
                </Label>
                <textarea
                  id="wo-resolution-notes"
                  rows={2}
                  maxLength={2000}
                  value={resolutionNotes}
                  onChange={(e) => setResolutionNotes(e.target.value)}
                  placeholder="Describe work completed across stops..."
                  className="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 px-3 py-2 text-xs"
                />
              </div>

              <Button
                type="submit"
                disabled={submitting || selectedTicketIds.length === 0}
                className="w-full h-11 gap-2 bg-emerald-600 hover:bg-emerald-700 text-white"
              >
                {submitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" />
                )}
                Complete Work Order &amp; Submit ({selectedTicketIds.length}) Ticket(s)
              </Button>
            </form>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
