import {
  addDoc,
  collection,
  doc,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  where,
} from 'firebase/firestore'
import { db } from './services'

export function subscribeBudgetProposals(wardId = 'ALL', onData, onError, customDb = db) {
  const baseRef = collection(customDb, 'budgetProposals')
  const q =
    wardId && wardId !== 'ALL'
      ? query(baseRef, where('wardId', '==', wardId))
      : query(baseRef, orderBy('votesCount', 'desc'))

  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
      list.sort((a, b) => (Number(b.votesCount) || 0) - (Number(a.votesCount) || 0))
      onData(list)
    },
    onError
  )
}

export async function createBudgetProposal(
  {
    wardId = 'WARD-01',
    title,
    description = '',
    estimatedCost = 0,
    category = 'Infrastructure',
    cycleId = null,
    cycleEndDate,
    actorUid = null,
  },
  customDb = db
) {
  if (!String(title || '').trim()) throw new Error('Proposal title is required')
  const now = new Date()
  const resolvedCycleId = cycleId || `${now.getFullYear()}-Q${Math.floor(now.getMonth() / 3) + 1}`
  const endDateIso = cycleEndDate
    ? new Date(cycleEndDate).toISOString()
    : new Date(now.getTime() + 30 * 86_400_000).toISOString()

  const payload = {
    wardId,
    title: String(title).trim(),
    description: String(description || '').trim(),
    estimatedCost: Math.max(0, Number(estimatedCost) || 0),
    category: String(category || 'Infrastructure').trim(),
    votesCount: 0,
    voterUids: [],
    cycleId: resolvedCycleId,
    cycleEndDate: endDateIso,
    createdBy: actorUid || null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }

  const ref = await addDoc(collection(customDb, 'budgetProposals'), payload)
  return { id: ref.id, ...payload }
}

/**
 * Casts 1 vote per cycle for a verified ward resident using an atomic Firestore transaction.
 */
export async function castWardProposalVote(
  { proposalId, uid, userWardId = null },
  customDb = db
) {
  if (!proposalId || !uid) throw new Error('proposalId and uid are required')

  const proposalRef = doc(customDb, 'budgetProposals', proposalId)
  const voteReceiptRef = doc(customDb, 'budgetProposals', proposalId, 'votes', uid)

  return runTransaction(customDb, async (transaction) => {
    const proposalSnap = await transaction.get(proposalRef)
    if (!proposalSnap.exists()) {
      throw new Error('Budget proposal not found')
    }

    const proposal = proposalSnap.data() || {}
    const wardId = proposal.wardId || 'WARD-01'
    const cycleId = proposal.cycleId || 'current'

    if (userWardId && String(userWardId).toUpperCase() !== String(wardId).toUpperCase()) {
      throw new Error(`Only verified residents of ${wardId} can vote on this proposal.`)
    }

    if (proposal.cycleEndDate && new Date(proposal.cycleEndDate).getTime() < Date.now()) {
      throw new Error('Voting cycle for this proposal has ended.')
    }

    const cycleLockRef = doc(customDb, 'budgetCycleVotes', `${cycleId}_${wardId}_${uid}`)
    const [voteReceiptSnap, cycleLockSnap] = await Promise.all([
      transaction.get(voteReceiptRef),
      transaction.get(cycleLockRef),
    ])

    const existingVoters = Array.isArray(proposal.voterUids) ? proposal.voterUids : []
    if (voteReceiptSnap.exists() || cycleLockSnap.exists() || existingVoters.includes(uid)) {
      throw new Error('You have already cast your 1 vote for this ward budget cycle.')
    }

    const nextVoters = [...existingVoters, uid]
    const nextCount = Math.max((Number(proposal.votesCount) || 0) + 1, nextVoters.length)

    transaction.set(voteReceiptRef, {
      uid,
      wardId,
      cycleId,
      votedAt: serverTimestamp(),
    })

    transaction.set(cycleLockRef, {
      uid,
      wardId,
      cycleId,
      proposalId,
      votedAt: serverTimestamp(),
    })

    transaction.update(proposalRef, {
      votesCount: nextCount,
      voterUids: nextVoters,
      updatedAt: serverTimestamp(),
    })

    return { success: true, votesCount: nextCount }
  })
}
