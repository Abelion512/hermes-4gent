import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { $statusbarHiddenIds, STATUSBAR_HIDDEN_BY_DEFAULT } from '@/store/statusbar-prefs'
import type { SystemStats } from '@/types/hermes'

// One poll behind three items, every 5s, and none at all while the user has
// switched all three off: /api/system/stats samples the CPU and reads the disk,
// so a hidden readout must cost nothing.
const { getSystemStats } = vi.hoisted(() => ({ getSystemStats: vi.fn() }))

vi.mock('@/api/system', () => ({ getSystemStats }))

import { formatGigabytes, loadLabel, ramLabel, tempLabel, useHostMetricsStatusbarItems } from './host-metrics-statusbar'

const GIB = 1024 ** 3

const STATS: SystemStats = {
  arch: 'x86_64',
  cpu_count: 8,
  cpu_percent: 12.5,
  cpu_temp_c: 52.4,
  disk: { free: 100 * GIB, percent: 40, total: 200 * GIB, used: 100 * GIB },
  hermes_version: '1.0.0',
  hostname: 'host',
  load_avg: [0.42, 0.5, 0.6],
  memory: { available: 3 * GIB, percent: 37.5, total: 8 * GIB, used: 5 * GIB },
  os: 'Linux',
  os_release: '6.8.0',
  os_version: '#1 SMP',
  platform: 'Linux-6.8.0-x86_64',
  psutil: true,
  python_impl: 'CPython',
  python_version: '3.14.9',
  uptime_seconds: 3600
}

/** The labels the three items paint, in bar order. */
const labels = (items: readonly { label?: unknown }[]) => items.map(item => item.label)

describe('host metrics statusbar items', () => {
  afterEach(() => {
    getSystemStats.mockReset()
    vi.restoreAllMocks()
    $statusbarHiddenIds.set([...STATUSBAR_HIDDEN_BY_DEFAULT])
  })

  async function renderShown() {
    getSystemStats.mockResolvedValue(STATS)
    $statusbarHiddenIds.set([])

    const { result, unmount } = renderHook(() => useHostMetricsStatusbarItems())

    await waitFor(() => expect(getSystemStats).toHaveBeenCalled())

    return { result, unmount }
  }

  it('contributes RAM, TEMP and LOAD in that order', async () => {
    const { result, unmount } = await renderShown()

    expect(result.current.map(item => item.id)).toEqual(['host-ram', 'host-temp', 'host-load'])
    await waitFor(() => expect(labels(result.current)).toEqual(['RAM 5.0G/8.0G', 'TEMP 52°C', 'LOAD 0.42']))
    unmount()
  })

  it('hides the TEMP item when the host reports no usable temperature', async () => {
    getSystemStats.mockResolvedValue({ ...STATS, cpu_temp_c: null })
    $statusbarHiddenIds.set([])

    const { result, unmount } = renderHook(() => useHostMetricsStatusbarItems())

    await waitFor(() => expect(result.current[0].label).toBe('RAM 5.0G/8.0G'))
    expect(result.current[1].id).toBe('host-temp')
    expect(result.current[1].hidden).toBe(true)
    // RAM and LOAD are unaffected by a missing sensor.
    expect(result.current[0].hidden).toBeFalsy()
    expect(result.current[2].hidden).toBeFalsy()
    unmount()
  })

  it('hides the TEMP item for a virtual sensor reporting 0 degrees', async () => {
    getSystemStats.mockResolvedValue({ ...STATS, cpu_temp_c: 0 })
    $statusbarHiddenIds.set([])

    const { result, unmount } = renderHook(() => useHostMetricsStatusbarItems())

    await waitFor(() => expect(result.current[0].label).toBe('RAM 5.0G/8.0G'))
    expect(result.current[1].hidden).toBe(true)
    unmount()
  })

  it('keeps a dash for RAM and LOAD when those are missing', async () => {
    getSystemStats.mockResolvedValue({ ...STATS, load_avg: undefined, memory: undefined })
    $statusbarHiddenIds.set([])

    const { result, unmount } = renderHook(() => useHostMetricsStatusbarItems())

    await waitFor(() => expect(result.current[0].label).toBe('RAM —'))
    expect(result.current[2].label).toBe('LOAD —')
    unmount()
  })

  it('keeps the last good numbers when a later poll fails', async () => {
    const { result, unmount } = await renderShown()

    await waitFor(() => expect(labels(result.current)).toEqual(['RAM 5.0G/8.0G', 'TEMP 52°C', 'LOAD 0.42']))

    getSystemStats.mockRejectedValue(new Error('boom'))
    await act(async () => {
      await Promise.resolve()
    })

    expect(labels(result.current)).toEqual(['RAM 5.0G/8.0G', 'TEMP 52°C', 'LOAD 0.42'])
    unmount()
  })

  it('does not poll while every one of the three is hidden', async () => {
    $statusbarHiddenIds.set(['host-ram', 'host-temp', 'host-load'])

    const { unmount } = renderHook(() => useHostMetricsStatusbarItems())
    await act(async () => {})

    expect(getSystemStats).not.toHaveBeenCalled()
    unmount()
  })

  it('does not poll while the document is hidden, and resumes when it is back', async () => {
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    $statusbarHiddenIds.set([])

    const { unmount } = renderHook(() => useHostMetricsStatusbarItems())
    await act(async () => {})
    expect(getSystemStats).not.toHaveBeenCalled()

    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
    })

    await waitFor(() => expect(getSystemStats).toHaveBeenCalledTimes(1))
    unmount()
  })

  it('stops polling and removes the listener on unmount', async () => {
    const { unmount } = await renderShown()
    getSystemStats.mockClear()
    unmount()

    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
    })

    expect(getSystemStats).not.toHaveBeenCalled()
  })
})

describe('host metric formatting', () => {
  it('formats bytes as gigabytes', () => {
    expect(formatGigabytes(5 * GIB)).toBe('5.0G')
    expect(formatGigabytes(1536 * 1024 ** 2)).toBe('1.5G')
    expect(formatGigabytes(null)).toBeNull()
    expect(formatGigabytes(-1)).toBeNull()
  })

  it('shows used over total, or used alone when the host reports no total', () => {
    expect(ramLabel({ available: 1, percent: 50, total: 8 * GIB, used: 5 * GIB })).toBe('5.0G/8.0G')
    expect(ramLabel({ available: 1, percent: 50, total: 0, used: 5 * GIB })).toBe('5.0G')
    expect(ramLabel(undefined)).toBe('—')
  })

  it('rounds a temperature and refuses to invent one', () => {
    expect(tempLabel(52.4)).toBe('52°C')
    expect(tempLabel(0)).toBeNull()
    expect(tempLabel(null)).toBeNull()
    expect(tempLabel(undefined)).toBeNull()
    expect(tempLabel(Number.NaN)).toBeNull()
  })

  it('prints the 1-minute load average', () => {
    expect(loadLabel([0.4237, 1, 2])).toBe('0.42')
    expect(loadLabel([])).toBe('—')
    expect(loadLabel(undefined)).toBe('—')
  })
})
