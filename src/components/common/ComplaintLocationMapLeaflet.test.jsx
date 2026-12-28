// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { LanguageProvider } from '@/contexts/LanguageContext'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const mocks = vi.hoisted(() => ({
  mapRemove: vi.fn(),
  mapSetView: vi.fn(),
  mapGetZoom: vi.fn(() => 12),
}))

vi.mock('leaflet', () => {
  const L = {
    Icon: { Default: { mergeOptions: vi.fn(), prototype: {} } },
  }
  return { default: L, ...L }
})

vi.mock('react-leaflet', async () => {
  const React = await import('react')
  return {
    MapContainer: ({ children, center, zoom }) => {
      React.useEffect(() => {
        return () => {
          mocks.mapRemove()
        }
      }, [])
      return (
        <div data-testid="leaflet-map" data-center={JSON.stringify(center)} data-zoom={zoom}>
          {children}
        </div>
      )
    },
    TileLayer: ({ url }) => <div data-testid="tile-layer" data-url={url} />,
    Marker: ({ position }) => <div data-testid="map-marker" data-position={JSON.stringify(position)} />,
    useMap: () => ({ setView: mocks.mapSetView, getZoom: mocks.mapGetZoom }),
    useMapEvents: vi.fn(),
  }
})

import { ComplaintLocationMapLeaflet } from './ComplaintLocationMapLeaflet'

describe('ComplaintLocationMapLeaflet lifecycle & cleanup (Issue #720)', () => {
  let container
  let root

  beforeEach(() => {
    vi.clearAllMocks()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(async () => {
    if (container && container.parentNode) {
      container.remove()
    }
  })

  it('initializes map, tile layer, and marker on mount and cleans up on unmount', async () => {
    await act(async () => {
      root.render(
        <LanguageProvider>
          <ComplaintLocationMapLeaflet latitude="28.6139" longitude="77.2090" />
        </LanguageProvider>
      )
    })

    expect(container.querySelector('[data-testid="leaflet-map"]')).not.toBeNull()
    expect(container.querySelector('[data-testid="tile-layer"]')).not.toBeNull()
    expect(container.querySelector('[data-testid="map-marker"]')).not.toBeNull()
    expect(mocks.mapRemove).not.toHaveBeenCalled()

    await act(async () => {
      root.unmount()
    })

    expect(mocks.mapRemove).toHaveBeenCalledTimes(1)
  })
})
