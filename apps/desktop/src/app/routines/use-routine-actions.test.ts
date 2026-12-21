// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { $apiRequestScope } from '@/api/client'
import type * as HermesApi from '@/hermes'
import type { CronJob, CronRunPreview } from '@/hermes'
import { notifyError } from '@/store/notifications'
import { deferred } from '@/test/deferred'

import type { RoutineSource } from './routine-source'
import { useRoutineActions } from './use-routine-actions'

const api = vi.hoisted(() => ({
  cancelCronJobRun: vi.fn(),
  getCronRunPreview: vi.fn(),
  pauseCronJob: vi.fn(),
  resumeCronJob: vi.fn(),
  triggerCronJob: vi.fn()
}))

vi.mock('@/hermes', async importOriginal => ({ ...(await importOriginal<typeof HermesApi>()), ...api }))
vi.mock('@/store/notifications', () => ({ notify: vi.fn(), notifyError: vi.fn() }))

const brief = { id: 'job-brief', name: 'Daily brief', profile: 'default', state: 'scheduled' } as CronJob

const manifest: HermesApi.CronRunManifest = {
  acting_toolsets: ['terminal'],
  delivery: ['telegram:-100123'],
  digest: 'd1',
  model: 'test-model',
  no_agent: false,
  profile: 'default',
  provider: 'openrouter',
  script: null,
  toolsets: ['terminal'],
  withheld: [],
  workdir: null
}

const preview = (overrides: Partial<CronRunPreview> = {}): CronRunPreview => ({
  error: null,
  job_id: brief.id,
  last_manual_digest: null,
  last_scheduled_digest: null,
  manifest,
  matches_last_scheduled: null,
  paused: false,
  ...overrides
})

const source = (): RoutineSource => ({
  connectionId: null,
  createScope: profile => ({ profile }),
  error: null,
  jobs: [brief],
  loading: false,
  mutate: async <T,>(change: (isCurrent: () => boolean) => Promise<T>) => change(() => true),
  refresh: async () => undefined,
  scopeFor: job => ({ profile: job.profile ?? null })
})

const onMachine = (connectionId: string) => $apiRequestScope.set({ connectionId, profile: 'default' })

beforeEach(() => {
  window.localStorage.clear()
  onMachine('machine-a')
  api.triggerCronJob.mockResolvedValue(brief)
})

afterEach(() => {
  $apiRequestScope.set({ connectionId: null, profile: null })
  vi.clearAllMocks()
})

describe('Run now when the preview cannot answer', () => {
  it('starts nothing when the preview fails for a reason other than an older backend', async () => {
    api.getCronRunPreview.mockRejectedValue(new Error('500: Internal Server Error'))
    const { result } = renderHook(() => useRoutineActions(source()))

    await act(async () => {
      await result.current.runNow(brief)
    })

    expect(api.triggerCronJob).not.toHaveBeenCalled()
    expect(notifyError).toHaveBeenCalled()
  })

  it('still starts at once when the backend has no preview route', async () => {
    api.getCronRunPreview.mockRejectedValue(
      new Error('404: {"detail":"No such API endpoint: /api/cron/jobs/job-brief/run-preview"}')
    )
    const { result } = renderHook(() => useRoutineActions(source()))

    await act(async () => {
      await result.current.runNow(brief)
    })

    expect(api.triggerCronJob).toHaveBeenCalledTimes(1)
  })
})

describe('a run review belongs to the machine it was prepared on', () => {
  it('drops a preview that answers after the window switched machines', async () => {
    const pending = deferred<CronRunPreview>()
    api.getCronRunPreview.mockReturnValue(pending.promise)
    const { result } = renderHook(() => useRoutineActions(source()))

    let run: Promise<void> = Promise.resolve()

    act(() => {
      run = result.current.runNow(brief)
    })
    act(() => onMachine('machine-b'))
    await act(async () => {
      pending.resolve(preview())
      await run
    })

    expect(result.current.review).toBeNull()
    expect(api.triggerCronJob).not.toHaveBeenCalled()
  })

  it('starts no reviewed run after the window switched machines', async () => {
    api.getCronRunPreview.mockResolvedValue(preview({ paused: true }))
    const { result } = renderHook(() => useRoutineActions(source()))

    await act(async () => {
      await result.current.runNow(brief)
    })
    expect(result.current.review).not.toBeNull()

    act(() => onMachine('machine-b'))
    act(() => result.current.confirmReview())

    expect(api.triggerCronJob).not.toHaveBeenCalled()
  })

  it('remembers a reviewed setup per machine, not for every machine', async () => {
    api.getCronRunPreview.mockResolvedValue(preview())
    const { result } = renderHook(() => useRoutineActions(source()))

    await act(async () => {
      await result.current.runNow(brief)
    })
    act(() => result.current.confirmReview())
    await waitFor(() => expect(api.triggerCronJob).toHaveBeenCalledTimes(1))

    act(() => onMachine('machine-b'))
    await act(async () => {
      await result.current.runNow(brief)
    })

    expect(result.current.review).not.toBeNull()
    expect(api.triggerCronJob).toHaveBeenCalledTimes(1)
  })
})
