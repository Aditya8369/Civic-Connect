import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({ currentUser: null }))
vi.mock('./services', () => ({ auth }))
vi.mock('@/config/api', () => ({ resolveApiBaseUrl: () => 'https://api.example.test' }))

import { fetchAnomalies, runAnomalyDetection, updateAnomalyStatus } from './anomalyDetection'

function respond(status, body) {
  fetch.mockResolvedValue(new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }))
}

beforeEach(() => {
  auth.currentUser = { getIdToken: vi.fn().mockResolvedValue('signed-token') }
  vi.stubGlobal('fetch', vi.fn())
})

afterEach(() => vi.unstubAllGlobals())

describe('anomaly API client', () => {
  it('lists anomalies with the signed token, and sends a filter only when chosen', async () => {
    const data = { alerts: [], activeCounts: { total: 0 } }
    respond(200, { success: true, data })
    expect(await fetchAnomalies()).toEqual(data)
    expect(fetch).toHaveBeenLastCalledWith('https://api.example.test/api/v1/anomalies?limit=100', {
      method: 'GET', headers: { Authorization: 'Bearer signed-token' },
    })
    respond(200, { success: true, data })
    await fetchAnomalies({ status: 'new' })
    expect(fetch.mock.lastCall[0]).toContain('?limit=100&status=new')
  })

  it('sends detection and review requests', async () => {
    respond(200, { success: true, data: { alertsCreated: 1 } })
    expect(await runAnomalyDetection(3)).toEqual({ alertsCreated: 1 })
    expect(fetch.mock.lastCall).toEqual(['https://api.example.test/api/v1/anomalies/detect',
      expect.objectContaining({ method: 'POST', body: '{"evaluationDays":3}' })])

    respond(200, { success: true, data: { alert: { id: 'a1' } } })
    expect(await updateAnomalyStatus('a1', 'resolved')).toEqual({ id: 'a1' })
    expect(fetch.mock.lastCall).toEqual(['https://api.example.test/api/v1/anomalies/a1/status',
      expect.objectContaining({ method: 'PATCH', body: '{"status":"resolved"}' })])
  })

  it('passes on the server message and code', async () => {
    respond(429, { success: false, error: { code: 'rate_limit_exceeded', message: 'Retry in 9 seconds.' } })
    await expect(runAnomalyDetection(1)).rejects.toMatchObject({ code: 'rate_limit_exceeded', message: 'Retry in 9 seconds.' })
  })

  it('explains a missing administrator claim', async () => {
    respond(403, { success: false, error: { code: 'permission_denied', message: 'No.' } })
    await expect(fetchAnomalies()).rejects.toThrow('administrator claim')
  })

  it.each([[200, '<html></html>'], [200, { success: false }], [502, 'Bad gateway']])(
    'does not treat an unexpected %i response as success', async (status, body) => {
      respond(status, body)
      await expect(fetchAnomalies()).rejects.toMatchObject({ code: 'unexpected_response' })
    })

  it('reports network failures and missing sessions', async () => {
    fetch.mockRejectedValue(new TypeError('Failed to fetch'))
    await expect(fetchAnomalies()).rejects.toMatchObject({ code: 'network_error' })

    fetch.mockClear()
    auth.currentUser = null
    await expect(fetchAnomalies()).rejects.toMatchObject({ code: 'unauthenticated' })
    expect(fetch).not.toHaveBeenCalled()
  })
})
