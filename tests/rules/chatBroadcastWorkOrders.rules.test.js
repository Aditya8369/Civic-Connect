import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing'
import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore'

// Runs the real app functions, so a write the rules do not allow fails here.
const client = vi.hoisted(() => ({ db: null }))
vi.mock('../../src/firebase/services', () => ({
  get db() {
    return client.db
  },
}))

import { verifyAuditChain } from '../../src/firebase/complaintEvents'
import {
  deactivateEmergencyBroadcast,
  listenToActiveEmergencyBroadcast,
  publishEmergencyBroadcast,
} from '../../src/firebase/emergencyBroadcasts'
import { generateMaintenanceWorkOrder } from '../../src/firebase/preventiveMaintenance'
import {
  markResolutionMessagesAsRead,
  sendResolutionMessage,
  subscribeToResolutionChat,
} from '../../src/firebase/resolutionChat'
import { respondToShiftHandover } from '../../src/firebase/shiftHandovers'
import {
  completeWorkOrderBatch,
  createWorkOrder,
  subscribeOfficerWorkOrders,
  subscribeWorkOrderById,
  subscribeWorkOrders,
  updateWorkOrderFieldStatus,
} from '../../src/firebase/workOrders'
import { isPointInBroadcastGeofence } from '../../src/utils/geo'
import { getNormalizedWards } from '../../src/utils/wardBoundaries'
import { MAX_WORK_ORDER_TICKETS } from '../../src/utils/workOrderClustering'

const RULES = readFileSync(
  fileURLToPath(new URL('../../firestore.rules', import.meta.url)),
  'utf8'
)
const [host, port] = (process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080').split(':')

const ISSUE = 'issue-1'
const ADMIN = { uid: 'admin-1', role: 'admin' }
const OFFICER = { uid: 'officer-1', role: 'officer' }
const OTHER_OFFICER = { uid: 'officer-2', role: 'officer' }
const CITIZEN = { uid: 'citizen-1', role: 'citizen' }
const STRANGER = { uid: 'citizen-2', role: 'citizen' }

let testEnv

const asUser = ({ uid, role }) => testEnv.authenticatedContext(uid, { role }).firestore()
const signIn = (user) => {
  client.db = asUser(user)
}

async function asServer(action) {
  let result
  await testEnv.withSecurityRulesDisabled(async (context) => {
    result = await action(context.firestore())
  })
  return result
}
const read = (...path) => asServer(async (db) => (await getDoc(doc(db, ...path))).data())
const readAll = (...path) =>
  asServer(async (db) => (await getDocs(collection(db, ...path))).docs.map((d) => d.data()))

/** Resolves with the first value of an app subscription, or rejects with its error. */
const first = (subscribe) =>
  new Promise((resolve, reject) => {
    let stop = null
    const settle = (finish) => (value) => {
      finish(value)
      queueMicrotask(() => stop?.())
    }
    stop = subscribe(settle(resolve), settle(reject))
  })

const seedIssue = (id, issue = {}) =>
  asServer((db) =>
    setDoc(doc(db, 'issues', id), {
      complaintId: `CMP-2026-${id}`,
      title: 'Broken streetlight',
      description: 'Dark at night',
      category: 'Streetlight Issues',
      department: '',
      reportedBy: CITIZEN.uid,
      status: 'Pending',
      ...issue,
    })
  )

const seedOfficer = (id, officer = {}) =>
  asServer((db) =>
    setDoc(doc(db, 'officers', id), {
      name: 'Officer One',
      department: 'Electricity',
      active: true,
      activeComplaints: 0,
      activeCount: 0,
      ...officer,
    })
  )

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: 'demo-chat-broadcast-work-orders',
    firestore: { rules: RULES, host, port: Number(port) },
  })
})
beforeEach(() => testEnv.clearFirestore())
afterAll(() => testEnv?.cleanup())

