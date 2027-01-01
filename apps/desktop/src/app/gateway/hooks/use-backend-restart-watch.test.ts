// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { BackendRestartWatchState } from '@/store/backend-restart-watch'

import { useBackendRestartWatch } from './use-backend-restart-watch'

// #26: the popup promised to say when a restart did not happen. `runGatewayRestart` notifies the
// failures it catches itself, but anything thrown before its own try block (capturing the target,
// the shared-gateway confirm) rejected this promise with nobody listening.

type StepResult = { state: BackendRestartWatchState; action: 'none' | 'restart' | 'ask' }

const mocks = vi.hoisted(() => ({
  notifyError: vi.fn(),
  restart: vi.fn<() => Promise<boolean>>(async () => true),
  step: vi.fn<(state: BackendRestartWatchState, input: unknown) => StepResult>()
}))

vi.mock('@/i18n', () => ({ translateNow: (key: string) => key }))
vi.mock('@/store/notifications', () => ({ notify: vi.fn(), notifyError: mocks.notifyError }))
vi.mock('@/store/system-actions', async () => {
  const { atom } = await import('nanostores')

  return { $gatewayRestarting: atom(false), runGatewayRestart: mocks.restart }
})
vi.mock('@/store/session', async () => {
  const { atom } = await import('nanostores')

  return { $connection: atom({ connectionId: 'conn-a' }) }
})
vi.mock('@/store/session-states', async () => {
  const { atom } = await import('nanostores')

  return { $workingSessionIds: atom<string[]>([]) }
})
vi.mock('@/store/gateway', async () => {
  const { atom } = await import('nanostores')

  return { $activeGatewayRoute: atom('main'), gatewayRouteState: () => ({ open: false }) }
})
vi.mock('@/store/backend-restart-watch', async () => {
  const { atom } = await import('nanostores')

  return {
    $backendRestartWatch: atom<BackendRestartWatchState>({
      owner: 'conn-a',
      downSince: null,
      attempts: 0,
      promptOpen: false,
      dismissed: false
    }),
    stepBackendRestartWatch: mocks.step,
    dismissBackendRestartPrompt: (state: BackendRestartWatchState) => state
  }
})

const failed = (): [unknown, string] => [
  expect.any(Error),
  'commandCenter.gatewayRestartFailed'
]

beforeEach(() => {
  mocks.step.mockReset()
  mocks.step.mockImplementation(state => ({ state, action: 'none' }))
  mocks.restart.mockReset()
  mocks.restart.mockResolvedValue(true)
  mocks.notifyError.mockReset()
})

afterEach(cleanup)

describe('useBackendRestartWatch', () => {
  it('reports a manual restart that rejects instead of dropping it', async () => {
    mocks.restart.mockRejectedValueOnce(new Error('no restart target'))
    const { result } = renderHook(() => useBackendRestartWatch())

    act(() => {
      result.current.restart()
    })

    await waitFor(() => expect(mocks.notifyError).toHaveBeenCalledTimes(1))
    expect(mocks.notifyError).toHaveBeenCalledWith(...failed())
  })

  it('reports a failure of the automatic restart the policy asks for', async () => {
    mocks.step.mockImplementation(state => ({ state, action: 'restart' }))
    mocks.restart.mockRejectedValue(new Error('confirm threw'))

    renderHook(() => useBackendRestartWatch())

    await waitFor(() => expect(mocks.notifyError).toHaveBeenCalledWith(...failed()))
  })

  it('stays quiet when the restart starts', async () => {
    mocks.step.mockImplementation(state => ({ state, action: 'restart' }))

    renderHook(() => useBackendRestartWatch())

    await waitFor(() => expect(mocks.restart).toHaveBeenCalled())
    expect(mocks.notifyError).not.toHaveBeenCalled()
  })
})