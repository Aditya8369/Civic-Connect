import { useState, useEffect, useMemo } from 'react'
import {
  Calendar,
  Camera,
  CheckCircle2,
  Loader2,
  MapPin,
  Plus,
  Users,
} from 'lucide-react'
import toast from 'react-hot-toast'
import { useAuth } from '@/hooks/useAuth'
import {
  completeVolunteerEventWithPhoto,
  createVolunteerEvent,
  subscribeVolunteerEvents,
  toggleVolunteerRsvp,
} from '@/firebase/volunteerEvents'
import { uploadComplaintPhoto } from '@/firebase/storage'
import { getNormalizedWards } from '@/utils/wardBoundaries'
import { PageHeader } from '@/components/common/PageHeader'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

export function VolunteerPage() {
  const { user } = useAuth()
  const wards = useMemo(() => getNormalizedWards(), [])

  const [wardFilter, setWardFilter] = useState('ALL')
  const [events, setEvents] = useState([])
  const [loading, setLoading] = useState(true)
  const [createOpen, setCreateOpen] = useState(false)
  const [rsvpPendingId, setRsvpPendingId] = useState(null)
  const [completingId, setCompletingId] = useState(null)

  // Create form
  const [wardId, setWardId] = useState(wards[0]?.wardId || 'WARD-01')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [scheduledAt, setScheduledAt] = useState('')
  const [meetingPoint, setMeetingPoint] = useState('')
  const [linkedIssuesInput, setLinkedIssuesInput] = useState('')
  const [maxParticipants, setMaxParticipants] = useState(20)
  const [creating, setCreating] = useState(false)

  useEffect(() => {
    setLoading(true)
    return subscribeVolunteerEvents(
      wardFilter,
      (list) => {
        setEvents(list)
        setLoading(false)
      },
      () => setLoading(false)
    )
  }, [wardFilter])

  const handleCreate = async (e) => {
    e.preventDefault()
    if (creating) return
    setCreating(true)
    try {
      const linkedIssueIds = linkedIssuesInput
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      await createVolunteerEvent({
        wardId,
        title,
        description,
        scheduledAt: scheduledAt || new Date().toISOString(),
        meetingPoint,
        linkedIssueIds,
        maxParticipants: Number(maxParticipants) || 20,
        organizerUid: user?.uid,
        organizerName: user?.name || user?.displayName || 'Resident Organizer',
      })
      setCreateOpen(false)
      setTitle('')
      setDescription('')
      setMeetingPoint('')
      setLinkedIssuesInput('')
      toast.success('Volunteer cleanup drive created!')
    } catch (err) {
      toast.error(err?.message || 'Failed to create cleanup drive')
    } finally {
      setCreating(false)
    }
  }

  const handleToggleRsvp = async (ev) => {
    if (!user?.uid) {
      toast.error('Please sign in to RSVP.')
      return
    }
    setRsvpPendingId(ev.id)
    try {
      const res = await toggleVolunteerRsvp({ eventId: ev.id, uid: user.uid })
      toast.success(res.joined ? 'RSVP confirmed!' : 'Left cleanup drive.')
    } catch (err) {
      toast.error(err?.message || 'RSVP update failed')
    } finally {
      setRsvpPendingId(null)
    }
  }

  const handleUploadCompletionPhoto = async (ev, file) => {
    if (!file) return
    setCompletingId(ev.id)
    try {
      const uploaded = await uploadComplaintPhoto(file, `volunteer-${ev.id}`)
      await completeVolunteerEventWithPhoto({
        event: ev,
        organizerUid: user?.uid,
        completionPhotoUrl: uploaded.downloadUrl,
      })
      toast.success('Completion photo uploaded! Ward admin notified for fast-track closure.')
    } catch (err) {
      toast.error(err?.message || 'Failed to complete cleanup drive')
    } finally {
      setCompletingId(null)
    }
  }

  return (
    <div className="space-y-6" data-testid="volunteer-page">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <PageHeader
          title="Neighborhood Watch & Volunteer Cleanup Drives"
          description="Organize or join community cleanup drives linked to open municipal tickets."
        />
        <Button
          type="button"
          size="sm"
          data-testid="open-create-drive-btn"
          onClick={() => setCreateOpen(true)}
          className="gap-1.5"
        >
          <Plus className="h-4 w-4" />
          Create Cleanup Drive
        </Button>
      </div>

      <div className="flex items-center gap-2 text-xs">
        <span className="font-medium text-gray-600 dark:text-gray-300">Filter by Ward:</span>
        <select
          value={wardFilter}
          onChange={(e) => setWardFilter(e.target.value)}
          className="rounded-md border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 px-2.5 py-1.5 text-xs"
        >
          <option value="ALL">All Wards</option>
          {wards.map((w) => (
            <option key={w.wardId} value={w.wardId}>
              {w.wardId} — {w.wardName}
            </option>
          ))}
        </select>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-12 text-sm text-gray-500">
          <Loader2 className="h-5 w-5 animate-spin mr-2" /> Loading volunteer events...
        </div>
      ) : events.length === 0 ? (
        <Card>
          <CardContent className="p-8 text-center text-sm text-gray-500">
            No volunteer cleanup drives scheduled yet. Start one for your ward!
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {events.map((ev) => {
            const participants = Array.isArray(ev.participantUids) ? ev.participantUids : []
            const isJoined = Boolean(user?.uid && participants.includes(user.uid))
            const isOrganizer = Boolean(user?.uid && ev.organizerUid === user.uid)
            const isCompleted = ev.status === 'Completed'

            return (
              <Card key={ev.id} className={isCompleted ? 'border-emerald-300 dark:border-emerald-900/50' : ''}>
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <Badge variant="outline" className="font-mono text-[10px]">
                          {ev.wardId}
                        </Badge>
                        <Badge variant={isCompleted ? 'success' : 'default'} className="text-[10px]">
                          {ev.status}
                        </Badge>
                      </div>
                      <CardTitle className="text-base mt-1.5">{ev.title}</CardTitle>
                    </div>
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-gray-600 dark:text-gray-300">
                      <Users className="h-3.5 w-3.5" />
                      {participants.length}/{ev.maxParticipants}
                    </span>
                  </div>
                </CardHeader>

                <CardContent className="space-y-3 text-xs">
                  {ev.description && (
                    <p className="text-gray-600 dark:text-gray-300">{ev.description}</p>
                  )}

                  <div className="space-y-1 text-gray-500">
                    {ev.meetingPoint && (
                      <p className="flex items-center gap-1.5">
                        <MapPin className="h-3.5 w-3.5 shrink-0" /> {ev.meetingPoint}
                      </p>
                    )}
                    <p className="flex items-center gap-1.5">
                      <Calendar className="h-3.5 w-3.5 shrink-0" />
                      {new Date(ev.scheduledAt).toLocaleString()}
                    </p>
                  </div>

                  {Array.isArray(ev.linkedIssueIds) && ev.linkedIssueIds.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {ev.linkedIssueIds.map((id) => (
                        <Badge key={id} variant="secondary" className="font-mono text-[10px]">
                          #{id}
                        </Badge>
                      ))}
                    </div>
                  )}

                  {ev.completionPhotoUrl && (
                    <img
                      src={ev.completionPhotoUrl}
                      alt="Cleanup completion proof"
                      className="h-36 w-full object-cover rounded-lg border border-gray-200 dark:border-gray-800"
                    />
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-gray-100 dark:border-gray-800">
                    {!isCompleted && (
                      <Button
                        type="button"
                        size="sm"
                        variant={isJoined ? 'outline' : 'default'}
                        disabled={rsvpPendingId === ev.id}
                        onClick={() => handleToggleRsvp(ev)}
                        className="h-8 text-xs"
                      >
                        {isJoined ? 'Leave Drive' : 'RSVP to Join'}
                      </Button>
                    )}

                    {isOrganizer && !isCompleted && (
                      <label className="inline-flex items-center gap-1.5 rounded-md border border-emerald-300 bg-emerald-50 px-3 h-8 text-xs font-medium text-emerald-800 cursor-pointer hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
                        <Camera className="h-3.5 w-3.5" />
                        {completingId === ev.id ? 'Uploading...' : 'Upload Completion Photo'}
                        <input
                          type="file"
                          accept="image/*"
                          className="sr-only"
                          disabled={completingId === ev.id}
                          onChange={(e) => handleUploadCompletionPhoto(ev, e.target.files?.[0])}
                        />
                      </label>
                    )}

                    {isCompleted && (
                      <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                        <CheckCircle2 className="h-3.5 w-3.5" /> Ward admin notified for fast-track closure
                      </span>
                    )}
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-md" data-testid="create-cleanup-drive-modal">
          <DialogHeader>
            <DialogTitle>Create Neighborhood Cleanup Drive</DialogTitle>
            <DialogDescription>
              Schedule a community drive and link open civic tickets for fast-track closure.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreate} className="space-y-3">
            <div className="space-y-1">
              <Label className="text-xs">Ward</Label>
              <select
                value={wardId}
                onChange={(e) => setWardId(e.target.value)}
                className="w-full h-9 rounded-md border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 px-2.5 text-xs"
              >
                {wards.map((w) => (
                  <option key={w.wardId} value={w.wardId}>
                    {w.wardId} — {w.wardName}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Drive Title</Label>
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Sunday Lakefront Cleanup"
                className="h-9 text-xs"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Meeting Point</Label>
              <Input
                value={meetingPoint}
                onChange={(e) => setMeetingPoint(e.target.value)}
                placeholder="Main Gate, Sector 4 Park"
                className="h-9 text-xs"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label className="text-xs">Date &amp; Time</Label>
                <Input
                  type="datetime-local"
                  value={scheduledAt}
                  onChange={(e) => setScheduledAt(e.target.value)}
                  className="h-9 text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Max Participants</Label>
                <Input
                  type="number"
                  min={2}
                  value={maxParticipants}
                  onChange={(e) => setMaxParticipants(e.target.value)}
                  className="h-9 text-xs"
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Linked Ticket IDs (comma-separated)</Label>
              <Input
                value={linkedIssuesInput}
                onChange={(e) => setLinkedIssuesInput(e.target.value)}
                placeholder="CMP-2026-0012, CMP-2026-0018"
                className="h-9 text-xs"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Description</Label>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Bring gloves and reusable bags..."
                className="w-full rounded-md border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 px-3 py-2 text-xs"
              />
            </div>
            <Button type="submit" disabled={creating} className="w-full">
              {creating ? 'Creating...' : 'Publish Cleanup Drive'}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
