import { useStore } from '@nanostores/react'
import { useEffect, useState } from 'react'

import { getHostMetrics, type HostMetricsResponse } from '@/api/host-metrics'
import { cn } from '@/lib/utils'
import { $currentModel, $currentUsage } from '@/store/session'

/**
 * One line under the chat composer, in the shape of a terminal status line: RAM in use, CPU
 * temperature, load average, the model this session runs and the tokens it has spent.
 *
 * Host numbers come from ``/api/host-metrics`` every ``HOST_POLL_MS`` — three small ``/proc`` reads
 * behind the route — while the model and token count come from the session store, which already
 * carries them, so neither needs a second poll. A failed host poll keeps the last good numbers: a
 * strip that blinks out on one 500 is worse than a five-second-old figure.
 *
 * The labels are bare technical tokens (RAM, TEMP, LOAD, MODEL, TOKENS) on purpose, the same way a
 * terminal status line labels them; they need no translation and the strip stays one line in every
 * locale.
 */
const HOST_POLL_MS = 5_000

/** ``1536`` → ``"1.5 GB"``, ``312`` → ``"312 MB"``. One short slot, so no decimals below a gigabyte. */
export function formatMegabytes(mb: number | null | undefined): string | null {
  if (typeof mb !== 'number' || !Number.isFinite(mb) || mb < 0) {
    return null
  }

  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.round(mb)} MB`
}

/** ``12345`` → ``"12.3k"``; ``999`` → ``"999"``. */
export function formatTokenCount(count: number | null | undefined): string | null {
  if (typeof count !== 'number' || !Number.isFinite(count) || count < 0) {
    return null
  }

  if (count >= 1_000_000) {
    return `${(count / 1_000_000).toFixed(1)}M`
  }

  return count >= 1_000 ? `${(count / 1_000).toFixed(1)}k` : String(Math.round(count))
}

export interface HermesStatusStripProps {
  className?: string
}

export function HermesStatusStrip({ className }: HermesStatusStripProps) {
  const model = useStore($currentModel)
  const usage = useStore($currentUsage)
  const [host, setHost] = useState<HostMetricsResponse | null>(null)

  useEffect(() => {
    let cancelled = false
    // Wrapped in a resolved promise: hermesApi throws synchronously when the host bridge is
    // absent (a browser tab before the bridge mounts, and every test that renders this view), and
    // that throw must land in the catch rather than escape the effect and blank the chat.
    const load = () => {
      void Promise.resolve()
        .then(() => getHostMetrics())
        .then((next) => {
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
  const modelLabel = model.trim() || '—'
  // No turn yet (a fresh chat, or an idle one) reads as unknown rather than as a confident 0.
  const tokens = usage.calls > 0 ? formatTokenCount(usage.total) ?? '—' : '—'

  const items: Array<{ label: string; value: string; title?: string }> = [
    { label: 'RAM', value: ram },
    { label: 'TEMP', value: temp },
    { label: 'LOAD', value: load },
    { label: 'MODEL', value: modelLabel, title: modelLabel },
    { label: 'TOKENS', value: tokens }
  ]

  return (
    <div
      aria-label="Hermes status"
      className={cn(
        'flex flex-wrap items-baseline gap-x-3 gap-y-1 px-3 pb-1 text-ds-micro text-ds-muted',
        className
      )}
      role="status"
    >
      {items.map((item) => (
        <span className="flex min-w-0 items-baseline gap-1" key={item.label} title={item.title}>
          <span className="opacity-60">{item.label}</span>
          <span className="truncate font-mono text-ds-body">{item.value}</span>
        </span>
      ))}
    </div>
  )
}
