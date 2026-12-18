/** Wire types and fetch for GET /api/host-metrics (the status line's host half). */

import { fetchJSON } from "./api";

export interface HostMemory {
  /** Null on a platform with no ``/proc/meminfo`` (macOS, Windows). */
  available_mb: number | null;
  percent: number | null;
  swap_used_mb: number | null;
  total_mb: number | null;
  used_mb: number | null;
}

export interface HostLoad {
  cores: number | null;
  fifteen: number | null;
  five: number | null;
  one: number | null;
}

export interface HostMetricsResponse {
  /** Null when no thermal zone is readable (most VMs). */
  cpu_temp_c: number | null;
  load: HostLoad;
  memory: HostMemory;
  sampled_at: string;
}

export function getHostMetrics(): Promise<HostMetricsResponse> {
  return fetchJSON<HostMetricsResponse>("/api/host-metrics");
}

/** ``1536`` → ``"1.5 GB"``, ``312`` → ``"312 MB"``: the status line has one short slot. */
export function formatMegabytes(mb: number | null | undefined): string | null {
  if (typeof mb !== "number" || !Number.isFinite(mb) || mb < 0) return null;
  if (mb >= 1024) return `${(mb / 1024).toFixed(1)} GB`;
  return `${Math.round(mb)} MB`;
}

/** ``12345`` → ``"12.3k"``; ``999`` → ``"999"``. Token counts get one slot too. */
export function formatTokenCount(count: number | null | undefined): string | null {
  if (typeof count !== "number" || !Number.isFinite(count) || count < 0) return null;
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1)}M`;
  if (count >= 1_000) return `${(count / 1_000).toFixed(1)}k`;
  return String(Math.round(count));
}
