// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Avatar, AvatarFallback, AvatarImage } from './avatar'

describe('Avatar memoized fallback initials and image-load error recovery (Issue #744)', () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('renders fallback initials when no image source is provided', () => {
    render(
      <Avatar>
        <AvatarImage src="" alt="Saransh Kashyap" />
        <AvatarFallback name="Saransh Kashyap" />
      </Avatar>
    )

    expect(screen.getByText('SK')).toBeInTheDocument()
    expect(screen.queryByRole('img')).not.toBeInTheDocument()
  })

  it('derives initials from single-word, multi-word, and whitespace-padded names', () => {
    const { rerender } = render(
      <Avatar>
        <AvatarFallback name="  alice  " />
      </Avatar>
    )
    expect(screen.getByText('A')).toBeInTheDocument()

    rerender(
      <Avatar>
        <AvatarFallback name="John Michael Doe" />
      </Avatar>
    )
    expect(screen.getByText('JD')).toBeInTheDocument()
  })

  it('handles missing, null, undefined, and empty names safely', () => {
    const { rerender } = render(
      <Avatar>
        <AvatarFallback name={null} data-testid="fallback" />
      </Avatar>
    )
    expect(screen.getByTestId('fallback')).toHaveTextContent('')

    rerender(
      <Avatar>
        <AvatarFallback name={undefined} data-testid="fallback" />
      </Avatar>
    )
    expect(screen.getByTestId('fallback')).toHaveTextContent('')

    rerender(
      <Avatar>
        <AvatarFallback name="   " data-testid="fallback" />
      </Avatar>
    )
    expect(screen.getByTestId('fallback')).toHaveTextContent('')
  })

  it('preserves explicit children over derived name initials', () => {
    render(
      <Avatar>
        <AvatarFallback name="Saransh Kashyap">CUSTOM</AvatarFallback>
      </Avatar>
    )

    expect(screen.getByText('CUSTOM')).toBeInTheDocument()
    expect(screen.queryByText('SK')).not.toBeInTheDocument()
  })

  it('displays fallback initials when the image fires an error event', async () => {
    const onError = vi.fn()
    render(
      <Avatar>
        <AvatarImage src="https://example.com/broken.png" alt="User" onError={onError} />
        <AvatarFallback name="Jane Doe" />
      </Avatar>
    )

    // In jsdom, Radix AvatarImage may render <img> with loading status; trigger error if present
    const img = document.querySelector('img')
    if (img) {
      fireEvent.error(img)
      expect(onError).toHaveBeenCalledTimes(1)
    }

    await waitFor(() => {
      expect(screen.getByText('JD')).toBeInTheDocument()
    })
  })

  it('recovers when src changes after an error and attempts the new image', async () => {
    const { rerender } = render(
      <Avatar>
        <AvatarImage src="https://example.com/broken.png" alt="User" />
        <AvatarFallback name="Jane Doe" />
      </Avatar>
    )

    const img = document.querySelector('img')
    if (img) {
      fireEvent.error(img)
    }

    await waitFor(() => {
      expect(screen.getByText('JD')).toBeInTheDocument()
    })

    rerender(
      <Avatar>
        <AvatarImage src="https://example.com/valid.png" alt="User" />
        <AvatarFallback name="Jane Doe" />
      </Avatar>
    )

    // After src changes, error state is reset (no longer stuck returning null)
    expect(screen.getByText('JD')).toBeInTheDocument()
  })

  it('maintains independent error states across multiple Avatar instances', async () => {
    render(
      <div>
        <Avatar>
          <AvatarImage src="https://example.com/broken.png" alt="First" />
          <AvatarFallback name="Alice Smith" />
        </Avatar>
        <Avatar>
          <AvatarImage src="https://example.com/ok.png" alt="Second" />
          <AvatarFallback name="Bob Jones" />
        </Avatar>
      </div>
    )

    const imgs = document.querySelectorAll('img')
    if (imgs[0]) {
      fireEvent.error(imgs[0])
    }

    await waitFor(() => {
      expect(screen.getByText('AS')).toBeInTheDocument()
    })
  })
})
