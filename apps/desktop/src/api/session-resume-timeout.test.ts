// @vitest-environment node
import { expect, test, vi } from 'vitest'

import { HermesGateway } from './client'

// A cold session.resume waits for the dial inside the request's own deadline, so the shared 30s
// budget had to cover the dial and the resume handshake. When it did not, the tile said
// "Resume failed" with "request timed out after 30s: session.resume" and the send never went out.
type GatewayUnderTest = {
  request: ReturnType<typeof vi.fn>
  requestSessionResume: (params: Record<string, unknown>) => Promise<unknown>
}

function gatewayWithRequest(...results: Array<Error | unknown>): { gateway: GatewayUnderTest; request: ReturnType<typeof vi.fn> } {
  const request = vi.fn()
  for (const result of results) {
    if (result instanceof Error) {
      request.mockRejectedValueOnce(result)
    } else {
      request.mockResolvedValueOnce(result)
    }
  }
  const gateway = Object.create(HermesGateway.prototype) as GatewayUnderTest
  gateway.request = request
  return { gateway, request }
}

test('a resume that runs out of budget is retried once with a fresh deadline', async () => {
  const { gateway, request } = gatewayWithRequest(
    new Error('request timed out after 30s: session.resume'),
    { session_id: 'session-1' },
  )

  await expect(gateway.requestSessionResume({ session_id: 'session-1', profile: 'default' })).resolves.toEqual({
    session_id: 'session-1',
  })
  expect(request).toHaveBeenCalledTimes(2)
  for (const call of request.mock.calls) {
    expect(call[0]).toBe('session.resume')
    expect(call[2]).toBeGreaterThan(30_000)
  }
})

test('a resume failure that is not a deadline is not retried', async () => {
  const { gateway, request } = gatewayWithRequest(new Error('session not found'))

  await expect(gateway.requestSessionResume({ session_id: 'gone' })).rejects.toThrow('session not found')
  expect(request).toHaveBeenCalledTimes(1)
})

test('the resume budget is longer than the shared request default', async () => {
  const { gateway, request } = gatewayWithRequest({ session_id: 'session-2' })

  await gateway.requestSessionResume({ session_id: 'session-2' })
  expect(request.mock.calls[0][2]).toBeGreaterThanOrEqual(90_000)
})

test('a resume that exhausts both attempts rejects with the last deadline error', async () => {
  const first = new Error('request timed out after 120s: session.resume')
  const second = new Error('Hermes gateway request timed out')
  const { gateway, request } = gatewayWithRequest(first, second)

  await expect(gateway.requestSessionResume({ session_id: 'session-3' })).rejects.toBe(second)
  expect(request).toHaveBeenCalledTimes(2)
})

test('a non-Error rejection is not treated as a deadline and is not retried', async () => {
  const request = vi.fn().mockRejectedValueOnce('gateway closed')
  const gateway = Object.create(HermesGateway.prototype) as GatewayUnderTest
  gateway.request = request

  await expect(gateway.requestSessionResume({ session_id: 'session-4' })).rejects.toBe('gateway closed')
  expect(request).toHaveBeenCalledTimes(1)
})

test('a resume whose dial never came up is retried once', async () => {
  const { gateway, request } = gatewayWithRequest(
    new Error('Hermes gateway is not connected'),
    { session_id: 'session-5' },
  )

  await expect(gateway.requestSessionResume({ session_id: 'session-5' })).resolves.toEqual({
    session_id: 'session-5',
  })
  expect(request).toHaveBeenCalledTimes(2)
})
