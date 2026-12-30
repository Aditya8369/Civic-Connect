// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { createRef, useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Input } from './input'

describe('Input error-state forwarding and ARIA invalidity propagation (Issue #743)', () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  describe('A. ARIA invalidity propagation', () => {
    it('renders normally without aria-invalid when omitted', () => {
      render(<Input aria-label="Full Name" />)

      const input = screen.getByRole('textbox', { name: 'Full Name' })
      expect(input).not.toHaveAttribute('aria-invalid')
    })

    it('forwards aria-invalid="true" and aria-invalid="false" to the input element', () => {
      const { rerender } = render(<Input aria-label="Email" aria-invalid="true" />)
      const input = screen.getByRole('textbox', { name: 'Email' })
      expect(input).toHaveAttribute('aria-invalid', 'true')

      rerender(<Input aria-label="Email" aria-invalid="false" />)
      expect(input).toHaveAttribute('aria-invalid', 'false')

      rerender(<Input aria-label="Email" />)
      expect(input).not.toHaveAttribute('aria-invalid')
    })

    it('forwards aria-describedby and aria-label alongside aria-invalid', () => {
      render(
        <div>
          <Input
            aria-label="Phone"
            aria-invalid={true}
            aria-describedby="phone-error"
          />
          <span id="phone-error">Invalid phone number</span>
        </div>
      )

      const input = screen.getByRole('textbox', { name: 'Phone' })
      expect(input).toHaveAttribute('aria-invalid', 'true')
      expect(input).toHaveAttribute('aria-describedby', 'phone-error')
    })
  })

  describe('B. ClassName forwarding', () => {
    it('preserves default styling classes and merges custom classes', () => {
      render(<Input aria-label="Title" className="border-red-500 custom-error" />)

      const input = screen.getByRole('textbox', { name: 'Title' })
      expect(input).toHaveClass('flex', 'h-10', 'w-full', 'rounded-lg')
      expect(input).toHaveClass('border-red-500', 'custom-error')
    })

    it('supports conditional className values', () => {
      const hasError = true
      render(<Input aria-label="Title" className={hasError ? 'ring-red-500' : undefined} />)

      const input = screen.getByRole('textbox', { name: 'Title' })
      expect(input).toHaveClass('ring-red-500')
    })
  })

  describe('C. Native prop and ref forwarding', () => {
    it('forwards id, name, type, placeholder, disabled, required, readOnly, and autoComplete', () => {
      render(
        <Input
          id="email-input"
          name="email"
          type="email"
          placeholder="you@example.com"
          disabled
          required
          readOnly
          autoComplete="email"
          aria-label="Email"
        />
      )

      const input = screen.getByRole('textbox', { name: 'Email' })
      expect(input).toHaveAttribute('id', 'email-input')
      expect(input).toHaveAttribute('name', 'email')
      expect(input).toHaveAttribute('type', 'email')
      expect(input).toHaveAttribute('placeholder', 'you@example.com')
      expect(input).toBeDisabled()
      expect(input).toBeRequired()
      expect(input).toHaveAttribute('readonly')
      expect(input).toHaveAttribute('autocomplete', 'email')
    })

    it('supports controlled value, onChange, and onBlur', () => {
      const onChange = vi.fn()
      const onBlur = vi.fn()

      function ControlledWrapper() {
        const [val, setVal] = useState('initial')
        return (
          <Input
            aria-label="Controlled"
            value={val}
            onChange={(e) => {
              setVal(e.target.value)
              onChange(e.target.value)
            }}
            onBlur={onBlur}
          />
        )
      }

      render(<ControlledWrapper />)
      const input = screen.getByRole('textbox', { name: 'Controlled' })
      expect(input).toHaveValue('initial')

      fireEvent.change(input, { target: { value: 'updated' } })
      expect(input).toHaveValue('updated')
      expect(onChange).toHaveBeenCalledWith('updated')

      fireEvent.blur(input)
      expect(onBlur).toHaveBeenCalledTimes(1)
    })

    it('supports uncontrolled defaultValue and forwards ref to the underlying input', () => {
      const ref = createRef()
      render(<Input ref={ref} aria-label="Uncontrolled" defaultValue="hello" />)

      const input = screen.getByRole('textbox', { name: 'Uncontrolled' })
      expect(input).toHaveValue('hello')
      expect(ref.current).toBe(input)
    })
  })
})
