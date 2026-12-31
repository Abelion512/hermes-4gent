import { act, render, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type * as HermesModule from '@/hermes'
import { I18nProvider } from '@/i18n'

import { formatCelsius, formatLoad, stripWheelDelta, SystemVitalsChips } from './system-vitals-statusbar'

// The host facts the bar reads. The test owns them, so the chips are checked against numbers
// this file chose instead of whatever the machine running the suite happens to report.
const host = vi.hoisted(() => ({
  answer: true,
  facts: {
    ram_total_bytes: 8 * 1024 ** 3,
    ram_available_bytes: 5 * 1024 ** 3,
    cpu_temp_c: null as number | null,
    load_1: 0.42 as number | null
  }
}))

vi.mock('@/hermes', async importOriginal => {
  const actual = await importOriginal<typeof HermesModule>()

  return {
    ...actual,
    getLocalHardware: async () => {
      if (!host.answer) {
        throw new Error('the host did not answer')
      }

      return { ...host.facts }
    }
  }
})

function draw() {
  const { container } = render(
    <I18nProvider configClient={null} initialLocale="en">
      <SystemVitalsChips />
    </I18nProvider>
  )

  return container
}

const chip = (root: HTMLElement, item: string) =>
  root.querySelector(`[data-status-item="${item}"]`) as HTMLElement | null

afterEach(() => {
  host.answer = true
  host.facts = {
    ram_total_bytes: 8 * 1024 ** 3,
    ram_available_bytes: 5 * 1024 ** 3,
    cpu_temp_c: null,
    load_1: 0.42
  }
  vi.useRealTimers()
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
    const root = draw()

    await waitFor(() => expect(chip(root, 'system-vitals-load')).not.toBeNull())

    const load = chip(root, 'system-vitals-load')

    expect(load?.textContent?.trim()).toBe('LOAD 0.42')
    expect(load?.textContent).not.toContain('1.11')
    expect(load?.textContent).not.toContain('2.22')
  })

  it('reads RAM from the same answer, and leaves out a temperature the host cannot report', async () => {
    const root = draw()

    await waitFor(() => expect(chip(root, 'system-vitals-ram')).not.toBeNull())

    expect(chip(root, 'system-vitals-ram')?.textContent?.trim()).toBe('RAM 3.0G/8.0G')
    expect(chip(root, 'system-vitals-temp')).toBeNull()
  })

  it('keeps the numbers on the bar when the host stops answering, and does not crash', async () => {
    const root = draw()

    await waitFor(() => expect(chip(root, 'system-vitals-load')).not.toBeNull())
    expect(chip(root, 'system-vitals-load')?.textContent?.trim()).toBe('LOAD 0.42')

    host.answer = false

    vi.useFakeTimers()

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000)
    })

    expect(chip(root, 'system-vitals-load')?.textContent?.trim()).toBe('LOAD 0.42')
    expect(chip(root, 'system-vitals-ram')?.textContent?.trim()).toBe('RAM 3.0G/8.0G')
  })

  it('reads the host again after the poll interval, and draws the new numbers', async () => {
    vi.useFakeTimers()

    const root = draw()

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0)
    })

    expect(chip(root, 'system-vitals-load')?.textContent?.trim()).toBe('LOAD 0.42')

    host.facts = { ...host.facts, ram_available_bytes: 2 * 1024 ** 3, load_1: 1.5 }

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000)
    })

    expect(chip(root, 'system-vitals-load')?.textContent?.trim()).toBe('LOAD 1.50')
    expect(chip(root, 'system-vitals-ram')?.textContent?.trim()).toBe('RAM 6.0G/8.0G')
  })
})
