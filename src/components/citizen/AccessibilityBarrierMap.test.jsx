// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { AccessibilityBarrierMap } from './AccessibilityBarrierMap'

vi.mock('leaflet', () => ({
  default: {
    divIcon: vi.fn(() => ({})),
  },
}))
vi.mock('leaflet/dist/leaflet.css', () => ({}))

vi.mock('react-leaflet', () => ({
  MapContainer: ({ center, children }) => (
    <div data-testid="accessibility-map" data-center={JSON.stringify(center)}>
      {children}
    </div>
  ),
  TileLayer: () => null,
  Marker: ({ position }) => <div data-testid="barrier-marker" data-pos={JSON.stringify(position)} />,
  Polyline: ({ positions }) => (
    <div data-testid="route-polyline" data-count={positions.length} />
  ),
  Popup: ({ children }) => <div>{children}</div>,
  CircleMarker: () => null,
  useMapEvents: () => null,
}))

describe('AccessibilityBarrierMap coordinate and route-highlight guardrails (Issue #816)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  afterEach(() => {
    cleanup()
  })

  it('falls back to DEFAULT_CENTER when origin or barrier coordinates are out of range', () => {
    render(
      <AccessibilityBarrierMap
        origin={{ lat: 999, lng: 999 }}
        barriers={[{ id: 'b-bad', location: { latitude: -120, longitude: 200 } }]}
      />
    )

    expect(screen.getByTestId('accessibility-map')).toHaveAttribute(
      'data-center',
      JSON.stringify([28.6139, 77.209])
    )
  })

  it('uses valid origin coordinates and renders valid route polylines', () => {
    render(
      <AccessibilityBarrierMap
        origin={{ lat: 19.076, lng: 72.8777 }}
        selectedRouteId="r-1"
        routes={[
          {
            id: 'r-1',
            geometry: {
              coordinates: [
                [72.8777, 19.076],
                [72.88, 19.08],
              ],
            },
          },
        ]}
      />
    )

    expect(screen.getByTestId('accessibility-map')).toHaveAttribute(
      'data-center',
      JSON.stringify([19.076, 72.8777])
    )
    expect(screen.getByTestId('route-polyline')).toHaveAttribute('data-count', '2')
  })
})
