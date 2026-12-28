// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { AdminLayout } from './AdminLayout'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

vi.mock('react-router-dom', () => ({
  Outlet: () => <div data-testid="admin-outlet">Admin Page Content</div>,
}))

vi.mock('@/hooks/useMediaQuery', () => ({
  useMediaQuery: () => true,
}))

vi.mock('@/components/layout/Sidebar', () => ({
  Sidebar: () => <aside data-testid="admin-sidebar" />,
}))

vi.mock('@/components/layout/Navbar', () => ({
  Navbar: () => <header data-testid="admin-navbar" />,
}))

vi.mock('@/components/layout/MobileSidebar', () => ({
  MobileSidebar: () => null,
}))

vi.mock('@/components/common/PageSkeleton', () => ({
  PageSkeleton: () => <div data-testid="page-skeleton" />,
}))

describe('AdminLayout Keyboard Accessibility & Skip-to-Content (Issue #713)', () => {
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

  it('renders skip-to-content link targeting #main-content and a single main landmark', async () => {
    await act(async () => {
      root.render(<AdminLayout />)
    })

    const skipLink = container.querySelector('a[href="#main-content"]')
    expect(skipLink).not.toBeNull()
    expect(skipLink.textContent).toBe('Skip to main content')
    expect(skipLink.className).toContain('sr-only')
    expect(skipLink.className).toContain('focus:not-sr-only')

    const mains = container.querySelectorAll('main')
    expect(mains).toHaveLength(1)
    const main = mains[0]
    expect(main.id).toBe('main-content')
    expect(main.getAttribute('tabindex')).toBe('-1')
    expect(main.textContent).toContain('Admin Page Content')
  })

  it('allows keyboard focus on skip link and programmatic focus on main landmark', async () => {
    await act(async () => {
      root.render(<AdminLayout />)
    })

    const skipLink = container.querySelector('a[href="#main-content"]')
    const main = container.querySelector('main#main-content')

    skipLink.focus()
    expect(document.activeElement).toBe(skipLink)

    main.focus()
    expect(document.activeElement).toBe(main)
  })
})
