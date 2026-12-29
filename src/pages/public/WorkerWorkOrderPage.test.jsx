// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { WorkerWorkOrderPage } from './WorkerWorkOrderPage'

const mocks = vi.hoisted(() => ({
  fetchWorkerTicket: vi.fn(),
  completeWorkerProofOfWork: vi.fn(),
  uploadWorkerProofImage: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}))

vi.mock('@/firebase/workerOtpDispatch', () => ({
  fetchWorkerTicket: mocks.fetchWorkerTicket,
  completeWorkerProofOfWork: mocks.completeWorkerProofOfWork,
}))

vi.mock('@/firebase/storage', () => ({
  uploadWorkerProofImage: mocks.uploadWorkerProofImage,
}))

vi.mock('@/firebase/complaintId', () => ({
  getDisplayId: vi.fn((t) => t.id || 'CMP-1'),
}))

vi.mock('react-hot-toast', () => ({
  default: {
    success: mocks.toastSuccess,
    error: mocks.toastError,
  },
}))

const sampleTicket = {
  id: 't-1',
  title: 'Broken Pipe',
  status: 'In Progress',
  address: '12 Main St',
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/worker/t-1?token=abc']}>
      <Routes>
        <Route path="/worker/:ticketId" element={<WorkerWorkOrderPage />} />
      </Routes>
    </MemoryRouter>
  )
}

describe('WorkerWorkOrderPage GPS fallback, OTP validation, and proof retry (Issue #814)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.fetchWorkerTicket.mockResolvedValue(sampleTicket)
    mocks.uploadWorkerProofImage.mockResolvedValue('https://storage.test/proof.jpg')
    mocks.completeWorkerProofOfWork.mockResolvedValue({ otpVerified: true })
  })

  afterEach(() => {
    cleanup()
  })

  it('handles GPS permission denial gracefully and allows OTP completion', async () => {
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: (_ok, err) => err({ code: 1 }),
      },
    })

    renderPage()
    await screen.findByText('Broken Pipe')

    fireEvent.click(screen.getByRole('button', { name: /Capture.*GPS/i }))
    expect(mocks.toastError).toHaveBeenCalledWith(
      'Could not acquire GPS location. Please enable location permissions.'
    )

    const otpInput = screen.getByPlaceholderText(/4-digit/i)
    fireEvent.change(otpInput, { target: { value: '1234' } })
    fireEvent.submit(otpInput.closest('form'))

    await waitFor(() => {
      expect(mocks.completeWorkerProofOfWork).toHaveBeenCalledWith(
        expect.objectContaining({ ticketId: 't-1', enteredOtp: '1234' })
      )
    })
  })

  it('rejects invalid OTP when no GPS+photo is provided', async () => {
    renderPage()
    await screen.findByText('Broken Pipe')

    const otpInput = screen.getByPlaceholderText(/4-digit/i)
    fireEvent.change(otpInput, { target: { value: '12' } })
    fireEvent.submit(otpInput.closest('form'))

    expect(mocks.completeWorkerProofOfWork).not.toHaveBeenCalled()
    expect(mocks.toastError).toHaveBeenCalled()
  })
})
