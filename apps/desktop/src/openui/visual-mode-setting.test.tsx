// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { OPENUI_FLAG_KEY, openuiEnabled } from './openui-surface'
import { VISUAL_MODE_DEFAULT, VISUAL_MODE_OPENUI, VisualModeSetting } from './visual-mode-setting'

/**
 * The drop-down is the reader's door to the one switch: it shows the current
 * mode, and picking the other one writes the switch's own key. The Radix
 * primitives are stubbed here — the popup's own behaviour belongs to the
 * component library, not to this page — but the value and the handler are the
 * real ones.
 */
vi.mock('@/components/ui/select', async () => {
  const { createContext, createElement, useContext } = await import('react')
  const Change = createContext<(value: string) => void>(() => undefined)

  return {
    Select: ({ children, onValueChange, value }: { children: unknown; onValueChange: (value: string) => void; value: string }) =>
      createElement(Change.Provider, { value: onValueChange }, createElement('div', { 'data-value': value }, children as never)),
    SelectContent: ({ children }: { children: unknown }) => createElement('div', null, children as never),
    SelectItem: ({ children, value }: { children: unknown; value: string }) => {
      const change = useContext(Change)

      return createElement(
        'button',
        { 'data-item': value, onClick: () => change(value), type: 'button' },
        children as never
      )
    },
    SelectTrigger: ({ children }: { children: unknown }) => createElement('div', null, children as never),
    SelectValue: () => null
  }
})

afterEach(cleanup)

beforeEach(() => {
  localStorage.clear()
})

const shown = (container: HTMLElement) => container.querySelector('[data-value]')?.getAttribute('data-value')

describe('the visual mode drop-down', () => {
  it('shows OpenUI while the switch is on', async () => {
    localStorage.setItem(OPENUI_FLAG_KEY, '1')
    const { container } = render(<VisualModeSetting />)

    await waitFor(() => expect(shown(container)).toBe(VISUAL_MODE_OPENUI))
    expect(screen.getByText('OpenUI')).toBeTruthy()
    expect(screen.getByText('Default')).toBeTruthy()
  })

  it('writes Default, and the surface reads it back', async () => {
    localStorage.setItem(OPENUI_FLAG_KEY, '1')
    const { container } = render(<VisualModeSetting />)

    screen.getByText('Default').click()

    await waitFor(() => expect(shown(container)).toBe(VISUAL_MODE_DEFAULT))
    expect(localStorage.getItem(OPENUI_FLAG_KEY)).toBe('0')
    expect(openuiEnabled()).toBe(false)
  })

  it('writes OpenUI back', async () => {
    localStorage.setItem(OPENUI_FLAG_KEY, '0')
    const { container } = render(<VisualModeSetting />)

    await waitFor(() => expect(shown(container)).toBe(VISUAL_MODE_DEFAULT))

    screen.getByText('OpenUI').click()

    await waitFor(() => expect(shown(container)).toBe(VISUAL_MODE_OPENUI))
    expect(localStorage.getItem(OPENUI_FLAG_KEY)).toBe('1')
    expect(openuiEnabled()).toBe(true)
  })
})
