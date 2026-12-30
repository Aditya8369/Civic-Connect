import { Timestamp, type Firestore } from 'firebase-admin/firestore'

export type Data = Record<string, unknown>
interface Doc { id: string; data: () => Data }
interface QueryLog { limit: number; returned: number; fields: string[] }

/**
 * An in-memory stand-in for the Firestore queries used here. Like Firestore, a
 * range filter on a Timestamp ignores documents holding any other type.
 */
export function fakeFirestore(documents: Data[], failure?: Error) {
  const log: QueryLog[] = []
  const all: Doc[] = documents.map((data, index) => ({ id: String(index).padStart(6, '0'), data: () => data }))
  const millis = (doc: Doc) => (doc.data().createdAt as Timestamp).toMillis()

  function query(docs: Doc[], fields: string[] = [], max = Infinity) {
    return {
      where(field: string, operator: string, bound: Timestamp) {
        if (field !== 'createdAt') throw new Error(`Unexpected filter on ${field}`)
        const matches = (ms: number) => operator === '>=' ? ms >= bound.toMillis() : ms < bound.toMillis()
        return query(docs.filter(doc => doc.data().createdAt instanceof Timestamp && matches(millis(doc))), fields, max)
      },
      orderBy(_field: string, direction: string) {
        const sign = direction === 'desc' ? -1 : 1
        return query([...docs].sort((a, b) => sign * (millis(a) - millis(b) || a.id.localeCompare(b.id))), fields, max)
      },
      select: (...selected: string[]) => query(docs, selected, max),
      startAfter: (cursor: Doc) => query(docs.slice(docs.findIndex(doc => doc.id === cursor.id) + 1), fields, max),
      limit: (count: number) => query(docs, fields, count),
      async get() {
        if (failure) throw failure
        const page = docs.slice(0, max)
        log.push({ limit: max, returned: page.length, fields })
        return {
          docs: page.map(doc => ({
            id: doc.id,
            data: () => Object.fromEntries(Object.entries(doc.data()).filter(([key]) => fields.includes(key))),
          })),
        }
      },
    }
  }

  const db = {
    collection(name: string) {
      if (name !== 'issues') throw new Error(`Unexpected collection ${name}`)
      return query(all)
    },
  }
  return { db: db as unknown as Firestore, log }
}

/** The current time in tests; complaint ages are relative to it. */
export const NOW = new Date('2026-03-30T06:00:00Z')
const DAY_MS = 86_400_000

/** `count` complaints at the same instant, `daysAgo` days before NOW. */
export function complaints(daysAgo: number, count: number, overrides: Data = {}): Data[] {
  return Array.from({ length: count }, () => ({
    createdAt: Timestamp.fromMillis(NOW.getTime() - daysAgo * DAY_MS),
    category: 'Water Leakage',
    wardId: 'WARD-01',
    wardName: 'Central',
    description: 'private text',
    ...overrides,
  }))
}
