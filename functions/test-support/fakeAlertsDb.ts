import type { Firestore } from 'firebase-admin/firestore'
import type { Data } from './fakeFirestore.js'

interface Entry { data: Data; version: number }
interface Ref { id: string }
type Write = (staged: Map<string, Entry>) => void

/**
 * An in-memory stand-in for the alert collection.
 *
 * Transactions follow Firestore's contract: reads come before writes, writes
 * apply together, and a transaction is retried if something it read has changed.
 */
export function fakeAlertsDb() {
  let documents = new Map<string, Entry>()
  const stats = { attempts: 0, commits: 0 }
  const queries: string[] = []
  let failNextCommit: Error | null = null

  const versionOf = (id: string) => documents.get(id)?.version ?? 0
  const snapshotOf = (ref: Ref) => {
    const entry = documents.get(ref.id)
    return { id: ref.id, ref, exists: entry !== undefined, data: () => entry && { ...entry.data } }
  }

  function query(filters: [string, string, unknown][] = [], sort: string | null = null, max = Infinity) {
    const run = () => {
      queries.push([...filters.map(([field, operator]) => `${field} ${operator}`), sort && `sort ${sort}`].filter(Boolean).join(', '))
      const found = [...documents.entries()].filter(([, { data }]) => filters.every(([field, operator, value]) =>
        operator === 'in' ? (value as unknown[]).includes(data[field]) : data[field] === value))
      if (sort) found.sort(([, a], [, b]) => String(b.data[sort]).localeCompare(String(a.data[sort])))
      return found.slice(0, max).map(([id]) => snapshotOf({ id }))
    }
    return {
      doc: (id: string): Ref => ({ id }),
      where: (field: string, operator: string, value: unknown) => query([...filters, [field, operator, value]], sort, max),
      orderBy(field: string, direction: string) {
        if (direction !== 'desc') throw new Error('Only descending order is supported')
        return query(filters, field, max)
      },
      limit: (count: number) => query(filters, sort, count),
      get: async () => ({ docs: run() }),
      count: () => ({ get: async () => ({ data: () => ({ count: run().length }) }) }),
    }
  }

  async function runTransaction<T>(body: (transaction: unknown) => Promise<T>): Promise<T> {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      stats.attempts += 1
      const reads = new Map<string, number>()
      const writes: Write[] = []
      const read = (ref: Ref) => {
        if (writes.length) throw new Error('Firestore transactions require all reads before writes')
        reads.set(ref.id, versionOf(ref.id))
        return snapshotOf(ref)
      }
      const result = await body({
        get: async (ref: Ref) => read(ref),
        getAll: async (...refs: Ref[]) => refs.map(read),
        create: (ref: Ref, data: Data) => writes.push(staged => {
          if (staged.has(ref.id)) throw new Error('ALREADY_EXISTS')
          staged.set(ref.id, { data: { ...data }, version: 1 })
        }),
        update: (ref: Ref, data: Data) => writes.push(staged => {
          const entry = staged.get(ref.id)
          if (!entry) throw new Error('NOT_FOUND')
          staged.set(ref.id, { data: { ...entry.data, ...data }, version: entry.version + 1 })
        }),
      })
      if (failNextCommit) {
        const failure = failNextCommit
        failNextCommit = null
        throw failure
      }
      if ([...reads].some(([id, version]) => versionOf(id) !== version)) continue
      const staged = new Map(documents)
      writes.forEach(write => write(staged))
      documents = staged
      stats.commits += 1
      return result
    }
    throw new Error('Transaction contention')
  }

  const db = {
    collection(name: string) {
      if (name !== 'anomalyAlerts') throw new Error(`Unexpected collection ${name}`)
      return query()
    },
    runTransaction,
  }
  return {
    db: db as unknown as Firestore,
    stats,
    queries,
    stored: (id: string) => documents.get(id)?.data,
    size: () => documents.size,
    failNextCommit: (error: Error) => { failNextCommit = error },
  }
}
