// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './dropdown-menu'

function renderTestMenu({
  onEdit = vi.fn(),
  onDuplicate = vi.fn(),
  onDelete = vi.fn(),
  onOpenChange = vi.fn(),
  disabledDuplicate = false,
} = {}) {
  return render(
    <div>
      <button type="button">Outside Button</button>
      <DropdownMenu onOpenChange={onOpenChange}>
        <DropdownMenuTrigger asChild>
          <button type="button">Actions</button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuLabel>Complaint Actions</DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuItem onSelect={onEdit}>Edit</DropdownMenuItem>
            <DropdownMenuItem disabled={disabledDuplicate} onSelect={onDuplicate}>
              Duplicate
            </DropdownMenuItem>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={onDelete}>Delete</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

function openMenuByPointer(trigger) {
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: 'mouse' })
  fireEvent.click(trigger)
}

describe('DropdownMenu keyboard navigation and menuitem accessibility (Issue #741)', () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  describe('A. Menu open and close behavior', () => {
    it('renders the trigger and keeps the menu initially closed', () => {
      renderTestMenu()

      const trigger = screen.getByRole('button', { name: 'Actions' })
      expect(trigger).toBeInTheDocument()
      expect(trigger).toHaveAttribute('aria-expanded', 'false')
      expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    })

    it('opens the menu on trigger click and exposes role="menu"', async () => {
      renderTestMenu()

      const trigger = screen.getByRole('button', { name: 'Actions' })
      openMenuByPointer(trigger)

      const menu = await screen.findByRole('menu')
      expect(menu).toBeInTheDocument()
      expect(trigger).toHaveAttribute('aria-expanded', 'true')
    })

    it('closes the menu when clicking the trigger again', async () => {
      renderTestMenu()

      const trigger = screen.getByRole('button', { name: 'Actions' })
      openMenuByPointer(trigger)
      await screen.findByRole('menu')

      openMenuByPointer(trigger)
      await waitFor(() => {
        expect(screen.queryByRole('menu')).not.toBeInTheDocument()
      })
      expect(trigger).toHaveAttribute('aria-expanded', 'false')
    })

    it('invokes item callback and closes the menu on item selection', async () => {
      const onEdit = vi.fn()
      renderTestMenu({ onEdit })

      openMenuByPointer(screen.getByRole('button', { name: 'Actions' }))
      const editItem = await screen.findByRole('menuitem', { name: 'Edit' })

      fireEvent.click(editItem)

      expect(onEdit).toHaveBeenCalledTimes(1)
      await waitFor(() => {
        expect(screen.queryByRole('menu')).not.toBeInTheDocument()
      })
    })

    it('closes the open menu on Escape', async () => {
      renderTestMenu()

      openMenuByPointer(screen.getByRole('button', { name: 'Actions' }))
      const menu = await screen.findByRole('menu')

      fireEvent.keyDown(menu, { key: 'Escape' })

      await waitFor(() => {
        expect(screen.queryByRole('menu')).not.toBeInTheDocument()
      })
    })

    it('dismisses the menu when clicking outside', async () => {
      renderTestMenu()

      const outside = screen.getByRole('button', { name: 'Outside Button' })
      openMenuByPointer(screen.getByRole('button', { name: 'Actions' }))
      await screen.findByRole('menu')

      fireEvent.pointerDown(outside, { button: 0, pointerType: 'mouse' })

      await waitFor(() => {
        expect(screen.queryByRole('menu')).not.toBeInTheDocument()
      })
    })
  })

  describe('B. Menuitem role semantics', () => {
    it('exposes role="menuitem" with accessible names derived from visible content', async () => {
      renderTestMenu()

      openMenuByPointer(screen.getByRole('button', { name: 'Actions' }))
      await screen.findByRole('menu')

      const items = screen.getAllByRole('menuitem')
      expect(items).toHaveLength(3)
      expect(screen.getByRole('menuitem', { name: 'Edit' })).toBeInTheDocument()
      expect(screen.getByRole('menuitem', { name: 'Duplicate' })).toBeInTheDocument()
      expect(screen.getByRole('menuitem', { name: 'Delete' })).toBeInTheDocument()
    })

    it('exposes disabled state on disabled menu items', async () => {
      renderTestMenu({ disabledDuplicate: true })

      openMenuByPointer(screen.getByRole('button', { name: 'Actions' }))
      await screen.findByRole('menu')

      const duplicateItem = screen.getByRole('menuitem', { name: 'Duplicate' })
      expect(duplicateItem).toHaveAttribute('aria-disabled', 'true')
      expect(duplicateItem).toHaveAttribute('data-disabled')
    })

    it('renders separators with role="separator" and labels without menuitem role', async () => {
      renderTestMenu()

      openMenuByPointer(screen.getByRole('button', { name: 'Actions' }))
      await screen.findByRole('menu')

      const separators = screen.getAllByRole('separator')
      expect(separators).toHaveLength(2)

      expect(screen.getByText('Complaint Actions')).toBeInTheDocument()
      expect(screen.queryByRole('menuitem', { name: 'Complaint Actions' })).not.toBeInTheDocument()
    })
  })

  describe('C. Keyboard navigation', () => {
    it('opens the menu with Enter or Space on the trigger and focuses the first item', async () => {
      renderTestMenu()

      const trigger = screen.getByRole('button', { name: 'Actions' })
      fireEvent.keyDown(trigger, { key: 'Enter' })

      const menu = await screen.findByRole('menu')
      expect(menu).toBeInTheDocument()

      const editItem = screen.getByRole('menuitem', { name: 'Edit' })
      await waitFor(() => {
        expect(document.activeElement).toBe(editItem)
      })
    })

    it('navigates items with ArrowDown, ArrowUp, Home, and End', async () => {
      renderTestMenu()

      const trigger = screen.getByRole('button', { name: 'Actions' })
      fireEvent.keyDown(trigger, { key: 'ArrowDown' })

      await screen.findByRole('menu')
      const editItem = screen.getByRole('menuitem', { name: 'Edit' })
      const duplicateItem = screen.getByRole('menuitem', { name: 'Duplicate' })
      const deleteItem = screen.getByRole('menuitem', { name: 'Delete' })

      await waitFor(() => {
        expect(document.activeElement).toBe(editItem)
      })

      fireEvent.keyDown(document.activeElement, { key: 'ArrowDown' })
      await waitFor(() => {
        expect(document.activeElement).toBe(duplicateItem)
      })

      fireEvent.keyDown(document.activeElement, { key: 'ArrowDown' })
      await waitFor(() => {
        expect(document.activeElement).toBe(deleteItem)
      })

      fireEvent.keyDown(document.activeElement, { key: 'ArrowUp' })
      await waitFor(() => {
        expect(document.activeElement).toBe(duplicateItem)
      })

      fireEvent.keyDown(document.activeElement, { key: 'End' })
      await waitFor(() => {
        expect(document.activeElement).toBe(deleteItem)
      })

      fireEvent.keyDown(document.activeElement, { key: 'Home' })
      await waitFor(() => {
        expect(document.activeElement).toBe(editItem)
      })
    })

    it('activates the focused menu item with Enter and skips disabled items', async () => {
      const onEdit = vi.fn()
      const onDuplicate = vi.fn()
      const onDelete = vi.fn()
      renderTestMenu({ onEdit, onDuplicate, onDelete, disabledDuplicate: true })

      const trigger = screen.getByRole('button', { name: 'Actions' })
      fireEvent.keyDown(trigger, { key: 'Enter' })

      await screen.findByRole('menu')
      const editItem = screen.getByRole('menuitem', { name: 'Edit' })
      const deleteItem = screen.getByRole('menuitem', { name: 'Delete' })

      await waitFor(() => {
        expect(document.activeElement).toBe(editItem)
      })

      // ArrowDown skips disabled "Duplicate" and moves to "Delete"
      fireEvent.keyDown(document.activeElement, { key: 'ArrowDown' })
      await waitFor(() => {
        expect(document.activeElement).toBe(deleteItem)
      })

      fireEvent.keyDown(deleteItem, { key: 'Enter' })

      expect(onDelete).toHaveBeenCalledTimes(1)
      expect(onDuplicate).not.toHaveBeenCalled()
      await waitFor(() => {
        expect(screen.queryByRole('menu')).not.toBeInTheDocument()
      })
    })
  })

  describe('D. Focus behavior', () => {
    it('restores focus to the trigger after Escape dismissal and allows reopening', async () => {
      renderTestMenu()

      const trigger = screen.getByRole('button', { name: 'Actions' })
      fireEvent.keyDown(trigger, { key: 'Enter' })

      const menu = await screen.findByRole('menu')
      fireEvent.keyDown(menu, { key: 'Escape' })

      await waitFor(() => {
        expect(screen.queryByRole('menu')).not.toBeInTheDocument()
        expect(document.activeElement).toBe(trigger)
      })

      // Reopen after dismissal
      fireEvent.keyDown(trigger, { key: ' ' })
      expect(await screen.findByRole('menu')).toBeInTheDocument()
    })
  })

  describe('E. Regression coverage', () => {
    it('keeps multiple DropdownMenu instances independent', async () => {
      const onFirst = vi.fn()
      const onSecond = vi.fn()

      render(
        <div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button">First Menu</button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem onSelect={onFirst}>First Action</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button">Second Menu</button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem onSelect={onSecond}>Second Action</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )

      openMenuByPointer(screen.getByRole('button', { name: 'First Menu' }))
      expect(await screen.findByRole('menuitem', { name: 'First Action' })).toBeInTheDocument()
      expect(screen.queryByRole('menuitem', { name: 'Second Action' })).not.toBeInTheDocument()

      fireEvent.click(screen.getByRole('menuitem', { name: 'First Action' }))
      expect(onFirst).toHaveBeenCalledTimes(1)
      expect(onSecond).not.toHaveBeenCalled()
    })
  })
})