describe('Resolution chat against the Firestore rules (Issue #655)', () => {
  const send = (user, senderRole = user.role, content = 'Please check the pole') =>
    sendResolutionMessage({
      issueId: ISSUE,
      senderId: user.uid,
      senderRole,
      senderName: 'Someone',
      content,
    })
  const readChat = () =>
    first((resolve, reject) => subscribeToResolutionChat(ISSUE, resolve, reject, client.db))

  beforeEach(() => seedIssue(ISSUE, { assignedOfficerId: OFFICER.uid, status: 'In Progress' }))

  it.each([
    ['reporter', CITIZEN, 'citizen', OFFICER],
    ['assigned officer', OFFICER, 'officer', CITIZEN],
    // The chat drawer sends admin messages with the officer role.
    ['admin', ADMIN, 'officer', CITIZEN],
  ])('%s sends a message the other side can read', async (_name, sender, role, reader) => {
    signIn(sender)
    const { id } = await send(sender, role)

    signIn(reader)
    const [message] = await readChat()
    expect(message.decryptedContent).toBe('Please check the pole')
    await markResolutionMessagesAsRead(ISSUE, [id], reader.uid, client.db)
    expect((await read('issues', ISSUE, 'messages', id)).readBy).toEqual([sender.uid, reader.uid])
  })

  it.each([
    ['another citizen', STRANGER],
    ['an unassigned officer', OTHER_OFFICER],
  ])('denies %s', async (_name, user) => {
    signIn(user)
    await assertFails(send(user))
    await assertFails(readChat())
  })

  it('still reads old plain text messages next to encrypted ones', async () => {
    await asServer((db) =>
      setDoc(doc(db, 'issues', ISSUE, 'messages', 'old'), {
        senderId: CITIZEN.uid,
        senderRole: 'citizen',
        senderName: 'Someone',
        content: 'Sent before encryption',
        readBy: [CITIZEN.uid],
        createdAt: Timestamp.fromMillis(1),
      })
    )
    signIn(CITIZEN)
    await send(CITIZEN)
    expect((await readChat()).map((m) => m.decryptedContent)).toEqual([
      'Sent before encryption',
      'Please check the pole',
    ])
  })

  it('accepts 5000 characters in any script and denies more', async () => {
    signIn(CITIZEN)
    await send(CITIZEN, 'citizen', 'अ'.repeat(5000))
    await assertFails(send(CITIZEN, 'citizen', 'अ'.repeat(5001)))
  })

  describe('forged encrypted content', () => {
    const envelope = {
      ciphertext: 'A'.repeat(40),
      iv: 'A'.repeat(16),
      algorithm: 'AES-256-GCM',
      encrypted: true,
      piiRedacted: false,
      keyEpoch: 1,
      version: 2,
    }
    const write = (content) =>
      setDoc(doc(asUser(CITIZEN), 'issues', ISSUE, 'messages', 'm1'), {
        senderId: CITIZEN.uid,
        senderRole: 'citizen',
        senderName: 'Someone',
        content,
        quickActionType: null,
        readBy: [CITIZEN.uid],
        createdAt: serverTimestamp(),
      })

    it('accepts the untampered write used as the baseline', async () => {
      await assertSucceeds(write(envelope))
    })

    it.each([
      ['an extra field', { plaintext: 'leak' }],
      ['a short ciphertext', { ciphertext: 'A'.repeat(20) }],
      ['a ciphertext that is not base64', { ciphertext: '<script>'.repeat(5) }],
      ['a ciphertext that is not a string', { ciphertext: 42 }],
      ['a wrong iv', { iv: 'short' }],
      ['another algorithm', { algorithm: 'XOR' }],
      ['an unencrypted flag', { encrypted: false }],
      ['a wrong redaction flag', { piiRedacted: 'no' }],
      ['a wrong key epoch', { keyEpoch: 0 }],
      ['the old version', { version: 1 }],
    ])('denies %s', async (_name, change) => {
      await assertFails(write({ ...envelope, ...change }))
    })

    it.each(Object.keys(envelope))('denies a missing %s', async (field) => {
      const { [field]: _removed, ...rest } = envelope
      await assertFails(write(rest))
    })
  })
})

