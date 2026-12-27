import { useState, useEffect } from 'react'
import { Coins, Plus, Trophy } from 'lucide-react'
import toast from 'react-hot-toast'
import { useAuth } from '@/hooks/useAuth'
import {
  createBudgetProposal,
  subscribeBudgetProposals,
} from '@/firebase/budgetProposals'
import { getNormalizedWards } from '@/utils/wardBoundaries'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

export function TopVotedProposalsCard() {
  const { user } = useAuth()
  const wards = getNormalizedWards()
  const [proposals, setProposals] = useState([])
  const [showForm, setShowForm] = useState(false)
  const [wardId, setWardId] = useState(wards[0]?.wardId || 'WARD-01')
  const [title, setTitle] = useState('')
  const [estimatedCost, setEstimatedCost] = useState('')
  const [category, setCategory] = useState('Infrastructure')

  useEffect(() => {
    return subscribeBudgetProposals(
      'ALL',
      (list) => setProposals(list.slice(0, 6)),
      () => {}
    )
  }, [])

  const handleAddProposal = async (e) => {
    e.preventDefault()
    try {
      await createBudgetProposal({
        wardId,
        title,
        estimatedCost: Number(estimatedCost) || 0,
        category,
        actorUid: user?.uid,
      })
      setTitle('')
      setEstimatedCost('')
      setShowForm(false)
      toast.success('Ward budget proposal published!')
    } catch (err) {
      toast.error(err?.message || 'Failed to publish proposal')
    }
  }

  return (
    <Card className="mt-6" data-testid="top-voted-proposals-card">
      <CardHeader className="pb-3 flex flex-row items-center justify-between gap-2 flex-wrap">
        <div>
          <CardTitle className="text-base flex items-center gap-2">
            <Trophy className="h-4 w-4 text-amber-500" />
            Top-Voted Citizen Budget Proposals (Quarterly Sign-Off)
          </CardTitle>
          <p className="text-xs text-gray-500 mt-0.5">
            Resident-prioritized ward infrastructure projects paired with Ward Health Scorecards.
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={() => setShowForm((v) => !v)} className="h-8 text-xs gap-1">
          <Plus className="h-3.5 w-3.5" /> New Proposal
        </Button>
      </CardHeader>

      <CardContent className="space-y-4">
        {showForm && (
          <form onSubmit={handleAddProposal} className="grid gap-2 sm:grid-cols-4 items-end rounded-lg border border-gray-200 dark:border-gray-800 p-3">
            <select
              value={wardId}
              onChange={(e) => setWardId(e.target.value)}
              className="h-8 rounded-md border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 px-2 text-xs"
            >
              {wards.map((w) => (
                <option key={w.wardId} value={w.wardId}>{w.wardId}</option>
              ))}
            </select>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Proposal title"
              className="h-8 text-xs"
            />
            <Input
              type="number"
              value={estimatedCost}
              onChange={(e) => setEstimatedCost(e.target.value)}
              placeholder="Est. Cost (INR)"
              className="h-8 text-xs"
            />
            <div className="flex gap-2">
              <Input
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="Category"
                className="h-8 text-xs"
              />
              <Button type="submit" size="sm" className="h-8 text-xs shrink-0">
                Publish
              </Button>
            </div>
          </form>
        )}

        {proposals.length === 0 ? (
          <p className="text-xs text-gray-500">No participatory budget proposals recorded yet.</p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {proposals.map((p) => (
              <div
                key={p.id}
                className="rounded-lg border border-gray-200 dark:border-gray-800 p-3 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <Badge variant="outline" className="font-mono text-[10px]">
                    {p.wardId}
                  </Badge>
                  <Badge variant="default" className="text-[10px]">
                    {p.votesCount || 0} votes
                  </Badge>
                </div>
                <p className="text-xs font-semibold text-gray-900 dark:text-white truncate">
                  {p.title}
                </p>
                <div className="flex items-center justify-between text-[11px] text-gray-500">
                  <span>{p.category}</span>
                  <span className="inline-flex items-center gap-1">
                    <Coins className="h-3 w-3 text-amber-500" />₹{Number(p.estimatedCost || 0).toLocaleString()}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
