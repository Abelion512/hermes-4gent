import { useEffect, useState } from 'react'

import { getHostMetrics, type HostMetricsResponse } from '@/api/host-metrics'
import { cn } from '@/lib/utils'

/**
 * The machine readouts — RAM in use, CPU temperature, load average — as one compact cluster: the
 * shape of a terminal status line, on the status bar's own row where the bar exists (portal shell,
 * status bar open) and on its own line under the composer everywhere else (classic shell, compact
 * widths where the bar is off screen).
 *
 * Host numbers come from ``/api/host-metrics`` every ``HOST_POLL_MS`` — three small ``/proc`` reads
 * behind the route — so nothing here polls a second endpoint. A failed poll keeps the last good
 * numbers: a cluster that blinks out on one 500 is worse than a five-second-old figure.
 *
 * The labels are bare technical tokens (RAM, TEMP, LOAD) on purpose, the same way a terminal status
 * line labels them; they need no translation and the cluster stays one line in every locale.
 *
 * The model and the token count used to sit here too. They are already in sight without this
 * cluster — the model in the composer's own model control, the token count (cache included) in
 * Hermes's own usage readout — so they left it, and what remains is the three numbers that describe
 * the machine the chat runs on.
 */
const HOST_POLL_MS = 5_000

/** ``1536`` → ``"1.5 GB"``, ``312`` → ``"312 MB"``. One short slot, so no decimals below a gigabyte. */
export function formatMegabytes(mb: number | null | undefined): string | null {
  if (typeof mb !== 'number' || !Number.isFinite(mb) || mb < 0) {
    return null
  }

  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.round(mb)} MB`
}

export interface HermesStatusStripProps {
  className?: string
}

export function HermesStatusStrip({ className }: HermesStatusStripProps) {
  const [host, setHost] = useState<HostMetricsResponse | null>(null)

  useEffect(() => {
    let cancelled = false
    // Wrapped in a resolved promise: hermesApi throws synchronously when the host bridge is
    // absent (a browser tab before the bridge mounts, and every test that renders this view), and
    // that throw must land in the catch rather than escape the effect and blank the chat.
    const load = () => {
      void Promise.resolve()
        .then(() => getHostMetrics())
        .then(next => {
          if (!cancelled) {
            setHost(next)
          }
        })
        .catch(() => {
          /* keep the last good numbers */
        })
    }

    load()
    const timer = setInterval(load, HOST_POLL_MS)

    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [])

  const used = formatMegabytes(host?.memory.used_mb)
  const total = formatMegabytes(host?.memory.total_mb)
  const ram = used ? (total ? `${used}/${total}` : used) : '—'
  const temp = typeof host?.cpu_temp_c === 'number' ? `${Math.round(host.cpu_temp_c)}°C` : '—'
  const load = typeof host?.load.one === 'number' ? host.load.one.toFixed(2) : '—'

  // Left to right, most useful first: the narrow-width rule drops from the end (portal-status-bar.css),
  // so RAM is the readout that survives the longest.
  const items: Array<{ id: 'ram' | 'temp' | 'load'; label: string; value: string }> = [
    { id: 'ram', label: 'RAM', value: ram },
    { id: 'temp', label: 'TEMP', value: temp },
    { id: 'load', label: 'LOAD', value: load }
  ]

  return (
    <div
      aria-label="Hermes status"
      className={cn('flex flex-wrap items-baseline gap-x-3 gap-y-1 px-3 pb-1 text-ds-micro text-ds-muted', className)}
      data-slot="hermes-status-strip"
      role="status"
    >
      {items.map(item => (
        <span className="flex min-w-0 items-baseline gap-1" data-strip-item={item.id} key={item.id}>
          <span className="opacity-60">{item.label}</span>
          <span className="truncate font-mono text-ds-body">{item.value}</span>
        </span>
      ))}
    </div>
  )
}
