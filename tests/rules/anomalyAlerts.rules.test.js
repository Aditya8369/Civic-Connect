import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing'
import {
  collection, deleteDoc, doc, getDoc, getDocs, limit, orderBy, query, setDoc, updateDoc, where,
} from 'firebase/firestore'
import { FIRESTORE_MATRIX, PRINCIPALS } from './authorizationMatrix.js'

const RULES = readFileSync(fileURLToPath(new URL('../../firestore.rules', import.meta.url)), 'utf8')
const [host, port] = (process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080').split(':')

const ALERTS = 'anomalyAlerts'
const ALERT = { wardId: 'WARD-01', category: 'Water Leakage', targetDate: '2026-03-29', severity: 'HIGH', status: 'new' }
const { operations } = FIRESTORE_MATRIX.find(({ id }) => id === 'anomalyAlerts-server-written')

let testEnv

function dbFor(principal) {
  const context = principal === 'unauthenticated'
    ? testEnv.unauthenticatedContext()
    : testEnv.authenticatedContext(`${principal}-1`, { role: principal })
  return context.firestore()
}

const check = (allowed, operation) => (allowed ? assertSucceeds(operation) : assertFails(operation))

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: 'demo-civic-connect',
    firestore: { host, port: Number(port), rules: RULES },
  })
})

afterAll(async () => {
  if (testEnv) await testEnv.cleanup()
})

beforeEach(async () => {
  await testEnv.clearFirestore()
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore()
    await setDoc(doc(db, ALERTS, 'alert-1'), ALERT)
    // Accounts without a role claim fall back to this document.
    await setDoc(doc(db, 'users', 'legacy-admin'), { role: 'admin' })
    await setDoc(doc(db, 'users', 'legacy-citizen'), { role: 'citizen' })
    // The signed claim must win over a conflicting profile role.
    await setDoc(doc(db, 'users', 'citizen-1'), { role: 'admin' })
  })
})

describe('anomalyAlerts rules', () => {
  it('covers every principal in the authorization matrix', () => {
    expect(Object.keys(operations)).toEqual([...PRINCIPALS])
  })

  describe.each(PRINCIPALS)('%s', (principal) => {
    const expected = operations[principal]

    it('gets and lists alerts only if permitted', async () => {
      const db = dbFor(principal)
      await check(expected.read, getDoc(doc(db, ALERTS, 'alert-1')))
      await check(expected.read, getDocs(collection(db, ALERTS)))
      await check(expected.read, getDocs(
        query(collection(db, ALERTS), where('status', '==', 'new'), orderBy('targetDate', 'desc'), limit(10))
      ))
    })

    it('cannot forge, review, rewrite or delete an alert', async () => {
      const db = dbFor(principal)
      await check(expected.create, setDoc(doc(db, ALERTS, 'forged'), ALERT))
      await check(expected.update, updateDoc(doc(db, ALERTS, 'alert-1'), { status: 'dismissed' }))
      await check(expected.update, setDoc(doc(db, ALERTS, 'alert-1'), { ...ALERT, observedCount: 0 }))
      await check(expected.delete, deleteDoc(doc(db, ALERTS, 'alert-1')))
    })
  })

  it('uses the profile role only for accounts without a role claim', async () => {
    const read = (uid) => getDoc(doc(testEnv.authenticatedContext(uid).firestore(), ALERTS, 'alert-1'))
    await assertSucceeds(read('legacy-admin'))
    await assertFails(read('legacy-citizen'))
  })
})
