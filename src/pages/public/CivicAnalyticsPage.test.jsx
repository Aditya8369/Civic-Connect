// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { CivicAnalyticsPage } from './CivicAnalyticsPage'

const mocks = vi.hoisted(() => {
  const heatLayerInstance = { addTo: vi.fn() }
  const mapInstance = {
    hasLayer: vi.fn(() => true),
    removeLayer: vi.fn(),
  }
  return {
    heatLayerInstance,
    mapInstance,
    heatLayer: vi.fn(() => heatLayerInstance),
    executeSwrDeltaQuery: vi.fn(),
    subscribeGlobalStats: vi.fn((onData) => {
      onData({ totalCount: 0, activeCount: 0, resolvedCount: 0, categoryCounts: {} })
      return () => {}
    }),
  }
})

vi.mock('leaflet', () => ({
  default: {
    heatLayer: mocks.heatLayer,
  },
}))

vi.mock('leaflet.heat', () => ({}))
vi.mock('leaflet/dist/leaflet.css', () => ({}))

vi.mock('react-leaflet', () => ({
  MapContainer: ({ children }) => <div data-testid="map-container">{children}</div>,
  TileLayer: () => null,
  Polygon: () => null,
  Tooltip: () => null,
  useMap: () => mocks.mapInstance,
}))

vi.mock('@/firebase/services', () => ({ db: {} }))
vi.mock('firebase/firestore', () => ({
  collection: vi.fn(),
  getDocs: vi.fn(),
  limit: vi.fn(),
  orderBy: vi.fn(),
  query: vi.fn(),
  Timestamp: { fromMillis: (ms) => ms },
  where: vi.fn(),
}))

vi.mock('@/firebase/globalStats', () => ({
  subscribeGlobalStats: mocks.subscribeGlobalStats,
}))

vi.mock('@/utils/reportQueryCache', () => ({
  createNormalizedQueryKey: vi.fn(() => 'civic-analytics-heatmap'),
  executeSwrDeltaQuery: mocks.executeSwrDeltaQuery,
  subscribeQueryCacheInvalidation: vi.fn(() => () => {}),
}))

vi.mock('@/utils/wardBoundaries', () => ({
  getNormalizedWards: vi.fn(() => []),
}))

vi.mock('@/utils/geo', () => ({
  parseCoordinates: vi.fn((issue) =>
    issue.lat && issue.lng ? { lat: issue.lat, lng: issue.lng } : null
  ),
  findWardForCoordinates: vi.fn(() => null),
}))

function renderPage() {
  return render(
    <MemoryRouter>
      <CivicAnalyticsPage />
    </MemoryRouter>
  )
}

describe('CivicAnalyticsPage heat-layer cleanup, error recovery, and filtering (Issue #772)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.executeSwrDeltaQuery.mockImplementation(async ({ onData }) => {
      onData([])
    })
  })

  afterEach(() => {
    cleanup()
  })

  it('renders empty state when Firestore returns no documents', async () => {
    renderPage()

    expect(await screen.findByTestId('civic-analytics-page')).toBeInTheDocument()
    expect(screen.getByText(/No category telemetry recorded yet/i)).toBeInTheDocument()
  })

  it('displays query error with Retry and recovers on successful retry', async () => {
    mocks.executeSwrDeltaQuery
      .mockRejectedValueOnce(new Error('Firestore query failed'))
      .mockImplementationOnce(async ({ onData }) => {
        onData([{ id: '1', status: 'Pending', lat: 19.07, lng: 72.87 }])
      })

    renderPage()

    expect(await screen.findByRole('alert')).toHaveTextContent('Firestore query failed')
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

    await waitFor(() => {
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })
    expect(mocks.executeSwrDeltaQuery).toHaveBeenCalledTimes(2)
  })

  it('attaches heat layer for valid points and removes it on unmount', async () => {
    mocks.executeSwrDeltaQuery.mockImplementation(async ({ onData }) => {
      onData([{ id: '1', status: 'Pending', lat: 19.07, lng: 72.87 }])
    })

    const { unmount } = renderPage()

    await waitFor(() => {
      expect(mocks.heatLayer).toHaveBeenCalledTimes(1)
      expect(mocks.heatLayerInstance.addTo).toHaveBeenCalledWith(mocks.mapInstance)
    })

    unmount()
    expect(mocks.mapInstance.removeLayer).toHaveBeenCalledWith(mocks.heatLayerInstance)
  })
})
