// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { LanguageProvider, useLanguage } from './LanguageContext'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const STORAGE_KEY = 'civic-connect-language'

function TestConsumer() {
  const { language, setLanguage, t } = useLanguage()
  return (
    <div>
      <span data-testid="lang">{language}</span>
      <span data-testid="translated">{t('loadingPage')}</span>
      <button type="button" data-testid="to-hi" onClick={() => setLanguage('hi')}>
        Hindi
      </button>
      <button type="button" data-testid="to-en" onClick={() => setLanguage('en')}>
        English
      </button>
      <button type="button" data-testid="to-fr" onClick={() => setLanguage('fr')}>
        Invalid
      </button>
    </div>
  )
}

describe('LanguageContext persistence and cross-tab sync (Issue #714)', () => {
  let container
  let root

  beforeEach(() => {
    localStorage.clear()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(async () => {
    await act(async () => {
      root.unmount()
    })
    container.remove()
    localStorage.clear()
    vi.restoreAllMocks()
  })

  it('defaults to "en" when localStorage is empty or has unsupported values', async () => {
    await act(async () => {
      root.render(
        <LanguageProvider>
          <TestConsumer />
        </LanguageProvider>
      )
    })
    expect(container.querySelector('[data-testid="lang"]').textContent).toBe('en')
    expect(container.querySelector('[data-testid="translated"]').textContent).toBe('Loading page...')

    localStorage.setItem(STORAGE_KEY, 'fr')
    await act(async () => {
      root.unmount()
    })
    root = createRoot(container)
    await act(async () => {
      root.render(
        <LanguageProvider>
          <TestConsumer />
        </LanguageProvider>
      )
    })
    expect(container.querySelector('[data-testid="lang"]').textContent).toBe('en')
  })

  it('initializes from stored "hi" preference and persists setLanguage updates', async () => {
    localStorage.setItem(STORAGE_KEY, 'hi')
    await act(async () => {
      root.render(
        <LanguageProvider>
          <TestConsumer />
        </LanguageProvider>
      )
    })
    expect(container.querySelector('[data-testid="lang"]').textContent).toBe('hi')

    await act(async () => {
      container.querySelector('[data-testid="to-en"]').click()
    })
    expect(container.querySelector('[data-testid="lang"]').textContent).toBe('en')
    expect(localStorage.getItem(STORAGE_KEY)).toBe('en')

    await act(async () => {
      container.querySelector('[data-testid="to-hi"]').click()
    })
    expect(container.querySelector('[data-testid="lang"]').textContent).toBe('hi')
    expect(localStorage.getItem(STORAGE_KEY)).toBe('hi')

    // Unsupported language is ignored
    await act(async () => {
      container.querySelector('[data-testid="to-fr"]').click()
    })
    expect(container.querySelector('[data-testid="lang"]').textContent).toBe('hi')
    expect(localStorage.getItem(STORAGE_KEY)).toBe('hi')
  })

  it('synchronizes across tabs via storage events and ignores unrelated or invalid events', async () => {
    const removeSpy = vi.spyOn(window, 'removeEventListener')

    await act(async () => {
      root.render(
        <LanguageProvider>
          <TestConsumer />
        </LanguageProvider>
      )
    })
    expect(container.querySelector('[data-testid="lang"]').textContent).toBe('en')

    await act(async () => {
      window.dispatchEvent(
        new StorageEvent('storage', { key: STORAGE_KEY, newValue: 'hi' })
      )
    })
    expect(container.querySelector('[data-testid="lang"]').textContent).toBe('hi')

    // Unrelated key is ignored
    await act(async () => {
      window.dispatchEvent(
        new StorageEvent('storage', { key: 'other-key', newValue: 'en' })
      )
    })
    expect(container.querySelector('[data-testid="lang"]').textContent).toBe('hi')

    // Unsupported newValue is ignored
    await act(async () => {
      window.dispatchEvent(
        new StorageEvent('storage', { key: STORAGE_KEY, newValue: 'es' })
      )
    })
    expect(container.querySelector('[data-testid="lang"]').textContent).toBe('hi')

    await act(async () => {
      window.dispatchEvent(
        new StorageEvent('storage', { key: STORAGE_KEY, newValue: 'en' })
      )
    })
    expect(container.querySelector('[data-testid="lang"]').textContent).toBe('en')

    await act(async () => {
      root.unmount()
    })
    expect(removeSpy).toHaveBeenCalledWith('storage', expect.any(Function))
  })
})
