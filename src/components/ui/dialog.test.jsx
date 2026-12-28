// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from './dialog'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

function TestDialog({ onOpenChange }) {
  return (
    <Dialog onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <button type="button" data-testid="open-dialog-btn">
          Open Dialog
        </button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Confirm Action</DialogTitle>
          <DialogDescription>Please confirm you want to proceed.</DialogDescription>
        </DialogHeader>
        <button type="button" data-testid="inner-action-btn">
          Proceed
        </button>
      </DialogContent>
    </Dialog>
  )
}

describe('Dialog accessibility, Escape dismissal, and focus return (Issue #740)', () => {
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

  it('opens with role="dialog" and accessible title/description, and is hidden when closed', async () => {
    await act(async () => {
      root.render(<TestDialog />)
    })

    expect(document.querySelector('[role="dialog"]')).toBeNull()

    const trigger = container.querySelector('[data-testid="open-dialog-btn"]')
    await act(async () => {
      trigger.click()
    })

    const dialog = document.querySelector('[role="dialog"]')
    expect(dialog).not.toBeNull()
    expect(dialog.textContent).toContain('Confirm Action')
    expect(dialog.textContent).toContain('Please confirm you want to proceed.')
  })

  it('closes on Escape and returns focus to the trigger button', async () => {
    const onOpenChange = vi.fn()
    await act(async () => {
      root.render(<TestDialog onOpenChange={onOpenChange} />)
    })

    const trigger = container.querySelector('[data-testid="open-dialog-btn"]')
    trigger.focus()

    await act(async () => {
      trigger.click()
    })

    const dialog = document.querySelector('[role="dialog"]')
    expect(dialog).not.toBeNull()
    expect(dialog.contains(document.activeElement)).toBe(true)

    await act(async () => {
      document.activeElement.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
      )
      await new Promise((r) => setTimeout(r, 50))
    })

    expect(document.querySelector('[role="dialog"]')).toBeNull()
    expect(onOpenChange).toHaveBeenLastCalledWith(false)
    expect(document.activeElement).toBe(trigger)
  })

  it('closes via close button and returns focus to the trigger button', async () => {
    await act(async () => {
      root.render(<TestDialog />)
    })

    const trigger = container.querySelector('[data-testid="open-dialog-btn"]')
    trigger.focus()

    await act(async () => {
      trigger.click()
    })

    const closeBtn = document.querySelector('button[aria-label="Close dialog"]')
    expect(closeBtn).not.toBeNull()

    await act(async () => {
      closeBtn.click()
      await new Promise((r) => setTimeout(r, 50))
    })

    expect(document.querySelector('[role="dialog"]')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })
})
