// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, Outlet } from 'react-router-dom'
import { LanguageProvider } from '@/contexts/LanguageContext'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const mocks = vi.hoisted(() => ({
  authState: { user: null, loading: false, authInitialized: true },
}))

vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => mocks.authState,
}))

vi.mock('@/layouts/CitizenLayout', () => ({
  CitizenLayout: () => (
    <div data-testid="citizen-layout">
      <Outlet />
    </div>
  ),
}))

vi.mock('@/layouts/AdminLayout', () => ({
  AdminLayout: () => (
    <div data-testid="admin-layout">
      <Outlet />
    </div>
  ),
}))

vi.mock('@/layouts/OfficerLayout', () => ({
  OfficerLayout: () => (
    <div data-testid="officer-layout">
      <Outlet />
    </div>
  ),
}))

vi.mock('@/pages/HomePage', () => ({
  HomePage: () => <div data-testid="home-page">Home</div>,
}))

vi.mock('@/pages/auth/AuthPage', () => ({
  AuthPage: () => <div data-testid="auth-page">Auth</div>,
}))

vi.mock('@/pages/citizen/DashboardPage', () => ({
  DashboardPage: () => <div data-testid="citizen-dashboard">Citizen Dashboard</div>,
}))

vi.mock('@/pages/admin/AdminDashboardPage', () => ({
  AdminDashboardPage: () => <div data-testid="admin-dashboard">Admin Dashboard</div>,
}))

vi.mock('@/pages/NotFoundPage', () => ({
  NotFoundPage: () => <div data-testid="not-found-page">404 Not Found</div>,
}))

import { AppRoutes } from './AppRoutes'

describe('AppRoutes role guards and 404 fallback (Issue #722)', () => {
  let container
  let root

  beforeEach(() => {
    mocks.authState = { user: null, loading: false, authInitialized: true }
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

  async function renderRoute(initialEntry) {
    await act(async () => {
      root.render(
        <LanguageProvider>
          <MemoryRouter initialEntries={[initialEntry]}>
            <AppRoutes />
          </MemoryRouter>
        </LanguageProvider>
      )
    })
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20))
    })
  }

  it('renders NotFoundPage for unknown routes', async () => {
    await renderRoute('/this-route-does-not-exist')
    expect(container.querySelector('[data-testid="not-found-page"]')).not.toBeNull()
  })

  it('allows public routes without authentication and blocks protected routes', async () => {
    await renderRoute('/')
    expect(container.querySelector('[data-testid="home-page"]')).not.toBeNull()

    await renderRoute('/dashboard')
    expect(container.querySelector('[data-testid="citizen-dashboard"]')).toBeNull()

    await renderRoute('/admin/dashboard')
    expect(container.querySelector('[data-testid="admin-dashboard"]')).toBeNull()
  })

  it('allows authenticated citizen on /dashboard but denies /admin/dashboard', async () => {
    mocks.authState = { user: { uid: 'c1', role: 'citizen' }, loading: false, authInitialized: true }

    await renderRoute('/dashboard')
    expect(container.querySelector('[data-testid="citizen-dashboard"]')).not.toBeNull()

    await renderRoute('/admin/dashboard')
    expect(container.querySelector('[data-testid="admin-dashboard"]')).toBeNull()
  })

  it('allows authenticated admin on /admin/dashboard', async () => {
    mocks.authState = { user: { uid: 'a1', role: 'admin' }, loading: false, authInitialized: true }

    await renderRoute('/admin/dashboard')
    expect(container.querySelector('[data-testid="admin-dashboard"]')).not.toBeNull()
  })
})
