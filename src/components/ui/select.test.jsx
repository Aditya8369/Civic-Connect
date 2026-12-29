// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { useState } from 'react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './select'

beforeAll(() => {
  if (!Element.prototype.hasPointerCapture) {
    Element.prototype.hasPointerCapture = () => false
  }
  if (!Element.prototype.releasePointerCapture) {
    Element.prototype.releasePointerCapture = () => {}
  }
  if (!Element.prototype.scrollIntoView) {
    Element.prototype.scrollIntoView = () => {}
  }
})

function renderUncontrolledSelect({
  defaultValue,
  disabled = false,
  onValueChange = vi.fn(),
  placeholder = 'Select a category',
} = {}) {
  return render(
    <Select defaultValue={defaultValue} disabled={disabled} onValueChange={onValueChange}>
      <SelectTrigger aria-label="Category">
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          <SelectItem value="roads">Roads &amp; Potholes</SelectItem>
          <SelectItem value="water">Water Supply</SelectItem>
          <SelectItem value="lighting">Street Lighting</SelectItem>
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}

function ControlledSelect({ initialValue = '', disabled = false, onValueChange }) {
  const [value, setValue] = useState(initialValue)

  const handleChange = (next) => {
    setValue(next)
    onValueChange?.(next)
  }

  return (
    <div>
      <Select value={value} disabled={disabled} onValueChange={handleChange}>
        <SelectTrigger aria-label="Category">
          <SelectValue placeholder="Select a category" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="roads">Roads &amp; Potholes</SelectItem>
          <SelectItem value="water">Water Supply</SelectItem>
        </SelectContent>
      </Select>
      <button type="button" onClick={() => setValue('')}>
        Reset
      </button>
      <button type="button" onClick={() => setValue('water')}>
        Set Water
      </button>
    </div>
  )
}

function openSelectByPointer(trigger) {
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: 'mouse' })
  fireEvent.click(trigger)
}

describe('Select placeholder handling and accessible disabled-state styling (Issue #742)', () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  describe('A. Placeholder handling', () => {
    it('renders the placeholder when no value is selected', () => {
      renderUncontrolledSelect()

      const trigger = screen.getByRole('combobox', { name: 'Category' })
      expect(trigger).toHaveTextContent('Select a category')
      expect(trigger).toHaveAttribute('data-placeholder', '')
    })

    it('replaces the placeholder with the selected option', async () => {
      const onValueChange = vi.fn()
      renderUncontrolledSelect({ onValueChange })

      const trigger = screen.getByRole('combobox', { name: 'Category' })
      openSelectByPointer(trigger)

      const option = await screen.findByRole('option', { name: 'Water Supply' })
      fireEvent.click(option)

      await waitFor(() => {
        expect(trigger).toHaveTextContent('Water Supply')
      })
      expect(trigger).not.toHaveAttribute('data-placeholder')
      expect(onValueChange).toHaveBeenCalledWith('water')
    })

    it('does not render the placeholder as a selectable option', async () => {
      renderUncontrolledSelect()

      openSelectByPointer(screen.getByRole('combobox', { name: 'Category' }))
      await screen.findByRole('listbox')

      expect(screen.queryByRole('option', { name: 'Select a category' })).not.toBeInTheDocument()
    })

    it('supports controlled value updates and resetting to restore the placeholder', async () => {
      render(<ControlledSelect initialValue="" />)

      const trigger = screen.getByRole('combobox', { name: 'Category' })
      expect(trigger).toHaveTextContent('Select a category')

      fireEvent.click(screen.getByRole('button', { name: 'Set Water' }))
      expect(trigger).toHaveTextContent('Water Supply')

      fireEvent.click(screen.getByRole('button', { name: 'Reset' }))
      expect(trigger).toHaveTextContent('Select a category')
      expect(trigger).toHaveAttribute('data-placeholder', '')
    })

    it('handles undefined defaultValue consistently by showing the placeholder', () => {
      renderUncontrolledSelect({ defaultValue: undefined })

      const trigger = screen.getByRole('combobox', { name: 'Category' })
      expect(trigger).toHaveTextContent('Select a category')
    })
  })

  describe('B. Disabled-state styling and semantics', () => {
    it('exposes disabled semantics and opacity-50 styling on disabled SelectTrigger', () => {
      renderUncontrolledSelect({ disabled: true })

      const trigger = screen.getByRole('combobox', { name: 'Category' })
      expect(trigger).toBeDisabled()
      expect(trigger).toHaveAttribute('data-disabled', '')
      expect(trigger.className).toContain('disabled:opacity-50')
      expect(trigger.className).toContain('disabled:cursor-not-allowed')
    })

    it('does not mark an enabled SelectTrigger as disabled', () => {
      renderUncontrolledSelect({ disabled: false })

      const trigger = screen.getByRole('combobox', { name: 'Category' })
      expect(trigger).toBeEnabled()
      expect(trigger).not.toHaveAttribute('data-disabled')
    })

    it('prevents a disabled Select from opening or changing its value', () => {
      const onValueChange = vi.fn()
      renderUncontrolledSelect({ disabled: true, onValueChange })

      const trigger = screen.getByRole('combobox', { name: 'Category' })
      openSelectByPointer(trigger)
      fireEvent.keyDown(trigger, { key: 'Enter' })
      fireEvent.keyDown(trigger, { key: ' ' })

      expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
      expect(onValueChange).not.toHaveBeenCalled()
    })
  })

  describe('C. Interaction and keyboard accessibility', () => {
    it('opens via keyboard and selects an option', async () => {
      const onValueChange = vi.fn()
      renderUncontrolledSelect({ onValueChange })

      const trigger = screen.getByRole('combobox', { name: 'Category' })
      fireEvent.keyDown(trigger, { key: 'Enter' })

      const listbox = await screen.findByRole('listbox')
      expect(listbox).toBeInTheDocument()

      const roadsOption = screen.getByRole('option', { name: 'Roads & Potholes' })
      fireEvent.click(roadsOption)

      await waitFor(() => {
        expect(trigger).toHaveTextContent('Roads & Potholes')
      })
      expect(onValueChange).toHaveBeenCalledWith('roads')
    })

    it('keeps multiple Select instances independent', async () => {
      render(
        <div>
          <Select>
            <SelectTrigger aria-label="First Select">
              <SelectValue placeholder="First placeholder" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="a">Option A</SelectItem>
            </SelectContent>
          </Select>

          <Select>
            <SelectTrigger aria-label="Second Select">
              <SelectValue placeholder="Second placeholder" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="b">Option B</SelectItem>
            </SelectContent>
          </Select>
        </div>
      )

      const first = screen.getByRole('combobox', { name: 'First Select' })
      const second = screen.getByRole('combobox', { name: 'Second Select' })

      openSelectByPointer(first)
      fireEvent.click(await screen.findByRole('option', { name: 'Option A' }))

      await waitFor(() => {
        expect(first).toHaveTextContent('Option A')
      })
      expect(second).toHaveTextContent('Second placeholder')
    })
  })
})
