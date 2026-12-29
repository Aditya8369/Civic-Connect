// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { UndergroundUtilityMap } from './UndergroundUtilityMap'

const mocks = vi.hoisted(() => ({
  flyTo: vi.fn(),
  getZoom: vi.fn(() => 13),
}))

vi.mock('leaflet', () => ({
  default: {
    divIcon: vi.fn(() => ({})),
  },
}))
vi.mock('leaflet/dist/leaflet.css', () => ({}))

vi.mock('react-leaflet', () => ({
  MapContainer: ({ children }) => <div data-testid="utility-map">{children}</div>,
  TileLayer: () => null,
  Marker: ({ position }) => <div data-testid="utility-marker" data-pos={JSON.stringify(position)} />,
  Polyline: () => null,
  Polygon: () => null,
  Popup: ({ children }) => <div>{children}</div>,
  CircleMarker: () => null,
  useMapEvents: () => null,
  useMap: () => ({ flyTo: mocks.flyTo, getZoom: mocks.getZoom }),
}))

describe('UndergroundUtilityMap geometry validation and flyTo guardrails (Issue #815)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  afterEach(() => {
    cleanup()
  })

  it('renders safely with empty utility and excavation collections', () => {
    render(<UndergroundUtilityMap utilities={[]} excavations={[]} />)
    expect(screen.getByTestId('utility-map')).toBeInTheDocument()
  })

  it('calls flyTo for valid selected utility point geometry and skips invalid coordinates', () => {
    const { rerender } = render(
      <UndergroundUtilityMap
        selectedUtilityId="u-1"
        utilities={[
          {
            id: 'u-1',
            category: 'water',
            geometry: { type: 'Point', coordinates: [77.209, 28.6139] },
          },
        ]}
      />
    )
    expect(mocks.flyTo).toHaveBeenCalledWith([28.6139, 77.209], 15, { duration: 0.6 })

    mocks.flyTo.mockClear()
    rerender(
      <UndergroundUtilityMap
        selectedUtilityId="u-bad"
        utilities={[
          {
            id: 'u-bad',
            category: 'water',
            geometry: { type: 'Point', coordinates: [999, 999] },
          },
        ]}
      />
    )
    expect(mocks.flyTo).toHaveBeenCalledWith([28.6139, 77.209], 15, { duration: 0.6 })
    expect(mocks.flyTo).not.toHaveBeenCalledWith([999, 999], expect.anything(), expect.anything())
  })
})
