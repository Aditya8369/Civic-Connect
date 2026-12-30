import { useState, useEffect, useCallback, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  WifiOff,
  RefreshCw,
  Trash2,
  Camera,
  Mic,
  Clock,
  AlertCircle,
  CheckCircle2,
  FileText,
  Loader2,
} from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  SYNC_STATES,
  getQueuedSubmissions,
  removeSyncedSubmission,
  subscribeOfflineQueueChanges,
} from '@/utils/offlineSyncQueue'
import toast from 'react-hot-toast'
import { getSavedComplaintDrafts, removeOfflineDraftWithIdb } from '@/utils/idbOfflineDrafts'

const stateBadgeConfig = {
  [SYNC_STATES.QUEUED]: {
    label: 'Queued',
    variant: 'secondary',
    icon: Clock,
  },
  [SYNC_STATES.SYNCING]: {
    label: 'Syncing...',
    variant: 'default',
    icon: Loader2,
  },
  [SYNC_STATES.FAILED]: {
    label: 'Retry Scheduled',
    variant: 'destructive',
    icon: AlertCircle,
  },
  [SYNC_STATES.CONFLICT]: {
    label: 'Version Conflict',
    variant: 'destructive',
    icon: AlertCircle,
  },
}

export function OfflineOutboxModal({
  open,
  onOpenChange,
  userId = null,
  onSyncNow,
  isOnline = true,
}) {
  const [items, setItems] = useState([])
  const [drafts, setDrafts] = useState([])
  const navigate = useNavigate()
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [syncing, setSyncing] = useState(false)
  const [retryingIds, setRetryingIds] = useState({})
  const [itemErrors, setItemErrors] = useState({})
  const [pendingDiscard, setPendingDiscard] = useState(null)
  const [discarding, setDiscarding] = useState(false)
  const [discardError, setDiscardError] = useState('')
  const [announcement, setAnnouncement] = useState('')

  const mountedRef = useRef(true)
  const activeUserRef = useRef(userId)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  useEffect(() => {
    activeUserRef.current = userId
    if (!userId) {
      setItems([])
      setDrafts([])
      setLoadError('')
      setItemErrors({})
      setPendingDiscard(null)
      setDiscardError('')
    }
  }, [userId])

  const loadItems = useCallback(async () => {
    const requestUserId = userId
    if (!requestUserId) {
      setItems([])
      setDrafts([])
      setLoadError('')
      return
    }

    setLoading(true)
    setLoadError('')
    setAnnouncement('Loading offline outbox...')

    try {
      const [list, savedDrafts] = await Promise.all([
        getQueuedSubmissions(requestUserId),
        getSavedComplaintDrafts(requestUserId),
      ])
      if (!mountedRef.current || activeUserRef.current !== requestUserId) {
        return
      }
      setItems(list)
      setDrafts(savedDrafts)

      if (list.length === 0 && savedDrafts.length === 0) {
        setAnnouncement('Offline outbox is empty.')
      } else if (list.some((item) => item.syncState === SYNC_STATES.CONFLICT)) {
        setAnnouncement('Version conflict detected in outbox.')
      } else if (!isOnline) {
        setAnnouncement('Offline. Synchronization requires an internet connection.')
      } else {
        setAnnouncement(`Loaded ${list.length} queued submissions and ${savedDrafts.length} saved drafts.`)
      }
    } catch (err) {
      if (!mountedRef.current || activeUserRef.current !== requestUserId) {
        return
      }
      console.error('Failed to load offline outbox:', err)
      setLoadError(err?.message || 'Failed to load offline outbox.')
      setAnnouncement('Failed to load offline outbox.')
    } finally {
      if (mountedRef.current && activeUserRef.current === requestUserId) {
        setLoading(false)
      }
    }
  }, [userId, isOnline])

  useEffect(() => {
    if (!open) return
    loadItems()
    return subscribeOfflineQueueChanges(loadItems)
  }, [open, loadItems])

  useEffect(() => {
    if (!open) return
    if (!isOnline) {
      setAnnouncement('Offline. Synchronization requires an internet connection.')
    }
  }, [open, isOnline])

  const handleSyncAll = async () => {
    if (!isOnline || syncing) {
      if (!isOnline) {
        toast.error('You are currently offline. Sync will resume automatically when online.')
        setAnnouncement('Offline. Synchronization requires an internet connection.')
      }
      return
    }
    setSyncing(true)
    setAnnouncement('Synchronizing offline submissions...')
    try {
      if (typeof onSyncNow === 'function') {
        await onSyncNow({ forceAll: true })
      }
      await loadItems()
      if (mountedRef.current) {
        setAnnouncement('Offline submissions synchronized.')
      }
    } catch (err) {
      if (mountedRef.current) {
        setAnnouncement('Sync failed. Retry is available.')
        toast.error(err?.message || 'Sync failed. Please try again.')
      }
    } finally {
      if (mountedRef.current) {
        setSyncing(false)
      }
    }
  }

  const handleRetrySingle = async (item) => {
    if (!isOnline || retryingIds[item.localId] || typeof onSyncNow !== 'function') {
      return
    }

    setItemErrors((prev) => {
      const next = { ...prev }
      delete next[item.localId]
      return next
    })
    setRetryingIds((prev) => ({ ...prev, [item.localId]: true }))
    setAnnouncement(`Retrying ${item.title || 'submission'}...`)

    try {
      await onSyncNow({ forceAll: true, localId: item.localId })
      await loadItems()
      if (mountedRef.current) {
        setAnnouncement('Submission sync completed.')
      }
    } catch (err) {
      if (mountedRef.current) {
        setItemErrors((prev) => ({
          ...prev,
          [item.localId]: err?.message || 'Retry failed. Please try again.',
        }))
        setAnnouncement('Sync failed. Retry is available.')
      }
    } finally {
      if (mountedRef.current) {
        setRetryingIds((prev) => {
          const next = { ...prev }
          delete next[item.localId]
          return next
        })
      }
    }
  }

  const handleEditDraft = (localId) => {
    onOpenChange(false)
    navigate(`/report?draft=${encodeURIComponent(localId)}`)
  }

  const handleConfirmDiscard = async () => {
    if (!pendingDiscard || discarding) return
    setDiscarding(true)
    setDiscardError('')

    try {
      if (pendingDiscard.type === 'draft') {
        await removeOfflineDraftWithIdb(pendingDiscard.localId)
        toast.success('Saved complaint draft deleted.')
        setAnnouncement('Saved complaint draft deleted.')
      } else {
        await removeSyncedSubmission(pendingDiscard.localId)
        toast.success('Offline draft removed from outbox.')
        setAnnouncement('Queued submission discarded.')
      }
      if (mountedRef.current) {
        setPendingDiscard(null)
      }
      await loadItems()
    } catch (err) {
      if (mountedRef.current) {
        setDiscardError(err?.message || 'Failed to discard item. Please try again.')
        setAnnouncement('Failed to discard item.')
      }
    } finally {
      if (mountedRef.current) {
        setDiscarding(false)
      }
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileText className="h-5 w-5 text-blue-600" />
            Offline Submission Outbox ({items.length + drafts.length})
          </DialogTitle>
          <DialogDescription>
            Pending reports are stored securely in IndexedDB and synced in FIFO order when connectivity returns.
          </DialogDescription>
        </DialogHeader>

        <div role="status" aria-live="polite" className="sr-only">
          {announcement}
        </div>

        <div className="flex items-center justify-between gap-2 py-2 border-y border-gray-200 dark:border-gray-800">
          <div className="flex items-center gap-2 text-xs">
            {isOnline ? (
              <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 font-medium">
                <CheckCircle2 className="h-3.5 w-3.5" /> Online — ready to sync
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-amber-700 dark:text-amber-400 font-medium">
                <WifiOff className="h-3.5 w-3.5" /> Offline — queued locally
              </span>
            )}
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!isOnline || syncing || items.length === 0 || !userId}
            onClick={handleSyncAll}
            className="h-8 gap-1.5 text-xs"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
            Sync Now
          </Button>
        </div>

        {pendingDiscard && (
          <div
            role="alertdialog"
            aria-label={`Confirm discard ${pendingDiscard.title}`}
            className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 p-3 space-y-2"
          >
            <p className="text-xs font-medium text-red-800 dark:text-red-200">
              Discard {pendingDiscard.type === 'draft' ? 'saved draft' : 'queued submission'}{' '}
              <span className="font-semibold">&ldquo;{pendingDiscard.title}&rdquo;</span>? This cannot be undone.
            </p>
            {discardError && (
              <p role="alert" className="text-xs text-red-700 dark:text-red-300">
                {discardError}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={discarding}
                onClick={() => {
                  setPendingDiscard(null)
                  setDiscardError('')
                }}
                className="h-7 text-xs"
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                variant="destructive"
                disabled={discarding}
                onClick={handleConfirmDiscard}
                className="h-7 text-xs"
              >
                {discarding ? 'Discarding...' : 'Confirm'}
              </Button>
            </div>
          </div>
        )}

        <div className="flex-1 overflow-y-auto space-y-3 py-2">
          {!userId ? (
            <div className="text-center py-8 text-sm text-gray-500 dark:text-gray-400">
              Sign in to view and manage your offline outbox.
            </div>
          ) : loading ? (
            <div className="flex items-center justify-center py-8 text-sm text-gray-500">
              <Loader2 className="h-4 w-4 animate-spin mr-2" /> Loading outbox...
            </div>
          ) : loadError ? (
            <div role="alert" className="text-center py-8 text-sm text-red-600 dark:text-red-400">
              {loadError}
            </div>
          ) : items.length === 0 ? (
            <div className="text-center py-8 text-sm text-gray-500 dark:text-gray-400">
              All offline reports have been synchronized.
            </div>
          ) : (
            items.map((item) => {
              const cfg = stateBadgeConfig[item.syncState] || stateBadgeConfig[SYNC_STATES.QUEUED]
              const StateIcon = cfg.icon
              const isRetrying = Boolean(retryingIds[item.localId])
              const inlineError = itemErrors[item.localId] || item.lastError
              return (
                <div
                  key={item.localId}
                  data-testid={`outbox-item-${item.localId}`}
                  className="rounded-lg border border-gray-200 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-900/60 p-3 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono text-xs font-semibold text-blue-700 dark:text-blue-400">
                          {item.localReceiptId || item.localId.slice(0, 8)}
                        </span>
                        <Badge variant={cfg.variant} className="text-[10px] gap-1">
                          <StateIcon
                            className={`h-3 w-3 ${
                              item.syncState === SYNC_STATES.SYNCING || isRetrying ? 'animate-spin' : ''
                            }`}
                          />
                          {isRetrying ? 'Syncing...' : cfg.label}
                        </Badge>
                        {item.category && (
                          <Badge variant="outline" className="text-[10px]">
                            {item.category}
                          </Badge>
                        )}
                      </div>
                      <h4 className="text-sm font-semibold text-gray-900 dark:text-gray-100 mt-1 truncate">
                        {item.title || 'Untitled Report'}
                      </h4>
                      {item.address && (
                        <p className="text-xs text-gray-500 dark:text-gray-400 truncate">
                          {item.address}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-3 text-[11px] text-gray-500 dark:text-gray-400">
                    {(item.photoBlob || item.photoFile) && (
                      <span className="inline-flex items-center gap-1">
                        <Camera className="h-3 w-3" /> Photo attached
                      </span>
                    )}
                    {item.audioBlob && (
                      <span className="inline-flex items-center gap-1">
                        <Mic className="h-3 w-3" /> Voice note
                      </span>
                    )}
                    {item.retryCount > 0 && <span>Retries: {item.retryCount}</span>}
                  </div>

                  {inlineError && (
                    <p
                      role="alert"
                      className="text-[11px] text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/30 rounded px-2 py-1"
                    >
                      {inlineError}
                    </p>
                  )}

                  <div className="flex items-center justify-end gap-2 pt-1">
                    {item.syncState === SYNC_STATES.FAILED && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={!isOnline || isRetrying || syncing}
                        onClick={() => handleRetrySingle(item)}
                        className="h-7 text-xs gap-1"
                      >
                        <RefreshCw className={`h-3 w-3 ${isRetrying ? 'animate-spin' : ''}`} />
                        {isRetrying ? 'Retrying...' : 'Retry'}
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={item.syncState === SYNC_STATES.SYNCING || isRetrying}
                      onClick={() =>
                        setPendingDiscard({
                          type: 'submission',
                          localId: item.localId,
                          title: item.title || 'Untitled Report',
                        })
                      }
                      className="h-7 text-xs text-red-600 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/40 gap-1"
                    >
                      <Trash2 className="h-3 w-3" /> Discard
                    </Button>
                  </div>
                </div>
              )
            })
          )}

          {userId && drafts.length > 0 && (
            <section className="space-y-3 pt-3 border-t border-gray-200 dark:border-gray-800">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">Saved Drafts</h3>
                <Badge variant="secondary">{drafts.length}</Badge>
              </div>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                Incomplete complaints saved on this device. They will not be submitted until you finish them.
              </p>
              {drafts.map((draft) => (
                <div
                  key={draft.localId}
                  data-testid={`saved-draft-${draft.localId}`}
                  className="rounded-lg border border-gray-200 dark:border-gray-800 p-3 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h4 className="text-sm font-semibold truncate">
                        {draft.title || 'Untitled complaint'}
                      </h4>
                      <p className="text-xs text-gray-500 dark:text-gray-400">
                        {draft.category || 'Category not selected'}
                      </p>
                      {draft.updatedAt && (
                        <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-1">
                          Updated {new Date(draft.updatedAt).toLocaleString()}
                        </p>
                      )}
                    </div>
                    <Badge variant="outline">Draft</Badge>
                  </div>
                  <div className="flex justify-end gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => handleEditDraft(draft.localId)}
                    >
                      Edit
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        setPendingDiscard({
                          type: 'draft',
                          localId: draft.localId,
                          title: draft.title || 'Untitled complaint',
                        })
                      }
                      className="text-red-600 hover:text-red-700"
                    >
                      <Trash2 className="h-3 w-3 mr-1" /> Delete
                    </Button>
                  </div>
                </div>
              ))}
            </section>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
