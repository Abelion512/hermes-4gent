// @vitest-environment jsdom
import { act, cleanup } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

import { $apiRequestScope } from '@/api/client'
import { $notifications } from '@/store/notifications'

import { actRender, Harness, type HarnessHandle } from './index-test-utils'

vi.mock('@/hermes', () => ({
  getHermesConfig: vi.fn(async () => ({ display: { timestamps: false } })),
  getHermesConfigDefaults: vi.fn(async () => ({})),
  getLatestSessionMessages: vi.fn(async () => ({ messages: [], session_id: 'session' })),
  getPendingMemoryWrites: vi.fn(async () => ({ items: [], write_approval: false })),
  getProfiles: vi.fn(async () => ({ profiles: [{ name: 'alpha' }] })),
  getSession: vi.fn(),
  PROMPT_SUBMIT_REQUEST_TIMEOUT_MS: 1_800_000,
  setApiRequestProfile: vi.fn(),
  transcribeAudio: vi.fn()
}))

type RequestGateway = (method: string, params?: Record<string, unknown>) => Promise<unknown>

const openHarness = async (requestGateway: RequestGateway) => {
  let handle: HarnessHandle | null = null

  await actRender(
    <Harness
      onReady={value => {
        handle = value
      }}
      refreshSessions={async () => undefined}
      requestGateway={requestGateway as never}
    />
  )

  return handle!
}

afterEach(() => {
  cleanup()
  $apiRequestScope.set({ connectionId: null, profile: null })
  vi.clearAllMocks()
})

it('/ui goes to prompt.submit and answers as a line in the transcript, never through slash.exec', async () => {
  const calls: string[] = []
  const requestGateway = vi.fn(async (method: string) => {
    calls.push(method)

    if (method === 'prompt.submit') {
      return { ui_feedback: { action: 'bad', tag: 'gambar', target_index: 3, text: 'feedback sent · bad/gambar · #3' } }
    }

    return {}
  })
  const handle = await openHarness(requestGateway)

  await act(async () => {
    await handle.submitText('/ui bad gambar 3 - foto ketiga blur')
  })

  // The gateway captures the command inside prompt.submit; the desktop never execs it.
  expect(calls).toContain('prompt.submit')
  expect(calls).not.toContain('slash.exec')
  expect(calls).not.toContain('command.dispatch')

  // The judgement is a line in the transcript now: the command the reader typed as their own row,
  // and the gateway's one-line answer under it. No mono header repeats the command token.
  const rows = handle.state().messages
  expect(rows.at(-2)).toMatchObject({
    role: 'user',
    parts: [{ type: 'text', text: '/ui bad gambar 3 - foto ketiga blur' }]
  })
  expect(rows.at(-1)).toMatchObject({
    role: 'system',
    parts: [{ type: 'text', text: 'feedback sent · bad/gambar · #3' }]
  })

  // One line, one place: the answer is not also stamped into the toast slot.
  expect($notifications.get().map(entry => entry.message)).not.toContain('feedback sent · bad/gambar · #3')
})