describe('Emergency broadcasts against the Firestore rules (Issue #655)', () => {
  const inside = { lat: 28.615, lng: 77.21 }
  const outside = { lat: 28.9, lng: 77.9 }
  const ward = getNormalizedWards()[0]
  const wardCenter = { lat: ward.center[0], lng: ward.center[1] }
  const base = { title: 'Gas leak', message: 'Stay away', severity: 'emergency' }
  const targets = {
    citywide: {},
    ward: {
      targetType: 'ward',
      targetWard: { wardId: ward.wardId, wardName: ward.wardName, zoneName: ward.zoneName },
      targetPolygon: ward.positions,
      targetCenter: wardCenter,
    },
    radius: { targetType: 'radius', targetCenter: inside, targetRadius: 1000 },
    polygon: {
      targetType: 'polygon',
      targetPolygon: [[28.61, 77.2], [28.62, 77.2], [28.62, 77.22], [28.61, 77.22]],
    },
  }
  const publish = (user, input) => {
    signIn(user)
    return publishEmergencyBroadcast({ ...base, ...input }, { actorUid: user.uid, firestore: client.db })
  }
  const readActive = (user) =>
    first((resolve, reject) =>
      listenToActiveEmergencyBroadcast(resolve, { onError: reject, firestore: asUser(user) })
    )

  it.each([
    ['citywide', inside],
    ['ward', wardCenter],
    ['radius', inside],
    ['polygon', inside],
  ])('admin publishes a %s broadcast that citizens can read', async (type, target) => {
    const id = await publish(ADMIN, targets[type])
    const broadcast = await readActive(CITIZEN)
    expect(broadcast).toMatchObject({ id, ...base, targetType: type })
    expect(isPointInBroadcastGeofence(target, broadcast)).toBe(true)
    expect(isPointInBroadcastGeofence(outside, broadcast)).toBe(type === 'citywide')
  })

  it('replaces the active broadcast, and an admin can end it', async () => {
    const oldId = await publish(ADMIN, { severity: 'info' })
    const id = await publish(ADMIN, { expiresAt: Date.now() + 3600000 })
    expect((await read('broadcasts', oldId)).active).toBe(false)
    expect((await read('broadcasts', id)).expiresAt).toBeInstanceOf(Timestamp)

    await assertFails(deactivateEmergencyBroadcast(id, { firestore: asUser(CITIZEN) }))
    await deactivateEmergencyBroadcast(id, { actorUid: ADMIN.uid, firestore: asUser(ADMIN) })
    expect(await readActive(CITIZEN)).toBeNull()
  })

  it.each([
    ['citizen', CITIZEN],
    ['officer', OFFICER],
  ])('denies publishing by a %s', async (_name, user) => {
    for (const input of Object.values(targets)) await assertFails(publish(user, input))
  })

  it('still reads broadcasts saved before targeting existed', async () => {
    await asServer((db) =>
      setDoc(doc(db, 'broadcasts', 'old'), { ...base, severity: 'critical', active: true, createdAt: Timestamp.now() })
    )
    expect(await readActive(CITIZEN)).toMatchObject({ id: 'old', targetType: 'citywide' })
  })

  it('confirms Firestore itself cannot store a list of lists', async () => {
    await expect(
      asServer((db) => setDoc(doc(db, 'broadcasts', 'nested'), { targetPolygon: ward.positions }))
    ).rejects.toThrow(/nested arrays/i)
  })

  describe('forged data', () => {
    const point = { lat: 28.6, lng: 77.2 }
    const valid = {
      citywide: { targetType: 'citywide' },
      ward: { ...targets.ward, targetPolygon: [point, point, point] },
      radius: targets.radius,
      polygon: { targetType: 'polygon', targetPolygon: [point, point, point], targetCenter: point },
    }
    // A change set to undefined removes the field.
    const write = (type, change = {}) => {
      const data = {
        ...base,
        active: true,
        createdAt: serverTimestamp(),
        createdBy: ADMIN.uid,
        geohash: 'ttnfucj',
        geohashes: ['ttnf', 'ttnfu', 'ttnfuc', 'ttnfucj'],
        ...valid[type],
        ...change,
      }
      const entries = Object.entries(data).filter(([, value]) => value !== undefined)
      return setDoc(doc(asUser(ADMIN), 'broadcasts', 'b1'), Object.fromEntries(entries))
    }

    it.each(Object.keys(valid))('accepts the untampered %s write used as the baseline', async (type) => {
      await assertSucceeds(write(type))
    })

    it.each([
      ['an unknown target type', 'citywide', { targetType: 'planet' }],
      ['an unknown field', 'citywide', { sendSms: true }],
      ['a citywide broadcast with a radius', 'citywide', { targetRadius: 1000 }],
      ['a citywide broadcast with a center', 'citywide', { targetCenter: point }],
      ['a citywide broadcast with a ward', 'citywide', { targetWard: targets.ward.targetWard }],
      ['a citywide broadcast with a polygon', 'citywide', { targetPolygon: [point, point, point] }],
      ['a ward without an id', 'ward', { targetWard: { wardId: '', wardName: '', zoneName: '' } }],
      ['a ward with extra data', 'ward', { targetWard: { ...targets.ward.targetWard, admin: true } }],
      ['a ward with a long name', 'ward', { targetWard: { ...targets.ward.targetWard, wardName: 'x'.repeat(101) } }],
      ['a ward with a long zone', 'ward', { targetWard: { ...targets.ward.targetWard, zoneName: 'x'.repeat(101) } }],
      ['a ward with a two point polygon', 'ward', { targetPolygon: [point, point] }],
      ['a radius that is too small', 'radius', { targetRadius: 1 }],
      ['a radius that is too large', 'radius', { targetRadius: 50001 }],
      ['a center outside the world', 'radius', { targetCenter: { lat: 91, lng: 0 } }],
      ['a center past the date line', 'radius', { targetCenter: { lat: 0, lng: 181 } }],
      ['a center with extra data', 'radius', { targetCenter: { ...point, note: 'x' } }],
      ['a radius without a center', 'radius', { targetCenter: undefined }],
      ['a radius with a polygon', 'radius', { targetPolygon: [point, point, point] }],
      ['a polygon type without its polygon', 'polygon', { targetPolygon: undefined }],
      ['a two point polygon', 'polygon', { targetPolygon: [point, point] }],
      ['a huge polygon', 'polygon', { targetPolygon: Array(501).fill(point) }],
      ['a polygon that is not a list', 'polygon', { targetPolygon: 'everywhere' }],
      ['a wrong geohash', 'citywide', { geohash: 'not-a-hash' }],
      ['too many geohashes', 'citywide', { geohashes: Array(5).fill('ttnf') }],
      ['geohashes that are not a list', 'citywide', { geohashes: 'ttnf' }],
      ['an expiry in the past', 'citywide', { expiresAt: Timestamp.fromMillis(1) }],
      ['an expiry that is not a time', 'citywide', { expiresAt: 'tomorrow' }],
      ['another author', 'citywide', { createdBy: 'admin-2' }],
    ])('denies %s', async (_name, type, change) => {
      await assertFails(write(type, change))
    })
  })
})

