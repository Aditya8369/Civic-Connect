// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { ThemeProvider, useTheme } from './ThemeContext'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

function TestConsumer() {
  const { theme, setTheme, toggleTheme } = useTheme()
  return (
    <div>
      <span data-testid="theme">{theme}</span>
      <button type="button" data-testid="set-dark" onClick={() => setTheme('dark')}>
        Dark
      </button>
      <button type="button" data-testid="set-light" onClick={() => setTheme('light')}>
        Light
      </button>
      <button type="button" data-testid="toggle" onClick={toggleTheme}>
        Toggle
      </button>
    </div>
  )
}

describe('ThemeContext storage & matchMedia guardrails (Issue #715)', () => {
  let container
  let root
  let originalMatchMedia
  let originalLocalStorageDescriptor

  beforeEach(() => {
    originalMatchMedia = window.matchMedia
    originalLocalStorageDescriptor = Object.getOwnPropertyDescriptor(window, 'localStorage')
    try {
      localStorage.clear()
    } catch {
      // ignore
    }
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(async () => {
    await act(async () => {
      root.unmount()
    })
    container.remove()
    if (originalLocalStorageDescriptor) {
      Object.defineProperty(window, 'localStorage', originalLocalStorageDescriptor)
    }
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: originalMatchMedia,
    })
    vi.restoreAllMocks()
  })

  it('respects stored preference precedence over system preference', async () => {
    localStorage.setItem('civic-theme', 'light')
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: vi.fn().mockReturnValue({
        matches: true,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }),
    })

    await act(async () => {
      root.render(
        <ThemeProvider>
          <TestConsumer />
        </ThemeProvider>
      )
    })

    expect(container.querySelector('[data-testid="theme"]').textContent).toBe('light')
  })

  it('falls back to system preference when no stored preference exists', async () => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: vi.fn().mockReturnValue({
        matches: true,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }),
    })

    await act(async () => {
      root.render(
        <ThemeProvider>
          <TestConsumer />
        </ThemeProvider>
      )
    })

    expect(container.querySelector('[data-testid="theme"]').textContent).toBe('dark')
  })

  it('handles throwing localStorage getter and setItem without crashing', async () => {
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('SecurityError: storage blocked')
      },
    })
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: undefined,
    })

    await act(async () => {
      root.render(
        <ThemeProvider>
          <TestConsumer />
        </ThemeProvider>
      )
    })

    expect(container.querySelector('[data-testid="theme"]').textContent).toBe('light')

    await act(async () => {
      container.querySelector('[data-testid="set-dark"]').click()
    })
    expect(container.querySelector('[data-testid="theme"]').textContent).toBe('dark')
  })

  it('handles throwing matchMedia() and cleans up system listener on unmount', async () => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: () => {
        throw new Error('matchMedia failed')
      },
    })

    await act(async () => {
      root.render(
        <ThemeProvider>
          <TestConsumer />
        </ThemeProvider>
      )
    })
    expect(container.querySelector('[data-testid="theme"]').textContent).toBe('light')

    const removeEventListener = vi.fn()
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: vi.fn().mockReturnValue({
        matches: false,
        addEventListener: vi.fn(),
        removeEventListener,
      }),
    })

    await act(async () => {
      root.unmount()
    })
    root = createRoot(container)
    await act(async () => {
      root.render(
        <ThemeProvider>
          <TestConsumer />
        </ThemeProvider>
      )
    })
    await act(async () => {
      root.unmount()
    })
    expect(removeEventListener).toHaveBeenCalledWith('change', expect.any(Function))
  })
})
