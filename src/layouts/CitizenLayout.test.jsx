// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { CitizenLayout } from './CitizenLayout'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

vi.mock('react-router-dom', () => ({
  Outlet: () => <div data-testid="outlet" />,
}))

vi.mock('@/hooks/useMediaQuery', () => ({
  useMediaQuery: () => false,
}))

vi.mock('@/components/layout/Sidebar', () => ({
  Sidebar: () => <aside data-testid="desktop-sidebar" />,
}))

vi.mock('@/components/layout/Navbar', () => ({
  Navbar: ({ onMenuClick }) => (
    <button type="button" data-testid="menu-btn" onClick={onMenuClick}>
      Menu
    </button>
  ),
}))

vi.mock('@/components/layout/MobileSidebar', () => ({
  MobileSidebar: ({ open, onClose, onToggle }) => (
    <div data-testid="mobile-sidebar" data-open={String(open)}>
      <button type="button" data-testid="close-drawer-btn" onClick={onClose}>
        Close
      </button>
      <button type="button" data-testid="toggle-drawer-btn" onClick={onToggle}>
        Toggle
      </button>
    </div>
  ),
}))

vi.mock('@/components/common/PageSkeleton', () => ({
  PageSkeleton: () => <div data-testid="page-skeleton" />,
}))

vi.mock('@/components/layout/Footer', () => ({
  Footer: () => <footer data-testid="footer" />,
}))

vi.mock('@/components/citizen/EmergencyAlertBanner', () => ({
  EmergencyAlertBanner: () => null,
}))

describe('CitizenLayout mobile drawer state (Issue #619)', () => {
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
  })

  it('starts closed and handles open, close, and toggle deterministically', async () => {
    await act(async () => {
      root.render(<CitizenLayout />)
    })

    const drawer = () => container.querySelector('[data-testid="mobile-sidebar"]')
    const menuBtn = container.querySelector('[data-testid="menu-btn"]')
    const closeBtn = container.querySelector('[data-testid="close-drawer-btn"]')
    const toggleBtn = container.querySelector('[data-testid="toggle-drawer-btn"]')

    expect(drawer().getAttribute('data-open')).toBe('false')

    // Explicit open & idempotency
    await act(async () => {
      menuBtn.click()
    })
    expect(drawer().getAttribute('data-open')).toBe('true')
    await act(async () => {
      menuBtn.click()
    })
    expect(drawer().getAttribute('data-open')).toBe('true')

    // Explicit close & idempotency
    await act(async () => {
      closeBtn.click()
    })
    expect(drawer().getAttribute('data-open')).toBe('false')
    await act(async () => {
      closeBtn.click()
    })
    expect(drawer().getAttribute('data-open')).toBe('false')

    // Repeated toggle alternates deterministically
    await act(async () => {
      toggleBtn.click()
    })
    expect(drawer().getAttribute('data-open')).toBe('true')
    await act(async () => {
      toggleBtn.click()
    })
    expect(drawer().getAttribute('data-open')).toBe('false')
  })
})
