import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { HostMetricsResponse } from '@/api/host-metrics'
import { $currentModel, $currentUsage } from '@/store/session'

import { formatMegabytes, formatTokenCount, HermesStatusStrip } from './hermes-status-strip'

const getHostMetrics = vi.hoisted(() => vi.fn())

vi.mock('@/api/host-metrics', () => ({
  getHostMetrics
}))

const HOST_METRICS: HostMetricsResponse = {
  cpu_temp_c: 52.4,
  load: { cores: 8, fifteen: 0.6, five: 0.5, one: 0.42 },
  memory: { available_mb: 3072, percent: 62.5, swap_used_mb: 0, total_mb: 8192, used_mb: 5120 },
  sampled_at: '2026-12-15T12:00:00+00:00'
}

beforeEach(() => {
  getHostMetrics.mockReset()
  $currentModel.set('upstage/solar-mini-4-5:free')
  $currentUsage.set({ calls: 3, input: 10_200, output: 2_100, total: 12_300 })
})

afterEach(() => {
  cleanup()
  $currentModel.set('')
  $currentUsage.set({ calls: 0, input: 0, output: 0, total: 0 })
})

describe('HermesStatusStrip', () => {
  it('renders RAM, temperature, load, model and tokens', async () => {
    getHostMetrics.mockResolvedValue(HOST_METRICS)

    render(<HermesStatusStrip />)

    await act(async () => {
      await Promise.resolve()
    })

    expect(screen.getByRole('status', { name: 'Hermes status' })).toBeTruthy()
    expect(screen.getByText('5.0 GB/8.0 GB')).toBeTruthy()
    expect(screen.getByText('52°C')).toBeTruthy()
    expect(screen.getByText('0.42')).toBeTruthy()
    expect(screen.getByText('upstage/solar-mini-4-5:free')).toBeTruthy()
    expect(screen.getByText('12.3k')).toBeTruthy()
  })

  it('shows a dash for every slot it has no value for', async () => {
    getHostMetrics.mockResolvedValue({
      cpu_temp_c: null,
      load: { cores: null, fifteen: null, five: null, one: null },
      memory: { available_mb: null, percent: null, swap_used_mb: null, total_mb: null, used_mb: null },
      sampled_at: '2026-12-15T12:00:00+00:00'
    })
    $currentModel.set('')
    $currentUsage.set({ calls: 0, input: 0, output: 0, total: 0 })

    render(<HermesStatusStrip />)

    await act(async () => {
      await Promise.resolve()
    })

    expect(screen.getAllByText('—')).toHaveLength(5)
  })

  it('keeps the last good numbers when a later poll fails', async () => {
    getHostMetrics.mockResolvedValueOnce(HOST_METRICS)

    render(<HermesStatusStrip />)

    await act(async () => {
      await Promise.resolve()
    })
    expect(screen.getByText('5.0 GB/8.0 GB')).toBeTruthy()

    getHostMetrics.mockRejectedValue(new Error('boom'))

    await act(async () => {
      await Promise.resolve()
    })
    expect(screen.getByText('5.0 GB/8.0 GB')).toBeTruthy()
  })
})

describe('status strip formatting', () => {
  it('formats megabytes with one decimal past a gigabyte', () => {
    expect(formatMegabytes(312)).toBe('312 MB')
    expect(formatMegabytes(1536)).toBe('1.5 GB')
    expect(formatMegabytes(null)).toBeNull()
  })

  it('formats token counts compactly', () => {
    expect(formatTokenCount(999)).toBe('999')
    expect(formatTokenCount(12_345)).toBe('12.3k')
    expect(formatTokenCount(2_500_000)).toBe('2.5M')
    expect(formatTokenCount(undefined)).toBeNull()
  })
})
