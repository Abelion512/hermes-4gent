import { useStore } from '@nanostores/react'
import { useEffect, useState } from 'react'

import { getSystemStats } from '@/api/system'
import type { StatusbarItem } from '@/app/shell/statusbar-controls'
import { Activity, Database, Flame } from '@/lib/icons'
import { $statusbarHiddenIds } from '@/store/statusbar-prefs'
import type { SystemStats } from '@/types/hermes'

// Host numbers on the bottom bar — RAM in use, CPU temperature, load average —
// read from /api/system/stats, the same route the System page uses. One poll
// feeds all three items, and it runs only while at least one of them is on:
// a readout nobody shows costs nothing. 5s cadence: these are numbers to
// glance at, not a heartbeat.
const POLL_MS = 5_000

/** Tooltips and menu labels. Bare technical tokens (RAM, TEMP, LOAD) need no
 *  translation, the same way the strip this replaces treated them; the sentences
 *  around them stay in English until the item earns translation keys. */
const COPY = {
  loadTitle: (load: string, cores: string) => `Load average (1 min): ${load} over ${cores} cores`,
  loadUnavailable: 'This host reports no load average',
  ramTitle: (value: string, percent: string) => `RAM in use: ${value} (${percent})`,
  ramUnavailable: 'No memory reading on this host',
  tempTitle: (celsius: string) => `CPU temperature: ${celsius}`,
  tempUnavailable: 'This host reports no CPU temperature',
  toggleLoad: 'Load average',
  toggleRam: 'RAM in use',
  toggleTemp: 'CPU temperature'
}

/** The three ids this hook contributes, in bar order. */
export const HOST_STATUS_IDS = ['host-ram', 'host-temp', 'host-load'] as const

/** Bytes → `5.0G`, the shape the local-models readout already uses. */
export function formatGigabytes(bytes: number | null | undefined): string | null {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) {
    return null
  }

  return `${(bytes / 1024 ** 3).toFixed(1)}G`
}

/** `5.0G/7.8G`, or `5.0G` when the host reports no total; `—` with no reading. */
export function ramLabel(memory: SystemStats['memory']): string {
  const used = formatGigabytes(memory?.used)

  if (!used) {
    return '—'
  }

  const total = typeof memory?.total === 'number' && memory.total > 0 ? formatGigabytes(memory.total) : null

  return total ? `${used}/${total}` : used
}

/** `52°C`, or null when the host has no usable reading: no sensor, a failed
 *  read, or a virtual sensor's `0`, which is not a real temperature. The item is
 *  hidden in that case rather than showing a made-up number. */
export function tempLabel(celsius: number | null | undefined): string | null {
  return typeof celsius === 'number' && Number.isFinite(celsius) && celsius > 0 ? `${Math.round(celsius)}°C` : null
}

/** `0.42`, the 1-minute average; `—` before the kernel reports one. */
export function loadLabel(loadAverage: readonly number[] | undefined): string {
  const oneMinute = loadAverage?.[0]

  return typeof oneMinute === 'number' && Number.isFinite(oneMinute) ? oneMinute.toFixed(2) : '—'
}

export function useHostMetricsStatusbarItems(): readonly StatusbarItem[] {
  const hiddenIds = useStore($statusbarHiddenIds)
  const shown = HOST_STATUS_IDS.some(id => !hiddenIds.includes(id))
  const [stats, setStats] = useState<SystemStats | null>(null)

  useEffect(() => {
    if (!shown) {
      return
    }

    let cancelled = false
    let timer: number | null = null

    const poll = async () => {
      // Hidden window = nobody watching; resume on visibilitychange instead of
      // spending a request per tick in the background.
      if (typeof document !== 'undefined' && document.hidden) {
        return
      }

      try {
        const next = await getSystemStats()

        if (!cancelled) {
          setStats(next)
        }
      } catch {
        // A failed poll keeps the last good numbers: a readout that blinks out
        // on one 500 is worse than a five-second-old figure.
      }

      if (!cancelled) {
        timer = window.setTimeout(() => void poll(), POLL_MS)
      }
    }

    const onVisibilityChange = () => {
      if (typeof document !== 'undefined' && !document.hidden && !cancelled) {
        if (timer !== null) {
          window.clearTimeout(timer)
          timer = null
        }

        void poll()
      }
    }

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityChange)
    }

    void poll()

    return () => {
      cancelled = true

      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange)
      }

      if (timer !== null) {
        window.clearTimeout(timer)
      }
    }
  }, [shown])

  const ram = ramLabel(stats?.memory)
  const temp = tempLabel(stats?.cpu_temp_c)
  const load = loadLabel(stats?.load_avg)
  const percent = stats?.memory?.percent
  const cores = stats?.cpu_count

  return [
    {
      icon: <Database className="size-3" />,
      id: 'host-ram',
      label: `RAM ${ram}`,
      title:
        ram === '—'
          ? COPY.ramUnavailable
          : COPY.ramTitle(ram, typeof percent === 'number' ? `${Math.round(percent)}%` : '—'),
      toggleLabel: COPY.toggleRam,
      variant: 'text'
    },
    {
      // No usable reading means no item: an empty TEMP slot on a VM is noise, and a
      // 0°C from a virtual sensor would be a lie.
      hidden: temp === null,
      icon: <Flame className="size-3" />,
      id: 'host-temp',
      label: temp === null ? 'TEMP' : `TEMP ${temp}`,
      title: temp === null ? COPY.tempUnavailable : COPY.tempTitle(temp),
      toggleLabel: COPY.toggleTemp,
      variant: 'text'
    },
    {
      icon: <Activity className="size-3" />,
      id: 'host-load',
      label: `LOAD ${load}`,
      title:
        load === '—'
          ? COPY.loadUnavailable
          : COPY.loadTitle(load, typeof cores === 'number' ? String(cores) : '—'),
      toggleLabel: COPY.toggleLoad,
      variant: 'text'
    }
  ]
}
