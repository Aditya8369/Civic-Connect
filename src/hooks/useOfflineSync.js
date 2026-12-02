import { useEffect, useCallback, useRef, useState } from 'react'
import { auth } from '@/firebase/services'
import { syncOfflineComplaint } from '@/firebase/offlineComplaintSync'
import { useAuth } from '@/hooks/useAuth'
import { withOfflineSyncLock } from '@/utils/syncLock'
import * as offlineQueue from '@/utils/offlineQueue'

export function useOfflineSync() {
  const { user } = useAuth()
  const syncingRef = useRef(null)
  const [pendingCount, setPendingCount] = useState(0)
  const [isOnline, setIsOnline] = useState(
    () => typeof navigator === 'undefined' || navigator.onLine
  )
  const [isSyncing, setIsSyncing] = useState(false)
  const [hasFailed, setHasFailed] = useState(false)

  const refreshQueue = useCallback(async () => {
    if (!user?.uid) {
      setPendingCount(0)
      return
    }

    try {
      const count = await offlineQueue.getOfflineComplaintCount(user.uid)
      setPendingCount(count)
    } catch (error) {
      console.error('Unable to read offline complaint queue:', error)
    }
  }, [user?.uid])

  const syncComplaints = useCallback(async () => {
    const session = auth.currentUser
    if (
      typeof navigator === 'undefined' ||
      !navigator.onLine ||
      !session ||
      session.uid !== user?.uid ||
      syncingRef.current === session
    ) {
      return
    }

    syncingRef.current = session
    setIsSyncing(true)
    setHasFailed(false)

    try {
      await withOfflineSyncLock(async () => {
        const pendingComplaints = await offlineQueue.getPendingComplaints(session.uid)

        for (const complaint of pendingComplaints) {
          if (!navigator.onLine || auth.currentUser !== session) break

          try {
            await offlineQueue.markComplaintSyncing?.(complaint.localId)
            await syncOfflineComplaint(complaint, session)
            await offlineQueue.removeOfflineComplaint(complaint.localId)
            console.log('Offline complaint synchronized:', complaint.localId)
          } catch (error) {
            setHasFailed(true)
            await offlineQueue.markComplaintPending?.(complaint.localId)
            console.error('Failed to synchronize complaint:', complaint.localId, error)
          }
        }
      })
    } catch (error) {
      setHasFailed(true)
      console.error('Offline synchronization failed:', error)
    } finally {
      if (syncingRef.current === session) syncingRef.current = null
      setIsSyncing(false)
      await refreshQueue()
    }
  }, [user?.uid, refreshQueue])

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true)
      syncComplaints()
    }
    const handleOffline = () => setIsOnline(false)
    const handleQueueChange = () => refreshQueue()

    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    window.addEventListener('offline-queue-updated', handleQueueChange)
    refreshQueue()
    syncComplaints()

    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
      window.removeEventListener('offline-queue-updated', handleQueueChange)
    }
  }, [refreshQueue, syncComplaints])

  return { syncComplaints, pendingCount, isOnline, isSyncing, hasFailed }
}
