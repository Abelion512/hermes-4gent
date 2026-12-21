import { useEffect, useState } from "react";

import { useI18n } from "@/i18n";
import { api } from "@/lib/api";
import type { SessionInfo } from "@/lib/api";
import { formatMegabytes, formatTokenCount, getHostMetrics, type HostMetricsResponse } from "@/lib/api-host-metrics";

/**
 * A one-line status strip under the chat terminal, in the shape of a terminal status line:
 * RAM in use, CPU temperature, load average, the session's model and its token count.
 *
 * Two independent polls, because they change at different speeds: the host numbers every
 * `HOST_POLL_MS` (cheap `/proc` reads behind `/api/host-metrics`) and the session's model/tokens
 * every `SESSION_POLL_MS` (a SQLite read behind `/api/sessions/{id}`). Either poll failing leaves
 * the last good value on screen — a status line that blinks out on one 500 is worse than a stale
 * number for five seconds.
 */
const HOST_POLL_MS = 5_000;

const DEFAULT_LABELS = {
  ariaLabel: "Hermes status",
  ram: "RAM",
  temp: "TEMP",
  load: "LOAD",
  model: "MODEL",
  tokens: "TOKENS",
  unavailable: "—"
};
const SESSION_POLL_MS = 10_000;

export interface HermesStatusBarProps {
  /** The chat session whose model and token count the bar reports. */
  sessionId?: string | null;
}

export function HermesStatusBar({ sessionId }: HermesStatusBarProps) {
  const { t } = useI18n();
  const [host, setHost] = useState<HostMetricsResponse | null>(null);
  const [session, setSession] = useState<SessionInfo | null>(null);

  useEffect(() => {
    let cancelled = false;
    // The call is wrapped in a resolved promise so a module-level throw (a host page whose
    // `@/lib/api` is replaced wholesale, as the chat tests do) lands in the catch instead of
    // escaping the effect and taking the whole chat view down.
    const load = () => {
      Promise.resolve()
        .then(() => getHostMetrics())
        .then((next) => {
          if (!cancelled) setHost(next);
        })
        .catch(() => {});
    };
    load();
    const id = setInterval(load, HOST_POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, []);

  useEffect(() => {
    if (!sessionId) return;
    let cancelled = false;
    const load = () => {
      api
        .getSessionDetail(sessionId)
        .then((next) => {
          if (!cancelled) setSession(next);
        })
        .catch(() => {});
    };
    load();
    const id = setInterval(load, SESSION_POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [sessionId]);

  // A test or an older provider can render this without the statusBar keys; the labels are
  // technical tokens, so fall back instead of taking the whole chat view down.
  const labels = { ...DEFAULT_LABELS, ...(t.statusBar ?? {}) };
  const empty = labels.unavailable;
  const memory = host?.memory;
  const used = formatMegabytes(memory?.used_mb);
  const total = formatMegabytes(memory?.total_mb);
  const ram = used ? (total ? `${used}/${total}` : used) : empty;
  const temp = typeof host?.cpu_temp_c === "number" ? `${Math.round(host.cpu_temp_c)}°C` : empty;
  const loadOne = typeof host?.load.one === "number" ? host.load.one.toFixed(2) : empty;
  // A fetch for a session the page has since left is not this chat's model: only a row that names
  // the current session counts, so nothing has to be cleared from inside the effect.
  const current = sessionId && session?.id === sessionId ? session : null;
  const model = current?.model?.trim() || empty;
  // No session yet (fresh install, or a chat that never started): both slots stay empty rather
  // than claiming a model and a token count the session does not have.
  const tokens = current
    ? formatTokenCount((current.input_tokens ?? 0) + (current.output_tokens ?? 0)) ?? empty
    : empty;

  const items: Array<{ label: string; value: string; title?: string }> = [
    { label: labels.ram, value: ram },
    { label: labels.temp, value: temp },
    { label: labels.load, value: loadOne },
    { label: labels.model, value: model, title: model },
    { label: labels.tokens, value: tokens },
  ];

  return (
    <div
      role="status"
      aria-label={labels.ariaLabel}
      className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border/60 px-1 pt-1 text-[11px] leading-none tracking-wide text-muted-foreground"
    >
      {items.map((item) => (
        <span key={item.label} className="flex min-w-0 items-baseline gap-1" title={item.title}>
          <span className="opacity-60">{item.label}</span>
          <span className="truncate font-mono text-foreground/80">{item.value}</span>
        </span>
      ))}
    </div>
  );
}
