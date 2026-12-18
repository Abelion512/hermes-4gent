import { hermesApi } from './client'

/**
 * Host numbers for the chat status strip (``GET /api/host-metrics``): RAM, load average and CPU
 * temperature. Every field is nullable because the route reports what the platform exposes — macOS
 * and Windows have no ``/proc``, and most VMs publish no thermal zone.
 */
export interface HostMemoryMetrics {
  available_mb: number | null
  percent: number | null
  swap_used_mb: number | null
  total_mb: number | null
  used_mb: number | null
}

export interface HostLoadMetrics {
  cores: number | null
  fifteen: number | null
  five: number | null
  one: number | null
}

export interface HostMetricsResponse {
  cpu_temp_c: number | null
  load: HostLoadMetrics
  memory: HostMemoryMetrics
  sampled_at: string
}

export function getHostMetrics(): Promise<HostMetricsResponse> {
  return hermesApi<HostMetricsResponse>({ path: '/api/host-metrics' })
}
