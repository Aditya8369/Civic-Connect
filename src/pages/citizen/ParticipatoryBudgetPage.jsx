import { useState, useEffect, useMemo } from 'react'
import {
  CheckCircle2,
  Coins,
  Loader2,
  Vote,
  Calendar,
} from 'lucide-react'
import toast from 'react-hot-toast'
import { useAuth } from '@/hooks/useAuth'
import {
  castWardProposalVote,
  subscribeBudgetProposals,
} from '@/firebase/budgetProposals'
import { getNormalizedWards } from '@/utils/wardBoundaries'
import { PageHeader } from '@/components/common/PageHeader'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'

export function ParticipatoryBudgetPage() {
  const { user } = useAuth()
  const wards = useMemo(() => getNormalizedWards(), [])
  const [selectedWardId, setSelectedWardId] = useState(
    () => user?.wardId || wards[0]?.wardId || 'WARD-01'
  )
  const [proposals, setProposals] = useState([])
  const [loading, setLoading] = useState(true)
  const [votingId, setVotingId] = useState(null)

  useEffect(() => {
    setLoading(true)
    return subscribeBudgetProposals(
      selectedWardId,
      (list) => {
        setProposals(list)
        setLoading(false)
      },
      () => setLoading(false)
    )
  }, [selectedWardId])

  const hasVotedInWardCycle = useMemo(() => {
    if (!user?.uid) return false
    return proposals.some(
      (p) => Array.isArray(p.voterUids) && p.voterUids.includes(user.uid)
    )
  }, [proposals, user?.uid])

  const handleVote = async (proposal) => {
    if (!user?.uid) {
      toast.error('Please sign in to cast your ward budget vote.')
      return
    }
    setVotingId(proposal.id)
    try {
      await castWardProposalVote({
        proposalId: proposal.id,
        uid: user.uid,
        userWardId: user?.wardId || null,
      })
      toast.success(`Vote recorded for "${proposal.title}"!`)
    } catch (err) {
      toast.error(err?.message || 'Unable to cast vote')
    } finally {
      setVotingId(null)
    }
  }

  return (
    <div className="space-y-6" data-testid="participatory-budget-page">
      <PageHeader
        title="Citizen Participatory Budgeting & Ward Voting"
        description="Vote on how discretionary municipal ward funds are allocated. Verified ward residents get 1 vote per cycle."
      />

      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-4">
        <label className="flex items-center gap-2 text-xs font-medium text-gray-700 dark:text-gray-300">
          Select Municipal Ward:
          <select
            value={selectedWardId}
            onChange={(e) => setSelectedWardId(e.target.value)}
            className="rounded-md border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 px-3 py-1.5 text-xs"
          >
            {wards.map((w) => (
              <option key={w.wardId} value={w.wardId}>
                {w.wardId} — {w.wardName}
              </option>
            ))}
          </select>
        </label>

        {hasVotedInWardCycle && (
          <Badge variant="success" className="gap-1.5 text-xs">
            <CheckCircle2 className="h-3.5 w-3.5" />
            You have cast your 1 vote for this cycle
          </Badge>
        )}
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-12 text-sm text-gray-500">
          <Loader2 className="h-5 w-5 animate-spin mr-2" /> Loading ward budget proposals...
        </div>
      ) : proposals.length === 0 ? (
        <Card>
          <CardContent className="p-8 text-center text-sm text-gray-500">
            No participatory budget proposals published for {selectedWardId} yet.
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {proposals.map((proposal) => {
            const votedForThis = Boolean(
              user?.uid && proposal.voterUids?.includes(user.uid)
            )
            const cycleEnded =
              proposal.cycleEndDate &&
              new Date(proposal.cycleEndDate).getTime() < Date.now()

            return (
              <Card
                key={proposal.id}
                className={votedForThis ? 'border-emerald-400 dark:border-emerald-800' : ''}
              >
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <Badge variant="outline" className="font-mono text-[10px]">
                          {proposal.wardId}
                        </Badge>
                        <Badge variant="secondary" className="text-[10px]">
                          {proposal.category}
                        </Badge>
                      </div>
                      <CardTitle className="text-base">{proposal.title}</CardTitle>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-lg font-bold text-primary-600 tabular-nums">
                        {proposal.votesCount || 0}
                      </p>
                      <p className="text-[10px] text-gray-500 uppercase">Votes</p>
                    </div>
                  </div>
                </CardHeader>

                <CardContent className="space-y-3">
                  {proposal.description && (
                    <p className="text-xs text-gray-600 dark:text-gray-300">
                      {proposal.description}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500 pt-2 border-t border-gray-100 dark:border-gray-800">
                    <span className="inline-flex items-center gap-1 font-medium text-gray-800 dark:text-gray-200">
                      <Coins className="h-3.5 w-3.5 text-amber-500" />
                      Est. Cost: ₹{Number(proposal.estimatedCost || 0).toLocaleString()}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="h-3.5 w-3.5" />
                      Ends: {new Date(proposal.cycleEndDate).toLocaleDateString()}
                    </span>
                  </div>

                  <Button
                    type="button"
                    size="sm"
                    disabled={
                      hasVotedInWardCycle || cycleEnded || votingId === proposal.id
                    }
                    variant={votedForThis ? 'secondary' : 'default'}
                    onClick={() => handleVote(proposal)}
                    className="w-full gap-1.5 text-xs"
                  >
                    {votedForThis ? (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                        Voted
                      </>
                    ) : cycleEnded ? (
                      'Cycle Closed'
                    ) : votingId === proposal.id ? (
                      'Submitting Vote...'
                    ) : (
                      <>
                        <Vote className="h-3.5 w-3.5" />
                        Cast Vote (1 per Cycle)
                      </>
                    )}
                  </Button>
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}
    </div>
  )
}
