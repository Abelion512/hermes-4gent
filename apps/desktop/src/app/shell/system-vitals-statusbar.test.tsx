import { render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'

import { formatCelsius, formatLoad, stripWheelDelta, SystemVitalsChips } from './system-vitals-statusbar'

vi.mock('@/hermes', async importOriginal => {
  const actual = await importOriginal<typeof import('@/hermes')>()

  return {
    ...actual,
    getLocalHardware: vi.fn(async () => ({
      ram_total_bytes: 8 * 1024 ** 3,
      ram_available_bytes: 5 * 1024 ** 3,
      cpu_temp_c: null,
      load_1: 0.42,
      load_5: 1.11,
      load_15: 2.22
    }))
  }
})

describe('host readouts on the status bar', () => {
  it('writes a missing temperature as a dash instead of a number', () => {
    expect(formatCelsius(null)).toBe('—')
    expect(formatCelsius(undefined)).toBe('—')
    expect(formatCelsius(47.4)).toBe('47°C')
  })

  it('writes a load average to two places, and a missing one as a dash', () => {
    expect(formatLoad(null)).toBe('—')
    expect(formatLoad(1.234)).toBe('1.23')
  })

  it('turns a wheel notch into a horizontal step: down goes right, up goes left', () => {
    expect(stripWheelDelta({ deltaX: 0, deltaY: 120 })).toBe(120)
    expect(stripWheelDelta({ deltaX: 0, deltaY: -120 })).toBe(-120)
  })

  it('honours a trackpad’s own horizontal delta over the vertical one', () => {
    expect(stripWheelDelta({ deltaX: 90, deltaY: 4 })).toBe(90)
  })

  it('shows the 1-minute load average and nothing else in the load chip', async () => {
    render(
      <I18nProvider configClient={null} initialLocale="en">
        <SystemVitalsChips />
      </I18nProvider>
    )

    const chip = await waitFor(() => {
      const found = document.querySelector('[data-status-item="system-vitals-load"]')

      if (!found) {
        throw new Error('the load chip is not on the bar yet')
      }

      return found as HTMLElement
    })

    expect(chip.textContent?.trim()).toBe('LOAD 0.42')
    expect(chip.textContent).not.toContain('1.11')
    expect(chip.textContent).not.toContain('2.22')
  })
})
