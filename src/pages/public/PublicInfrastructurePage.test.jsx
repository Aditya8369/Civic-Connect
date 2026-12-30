// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { PublicInfrastructurePage } from './PublicInfrastructurePage'

const mocks = vi.hoisted(() => ({
  getPublicAssetByCode: vi.fn(),
}))

vi.mock('@/firebase/infrastructureAssets', () => ({
  getPublicAssetByCode: mocks.getPublicAssetByCode,
}))

function renderPage(code = 'AST-001') {
  return render(
    <MemoryRouter initialEntries={[`/infrastructure/${code}`]}>
      <Routes>
        <Route path="/infrastructure/:assetCode" element={<PublicInfrastructurePage />} />
      </Routes>
    </MemoryRouter>
  )
}

describe('PublicInfrastructurePage retry recovery and empty-asset guardrails (Issue #813)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  afterEach(() => {
    cleanup()
  })

  it('shows error state with Retry on lookup failure and recovers on retry', async () => {
    mocks.getPublicAssetByCode
      .mockRejectedValueOnce(new Error('Network down'))
      .mockResolvedValueOnce({
        status: 'ok',
        asset: {
          assetCode: 'AST-001',
          name: 'Main St Bridge',
          category: 'bridge',
          operationalStatus: 'operational',
        },
        inspections: [],
      })

    renderPage('AST-001')

    expect(await screen.findByRole('alert')).toHaveTextContent('Unable to Load Asset Record')
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

    expect(await screen.findByText('Main St Bridge')).toBeInTheDocument()
    expect(screen.getByText('Not Assessed')).toBeInTheDocument()
    expect(mocks.getPublicAssetByCode).toHaveBeenCalledTimes(2)
  })

  it('handles missing/empty asset data safely without crashing', async () => {
    mocks.getPublicAssetByCode.mockResolvedValue({
      status: 'ok',
      asset: null,
      inspections: null,
    })

    renderPage('AST-MISSING')
    expect(await screen.findByText('Infrastructure Asset Not Found')).toBeInTheDocument()
  })
})
