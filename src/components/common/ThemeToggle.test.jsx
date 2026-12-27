// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { ThemeToggle } from './ThemeToggle'
import { useTheme } from '@/contexts/ThemeContext'

vi.mock('@/contexts/ThemeContext', () => ({ useTheme: vi.fn() }))

function render(theme) {
    useTheme.mockReturnValue({ theme, setTheme: vi.fn(), toggleTheme: vi.fn() })
    return renderToStaticMarkup(<ThemeToggle />)
}

describe('ThemeToggle', () => {
    it('renders accessible listbox trigger with active theme label for all 4 themes', () => {
        expect(render('light')).toContain('aria-label="Theme selector: Civic Light"')
        expect(render('dark')).toContain('aria-label="Theme selector: Civic Dark"')
        expect(render('warm-civic')).toContain('aria-label="Theme selector: Warm Civic Parchment"')
        expect(render('high-contrast')).toContain('aria-label="Theme selector: Ultra High-Contrast Yellow/Black"')
    })

    it('exposes accessible popup listbox attributes and button type', () => {
        const html = render('warm-civic')
        expect(html).toContain('type="button"')
        expect(html).toContain('aria-haspopup="listbox"')
        expect(html).toContain('aria-expanded="false"')
    })

    it('hides decorative icons and preview swatches from screen readers', () => {
        expect(render('high-contrast')).toContain('aria-hidden="true"')
    })

    it('falls back to default Civic Light label when theme is missing or unknown', () => {
        expect(render(undefined)).toContain('aria-label="Theme selector: Civic Light"')
        expect(render('unknown-theme')).toContain('aria-label="Theme selector: Civic Light"')
    })
})

describe('ThemeToggle interactive transitions (Issue #596)', () => {
    let container
    let root

    beforeEach(() => {
        globalThis.IS_REACT_ACT_ENVIRONMENT = true
        container = document.createElement('div')
        document.body.appendChild(container)
        root = createRoot(container)
    })

    afterEach(async () => {
        if (root) {
            await act(async () => {
                root.unmount()
            })
        }
        if (container && container.parentNode) {
            container.parentNode.removeChild(container)
        }
        vi.clearAllMocks()
    })

    it('transitions from light to dark via listbox option and restores focus', async () => {
        const setTheme = vi.fn()
        useTheme.mockReturnValue({ theme: 'light', setTheme, toggleTheme: vi.fn() })

        await act(async () => {
            root.render(<ThemeToggle />)
        })

        const trigger = container.querySelector('button[aria-haspopup="listbox"]')
        expect(trigger.getAttribute('aria-expanded')).toBe('false')

        await act(async () => {
            trigger.click()
        })

        expect(trigger.getAttribute('aria-expanded')).toBe('true')
        const options = Array.from(container.querySelectorAll('[role="option"]'))
        expect(options).toHaveLength(4)

        const lightOption = options.find((el) => el.textContent.includes('Civic Light'))
        const darkOption = options.find((el) => el.textContent.includes('Civic Dark'))
        expect(lightOption.getAttribute('aria-selected')).toBe('true')
        expect(darkOption.getAttribute('aria-selected')).toBe('false')

        await act(async () => {
            darkOption.click()
        })

        expect(setTheme).toHaveBeenCalledWith('dark')
        expect(trigger.getAttribute('aria-expanded')).toBe('false')
        expect(document.activeElement).toBe(trigger)
    })

    it('transitions from dark to light via listbox option', async () => {
        const setTheme = vi.fn()
        useTheme.mockReturnValue({ theme: 'dark', setTheme, toggleTheme: vi.fn() })

        await act(async () => {
            root.render(<ThemeToggle />)
        })

        const trigger = container.querySelector('button[aria-haspopup="listbox"]')
        await act(async () => {
            trigger.click()
        })

        const lightOption = Array.from(container.querySelectorAll('[role="option"]')).find((el) =>
            el.textContent.includes('Civic Light')
        )
        await act(async () => {
            lightOption.click()
        })

        expect(setTheme).toHaveBeenCalledWith('light')
    })

    it('falls back to toggleTheme when setTheme is not provided', async () => {
        const toggleTheme = vi.fn()
        useTheme.mockReturnValue({ theme: 'light', setTheme: undefined, toggleTheme })

        await act(async () => {
            root.render(<ThemeToggle />)
        })

        const trigger = container.querySelector('button[aria-haspopup="listbox"]')
        await act(async () => {
            trigger.click()
        })

        const darkOption = Array.from(container.querySelectorAll('[role="option"]')).find((el) =>
            el.textContent.includes('Civic Dark')
        )
        await act(async () => {
            darkOption.click()
        })

        expect(toggleTheme).toHaveBeenCalledTimes(1)
    })

    it('closes the listbox on Escape and restores focus to the trigger', async () => {
        useTheme.mockReturnValue({ theme: 'light', setTheme: vi.fn(), toggleTheme: vi.fn() })

        await act(async () => {
            root.render(<ThemeToggle />)
        })

        const trigger = container.querySelector('button[aria-haspopup="listbox"]')
        await act(async () => {
            trigger.click()
        })
        expect(trigger.getAttribute('aria-expanded')).toBe('true')

        await act(async () => {
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
        })

        expect(trigger.getAttribute('aria-expanded')).toBe('false')
        expect(document.activeElement).toBe(trigger)
    })
})