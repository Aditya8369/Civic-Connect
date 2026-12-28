// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { SpotlightProvider, useSpotlightSearch } from './SpotlightContext'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

vi.mock('@/components/common/SpotlightSearchModal', () => ({
  SpotlightSearchModal: ({ isOpen, onClose }) => (
    <div data-testid="spotlight-modal" data-open={String(isOpen)}>
      <button type="button" data-testid="modal-close" onClick={onClose}>
        Close
      </button>
    </div>
  ),
}))

function TestConsumer({ onHandlers }) {
  const { isOpen, openSearch, closeSearch, toggleSearch } = useSpotlightSearch()
  onHandlers?.({ openSearch, closeSearch, toggleSearch })
  return (
    <div>
      <span data-testid="is-open">{String(isOpen)}</span>
      <button type="button" data-testid="open-btn" onClick={openSearch}>
        Open
      </button>
      <button type="button" data-testid="close-btn" onClick={closeSearch}>
        Close
      </button>
      <button type="button" data-testid="toggle-btn" onClick={toggleSearch}>
        Toggle
      </button>
    </div>
  )
}

describe('SpotlightContext modal state & keyboard listener (Issue #716)', () => {
  let container
  let root

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(async () => {
    await act(async () => {
      root.unmount()
    })
    container.remove()
    vi.restoreAllMocks()
  })

  it('handles open, close, and toggle deterministically with stable callbacks', async () => {
    const snapshots = []
    await act(async () => {
      root.render(
        <SpotlightProvider>
          <TestConsumer onHandlers={(h) => snapshots.push(h)} />
        </SpotlightProvider>
      )
    })

    const isOpenEl = () => container.querySelector('[data-testid="is-open"]').textContent
    expect(isOpenEl()).toBe('false')

    await act(async () => {
      container.querySelector('[data-testid="open-btn"]').click()
    })
    expect(isOpenEl()).toBe('true')

    // Callback references remain stable across open/close transitions
    expect(snapshots[1].openSearch).toBe(snapshots[0].openSearch)
    expect(snapshots[1].closeSearch).toBe(snapshots[0].closeSearch)
    expect(snapshots[1].toggleSearch).toBe(snapshots[0].toggleSearch)

    await act(async () => {
      container.querySelector('[data-testid="close-btn"]').click()
    })
    expect(isOpenEl()).toBe('false')

    await act(async () => {
      container.querySelector('[data-testid="toggle-btn"]').click()
    })
    expect(isOpenEl()).toBe('true')

    await act(async () => {
      container.querySelector('[data-testid="toggle-btn"]').click()
    })
    expect(isOpenEl()).toBe('false')
  })

  it('toggles via Ctrl+K / Cmd+K, closes via Escape, and cleans up listener on unmount', async () => {
    const addSpy = vi.spyOn(window, 'addEventListener')
    const removeSpy = vi.spyOn(window, 'removeEventListener')

    await act(async () => {
      root.render(
        <SpotlightProvider>
          <TestConsumer />
        </SpotlightProvider>
      )
    })

    const isOpenEl = () => container.querySelector('[data-testid="is-open"]').textContent
    expect(isOpenEl()).toBe('false')

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }))
    })
    expect(isOpenEl()).toBe('true')

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(isOpenEl()).toBe('false')

    await act(async () => {
      root.unmount()
    })

    const keydownAdds = addSpy.mock.calls.filter(([type]) => type === 'keydown')
    const keydownRemoves = removeSpy.mock.calls.filter(([type]) => type === 'keydown')
    expect(keydownAdds).toHaveLength(1)
    expect(keydownRemoves).toHaveLength(1)
  })
})
