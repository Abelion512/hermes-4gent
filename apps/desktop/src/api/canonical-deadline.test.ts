import { JsonRpcGatewayClient } from '@hermes/shared'
import { afterEach, expect, test, vi } from 'vitest'

import { HermesGateway } from './client'

afterEach(() => {
  vi.restoreAllMocks()
})

test.each([60, 120])('compress follow-up spends only the remaining caller budget after %i ms', async elapsed => {
  let now = 1_000
  vi.spyOn(Date, 'now').mockImplementation(() => now)
  vi.spyOn(JsonRpcGatewayClient.prototype, 'connect').mockResolvedValue()
  const calls: Array<{ method: string; timeout?: number; signal?: AbortSignal }> = []
  const snapshot = { session_id: 's', revision: 1, execution_generation: 2, messages: [], info: {} }
  vi.spyOn(JsonRpcGatewayClient.prototype, 'request').mockImplementation(async (method, _params, timeout, signal) => {
    calls.push({ method, timeout, signal })

    if (method === 'session.mutate') {
      now += elapsed

      return { session_id: 's', revision: 2, operation: 'compress', message_count: 0 } as never
    }

    return snapshot as never
  })
  const client = new HermesGateway()
  await client.connect('ws://localhost/api/ws?native_dial=fixture&ticket=fixture')
  await client.request('session.resume', { session_id: 's', profile: 'sibling' })
  calls.length = 0
  const controller = new AbortController()

  const compression = client.request(
    'session.compress',
    { session_id: 's', profile: 'sibling' },
    100,
    controller.signal
  )

  if (elapsed < 100) {
    await expect(compression).resolves.toHaveProperty('messages')
    expect(calls).toEqual([
      { method: 'session.mutate', timeout: 100, signal: controller.signal },
      { method: 'session.resume', timeout: 40, signal: controller.signal }
    ])
  } else {
    await expect(compression).rejects.toThrow('timed out')
    expect(calls).toHaveLength(1)
  }

  client.close()
})

test('the prerequisite attachment shares the caller deadline and cancellation', async () => {
  let now = 1_000
  vi.spyOn(Date, 'now').mockImplementation(() => now)
  vi.spyOn(JsonRpcGatewayClient.prototype, 'connect').mockResolvedValue()
  const calls: Array<{ method: string; timeout?: number; signal?: AbortSignal }> = []
  vi.spyOn(JsonRpcGatewayClient.prototype, 'request').mockImplementation(async (method, _params, timeout, signal) => {
    calls.push({ method, timeout, signal })

    if (method === 'session.resume') {
      now += 60

      return { session_id: 's', revision: 1, execution_generation: 2, messages: [], info: {} } as never
    }

    return { ref: { session_id: 's' }, admission_id: 'a', status: 'queued' } as never
  })
  const client = new HermesGateway()
  await client.connect('ws://localhost/api/ws?native_dial=fixture&ticket=fixture')
  const controller = new AbortController()

  try {
    await client.request(
      'prompt.submit',
      { session_id: 's', submission_id: 'one', text: 'hello' },
      100,
      controller.signal
    )
    expect(calls).toEqual([
      { method: 'session.resume', timeout: 100, signal: controller.signal },
      { method: 'prompt.submit', timeout: 40, signal: controller.signal }
    ])
  } finally {
    client.close()
  }
})

test('a prerequisite attachment resolves the launch profile alias before preparing a mutation', async () => {
  vi.spyOn(JsonRpcGatewayClient.prototype, 'connect').mockResolvedValue()
  const calls: Array<{ method: string; params: unknown }> = []
  vi.spyOn(JsonRpcGatewayClient.prototype, 'request').mockImplementation(async (method, params) => {
    calls.push({ method, params })

    if (method === 'session.resume') {
      return {
        session_id: 's',
        revision: 3,
        execution_generation: 2,
        replay_epoch: 'named-owner',
        messages: [],
        info: { profile_name: 'work', profile_id: '/profiles/work' }
      } as never
    }

    return {
      session_id: 's',
      revision: 4,
      operation: 'branch',
      branched_session_id: 'child',
      copied_messages: 0
    } as never
  })
  const client = new HermesGateway()
  await client.connect('ws://localhost/api/ws?native_dial=fixture&ticket=fixture')

  try {
    await expect(client.request('session.branch_stored', { parent_session_id: 's' })).resolves.toMatchObject({
      session_id: 'child'
    })
    expect(calls[1]).toMatchObject({ method: 'session.mutate', params: { profile: 'work', expected_revision: 3 } })
  } finally {
    client.close()
  }
})

test('a zero timeout is no deadline on the canonical socket: the request is sent and waits (F3)', async () => {
  // onboarding.state passes 0 (NO_DEADLINE): the shared channel arms no timer for 0.
  // The canonical wrapper used to read 0 as an already-spent deadline and throw before sending, so the
  // first-run decision settled at once and the setup card covered a configured home until readiness answered.
  vi.spyOn(JsonRpcGatewayClient.prototype, 'connect').mockResolvedValue()
  const calls: Array<{ method: string; timeout?: number }> = []
  let answer: (value: unknown) => void = () => undefined

  vi.spyOn(JsonRpcGatewayClient.prototype, 'request').mockImplementation(async (method, _params, timeout) => {
    calls.push({ method, timeout })

    return new Promise(resolve => {
      answer = resolve
    }) as never
  })
  const client = new HermesGateway()
  await client.connect('ws://localhost/api/ws?native_dial=fixture&ticket=fixture')

  try {
    const state = client.request('onboarding.state', {}, 0)
    await vi.waitFor(() => expect(calls).toEqual([{ method: 'onboarding.state', timeout: 0 }]))
    answer({ run: false, eligible: false })
    await expect(state).resolves.toEqual({ run: false, eligible: false })
  } finally {
    client.close()
  }
})

test('connect forwards the per-call timeoutMs to the transport dial budget', async () => {
  // A socket that never opens: the dial can only fail by exhausting its budget, so the budget
  // named in the failure is the one the transport actually used. HermesGateway hardcodes its
  // socketFactory, so the stuck socket arrives via the global WebSocket that factory constructs;
  // the base dial timer itself runs for real. The instance default is 15 s — the per-call 20 ms
  // must win when the subclass forwards it (the boot path relies on this).
  class StuckSocket extends EventTarget {
    static readonly OPEN = 1

    readyState = 0

    send(): void {}

    close(): void {
      this.readyState = 3
    }
  }

  vi.stubGlobal('WebSocket', StuckSocket)
  const client = new HermesGateway()
  const started = Date.now()

  try {
    await expect(
      client.connect('ws://localhost/api/ws?native_dial=fixture&ticket=fixture', { timeoutMs: 20 })
    ).rejects.toThrow('20 ms')
    expect(Date.now() - started).toBeLessThan(1_000)
  } finally {
    client.close()
    vi.unstubAllGlobals()
  }
})