describe('Work orders against the Firestore rules (Issue #655)', () => {
  const TICKETS = ['issue-1', 'issue-2']
  const PROOF = {
    downloadUrl: 'https://storage.test/proof.jpg',
    path: 'complaint-resolution-proof/issue-1/proof.jpg',
  }
  const stop = (issueId, order) => ({ issueId, order, title: 'Broken streetlight', status: 'Pending', checked: false })
  const order = (ticketIds = TICKETS) => ({
    wardId: 'WARD-01',
    department: 'Street Lighting & Electrical',
    ticketIds,
    stops: ticketIds.map((id, index) => stop(id, index + 1)),
  })
  const create = (user, input = {}) => {
    signIn(user)
    return createWorkOrder({ ...order(), ...input }, user.uid, client.db)
  }
  const dispatch = (input = {}) => create(ADMIN, { assignedCrewId: OFFICER.uid, assignedCrewName: 'Officer One', ...input })
  const complete = (user, workOrder, ticketIds = workOrder.ticketIds) => {
    signIn(user)
    return completeWorkOrderBatch({
      workOrderId: workOrder.id,
      ticketIds,
      officerUser: user,
      resolutionNotes: 'Replaced the lamps',
      resolutionProof: PROOF,
      workOrderStops: workOrder.stops,
    }, client.db)
  }
  const listAll = (user) => first((resolve, reject) => subscribeWorkOrders(resolve, reject, asUser(user)))
  const listOwn = (user, crewId = user.uid) =>
    first((resolve, reject) => subscribeOfficerWorkOrders(crewId, resolve, reject, asUser(user)))
  const open = (user, id) =>
    first((resolve, reject) => subscribeWorkOrderById(id, resolve, reject, asUser(user)))
  const notices = (user, field, value) =>
    getDocs(query(collection(asUser(user), 'notifications'), where(field, '==', value)))
  const expectVerifiedChain = async (id, length) => {
    const events = (await readAll('issues', id, 'events')).sort((a, b) => a.sequence - b.sequence)
    expect(await verifyAuditChain(events, await read('issues', id))).toMatchObject({
      status: 'verified',
      verifiedCount: length,
    })
  }

  beforeEach(async () => {
    await Promise.all([...TICKETS.map((id) => seedIssue(id)), seedOfficer(OFFICER.uid), seedOfficer(OTHER_OFFICER.uid)])
  })

  it('admin creates a draft and lists it', async () => {
    const { id } = await create(ADMIN)
    expect(await listAll(ADMIN)).toMatchObject([{ id, status: 'Draft' }])
    expect((await read('issues', ISSUE)).status).toBe('Pending')
  })

  it('admin dispatches tickets to an officer', async () => {
    const { id } = await dispatch()
    expect(await listOwn(OFFICER)).toMatchObject([{ id, status: 'Dispatched' }])
    for (const ticket of TICKETS) {
      expect(await read('issues', ticket)).toMatchObject({
        status: 'In Progress',
        assignedOfficerUid: OFFICER.uid,
        assignedWorker: { officerId: OFFICER.uid },
        // The officer rules compare this with the officer's own department.
        department: 'Electricity',
        workOrderId: id,
        workloadReleased: false,
      })
      await expectVerifiedChain(ticket, 1)
    }
    expect(await read('officers', OFFICER.uid)).toMatchObject({ activeComplaints: 2, activeCount: 2 })
    expect((await notices(OFFICER, 'recipientUid', OFFICER.uid)).size).toBe(1)
    expect((await notices(CITIZEN, 'recipientUid', CITIZEN.uid)).size).toBe(2)
  })

  it('moves the workload of reopened tickets without counting any twice', async () => {
    const reopened = { status: 'Reopened', department: 'Electricity', workloadReleased: false }
    await seedIssue('issue-1', { ...reopened, assignedOfficerId: OTHER_OFFICER.uid, assignedWorker: { officerId: OTHER_OFFICER.uid } })
    await seedIssue('issue-2', { ...reopened, assignedOfficerId: OFFICER.uid })
    await seedOfficer(OFFICER.uid, { activeComplaints: 1, activeCount: 1 })
    await seedOfficer(OTHER_OFFICER.uid, { activeComplaints: 1, activeCount: 1 })

    await dispatch()
    expect((await read('officers', OFFICER.uid)).activeComplaints).toBe(2)
    expect((await read('officers', OTHER_OFFICER.uid)).activeComplaints).toBe(0)
    // The previous officer must lose access to the ticket.
    await assertFails(getDoc(doc(asUser(OTHER_OFFICER), 'issues', 'issue-1')))
  })

  it.each([
    ['a missing officer', 'officer-9', {}],
    ['an inactive officer', OFFICER.uid, { active: false }],
    ['an officer without a department', OFFICER.uid, { department: '' }],
    ['an officer from another ward', OFFICER.uid, { wardId: 'WARD-02' }],
  ])('refuses to dispatch to %s, who could not work on the tickets', async (_name, crewId, officer) => {
    await seedOfficer(OFFICER.uid, officer)
    await expect(dispatch({ assignedCrewId: crewId })).rejects.toThrow(/dispatch|officer/i)
    expect(await readAll('workOrders')).toEqual([])
    expect((await read('issues', ISSUE)).status).toBe('Pending')
  })

  it('assigned officer updates progress and completes the order through verification', async () => {
    const { id } = await dispatch()
    signIn(OFFICER)
    for (const fieldProgressStatus of ['En Route', 'On-Site', 'Work In Progress']) {
      await updateWorkOrderFieldStatus(id, { fieldProgressStatus }, client.db)
    }
    const checked = [{ ...stop('issue-1', 1), checked: true }, stop('issue-2', 2)]
    await updateWorkOrderFieldStatus(id, { stops: checked }, client.db)

    const workOrder = await open(OFFICER, id)
    expect(workOrder).toMatchObject({ status: 'In Progress', fieldProgressStatus: 'Work In Progress' })
    expect(await complete(OFFICER, workOrder)).toMatchObject({ success: true, submittedCount: 2 })

    expect(await read('workOrders', id)).toMatchObject({
      status: 'Completed',
      completedBy: OFFICER.uid,
      stops: [{ status: 'Pending Verification' }, { status: 'Pending Verification' }],
    })
    for (const ticket of TICKETS) {
      expect(await read('issues', ticket)).toMatchObject({ status: 'Pending Verification', workloadReleased: true })
      await expectVerifiedChain(ticket, 2)
    }
    expect((await read('officers', OFFICER.uid)).activeComplaints).toBe(0)
    expect((await notices(ADMIN, 'recipientRole', 'admin')).size).toBe(1)
  })

  it('handles the largest order for accounts whose role is only in their profile', async () => {
    const tickets = Array.from({ length: MAX_WORK_ORDER_TICKETS + 1 }, (_, index) => `large-${index}`)
    await Promise.all(tickets.map((id) => seedIssue(id)))
    await expect(dispatch(order(tickets))).rejects.toThrow(/at most 9/)

    const withoutClaim = async ({ uid, role }) => {
      await asServer((db) => setDoc(doc(db, 'users', uid), { role }))
      client.db = testEnv.authenticatedContext(uid).firestore()
      return client.db
    }
    const workOrder = await createWorkOrder(
      { ...order(tickets.slice(1)), assignedCrewId: OFFICER.uid },
      ADMIN.uid,
      await withoutClaim(ADMIN)
    )
    const result = await completeWorkOrderBatch({
      workOrderId: workOrder.id,
      ticketIds: workOrder.ticketIds,
      officerUser: OFFICER,
      resolutionProof: PROOF,
      workOrderStops: workOrder.stops,
    }, await withoutClaim(OFFICER))
    expect(result.submittedCount).toBe(MAX_WORK_ORDER_TICKETS)
    expect((await read('officers', OFFICER.uid)).activeComplaints).toBe(0)
  })

  it('keeps the order open when a ticket fails, and finishes it on retry', async () => {
    const workOrder = await dispatch()
    await asServer((db) => updateDoc(doc(db, 'issues', 'issue-2'), { status: 'Pending' }))
    await expect(complete(OFFICER, workOrder)).rejects.toThrow(/issue-2|1 of 2/)

    const saved = await open(OFFICER, workOrder.id)
    expect(saved.status).toBe('Dispatched')
    expect(saved.stops.map((s) => s.status)).toEqual(['Pending Verification', 'Pending'])

    await asServer((db) => updateDoc(doc(db, 'issues', 'issue-2'), { status: 'In Progress' }))
    await complete(OFFICER, saved, ['issue-2'])
    expect((await read('workOrders', workOrder.id)).status).toBe('Completed')
    expect((await read('officers', OFFICER.uid)).activeComplaints).toBe(0)
  })

  it('closes an order on retry when its tickets were already submitted', async () => {
    const workOrder = await dispatch()
    await complete(OFFICER, workOrder)
    await asServer((db) => updateDoc(doc(db, 'workOrders', workOrder.id), { status: 'In Progress' }))
    expect(await complete(OFFICER, workOrder)).toMatchObject({ submittedCount: 2 })
    await expectVerifiedChain('issue-1', 2)
  })

  it('denies other officers and citizens', async () => {
    const workOrder = await dispatch()
    for (const user of [OTHER_OFFICER, CITIZEN]) {
      await assertFails(create(user))
      await assertFails(listAll(user))
      await assertFails(listOwn(user, OFFICER.uid))
      await assertFails(open(user, workOrder.id))
      await assertFails(
        updateWorkOrderFieldStatus(workOrder.id, { fieldProgressStatus: 'On-Site' }, asUser(user))
      )
      await expect(complete(user, workOrder)).rejects.toThrow()
    }
    // A citizen whose uid was saved as the crew is still not an officer.
    await asServer((db) => updateDoc(doc(db, 'workOrders', workOrder.id), { assignedCrewId: CITIZEN.uid }))
    await assertFails(open(CITIZEN, workOrder.id))
    await assertFails(updateWorkOrderFieldStatus(workOrder.id, { fieldProgressStatus: 'On-Site' }, asUser(CITIZEN)))
    // An officer may not create or list work orders beyond their own.
    await assertFails(create(OFFICER))
    await assertFails(listAll(OFFICER))
    expect((await read('issues', ISSUE)).status).toBe('In Progress')
  })

  it('lets an admin create a maintenance draft and hand an order to another officer', async () => {
    signIn(ADMIN)
    await asServer((db) => setDoc(doc(db, 'maintenanceSchedules', 's1'), { assetId: 'a1' }))
    await generateMaintenanceWorkOrder({ id: 's1', assetId: 'a1', nextDueDate: '2026-12-30' }, ADMIN.uid, client.db)

    const { id } = await dispatch()
    await asServer((db) =>
      setDoc(doc(db, 'shiftHandovers', 'h1'), {
        status: 'pending',
        workOrderIds: [id],
        outgoingOfficerId: OFFICER.uid,
        receivingOfficerId: OTHER_OFFICER.uid,
        receivingOfficerName: 'Officer Two',
      })
    )
    await respondToShiftHandover('h1', 'accepted', { actorUid: ADMIN.uid }, client.db)
    expect(await listOwn(OTHER_OFFICER)).toMatchObject([{ id }])
    expect(await listOwn(OFFICER)).toEqual([])
  })

  describe('forged writes', () => {
    let id
    const update = (user, changes) =>
      updateDoc(doc(asUser(user), 'workOrders', id), { updatedAt: serverTimestamp(), ...changes })
    const completion = () => ({
      status: 'Completed',
      fieldProgressStatus: 'Completed',
      resolutionNotes: 'Done',
      resolutionProof: PROOF,
      completedBy: OFFICER.uid,
      completedAt: serverTimestamp(),
    })
    const draft = () => ({
      ...order(),
      assignedCrewId: '',
      status: 'Draft',
      createdBy: ADMIN.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })

    beforeEach(async () => {
      ;({ id } = await dispatch())
    })

    it('accepts the untampered writes used as the baseline', async () => {
      await assertSucceeds(setDoc(doc(asUser(ADMIN), 'workOrders', 'new'), draft()))
      await assertSucceeds(update(OFFICER, { fieldProgressStatus: 'On-Site', status: 'In Progress' }))
      await assertSucceeds(update(OFFICER, completion()))
    })

    it.each([
      ['an unknown status', { status: 'Paused' }],
      ['another author', { createdBy: 'admin-2' }],
      ['an old creation time', { createdAt: Timestamp.fromMillis(1) }],
      ['an old update time', { updatedAt: Timestamp.fromMillis(1) }],
      ['tickets that are not a list', { ticketIds: 'issue-1' }],
      ['stops that are not a list', { stops: 'issue-1' }],
      ['a crew that is not text', { assignedCrewId: 7 }],
    ])('denies an admin creating %s', async (_name, change) => {
      await assertFails(setDoc(doc(asUser(ADMIN), 'workOrders', 'new'), { ...draft(), ...change }))
    })

    it('denies an admin saving broken data, and anyone deleting', async () => {
      await assertFails(update(ADMIN, { status: 'Paused' }))
      await assertFails(update(ADMIN, { createdBy: OFFICER.uid }))
      await assertFails(update(ADMIN, { createdAt: Timestamp.fromMillis(1) }))
      for (const user of [ADMIN, OFFICER]) await assertFails(deleteDoc(doc(asUser(user), 'workOrders', id)))
    })

    it.each([
      ['reassigning the order', () => ({ assignedCrewId: OTHER_OFFICER.uid })],
      ['changing the tickets', () => ({ ticketIds: ['issue-9'] })],
      ['an old update time', () => ({ updatedAt: Timestamp.fromMillis(1), fieldProgressStatus: 'On-Site' })],
      ['going back to draft', () => ({ status: 'Draft' })],
      ['an unknown progress value', () => ({ fieldProgressStatus: 'Lunch' })],
      ['a completed progress on an open order', () => ({ fieldProgressStatus: 'Completed' })],
      ['removing a stop', () => ({ stops: [stop('issue-1', 1)] })],
      ['stops that are not a list', () => ({ stops: 'xx' })],
      ['proof on an open order', () => ({ resolutionProof: PROOF })],
      ['completing without proof', () => ({ status: 'Completed' })],
      ['completing with progress still open', () => ({ ...completion(), fieldProgressStatus: 'On-Site' })],
      ['completing with a proof from elsewhere', () => ({ ...completion(), resolutionProof: { ...PROOF, path: 'other/x.jpg' } })],
      ['completing with no proof link', () => ({ ...completion(), resolutionProof: { path: PROOF.path } })],
      ['completing without notes', () => ({ ...completion(), resolutionNotes: '' })],
      ['completing in another name', () => ({ ...completion(), completedBy: OTHER_OFFICER.uid })],
      ['completing at another time', () => ({ ...completion(), completedAt: Timestamp.fromMillis(1) })],
    ])('denies an officer %s', async (_name, changes) => {
      await assertFails(update(OFFICER, changes()))
    })

    it('denies an officer changing a completed order', async () => {
      await update(OFFICER, completion())
      await assertFails(update(OFFICER, { fieldProgressStatus: 'On-Site', status: 'In Progress' }))
    })

    it('denies officers and citizens sending crew notices', async () => {
      const notice = (user, type = 'department_assigned') =>
        setDoc(doc(collection(asUser(user), 'notifications')), {
          recipientUid: OFFICER.uid,
          recipientRole: 'officer',
          senderUid: user.uid,
          issueId: id,
          type,
          title: 'New Work Order Assigned',
          message: 'Fake',
          read: false,
          createdAt: serverTimestamp(),
        })
      await assertSucceeds(notice(ADMIN))
      for (const user of [OTHER_OFFICER, CITIZEN]) {
        await assertFails(notice(user))
        await assertFails(notice(user, 'status_update'))
      }
    })
  })
})
