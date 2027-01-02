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

const submitted = async (text: string, ui_feedback: Record<string, unknown>) => {
  const calls: string[] = []
  const requestGateway = vi.fn(async (method: string) => {
    calls.push(method)

    return method === 'prompt.submit' ? { ui_feedback } : {}
  })
  const handle = await openHarness(requestGateway)

  await act(async () => {
    await handle.submitText(text)
  })

  return { calls, handle, row: handle.state().messages.at(-1) }
}

const rowText = (row: { parts?: readonly { text?: string; type: string }[] } | undefined) =>
  row?.parts?.map(part => (part.type === 'text' ? (part.text ?? '') : '')).join('') ?? ''

it('/ui goes to prompt.submit and answers as a line in the transcript, never through slash.exec', async () => {
  const { calls, row } = await submitted('/ui bad gambar 3 - foto ketiga blur', {
    action: 'bad',
    tag: 'gambar',
    target_index: 3,
    text: 'feedback sent · bad/gambar · #3'
  })

  // The gateway captures the command inside prompt.submit; the desktop never execs it.
  expect(calls).toContain('prompt.submit')
  expect(calls).not.toContain('slash.exec')
  expect(calls).not.toContain('command.dispatch')

  // One row, drawn as the command it was: the `slash:` shape the thread already renders as a mono
  // command header plus its output. Never a model-shaped answer, never a bubble of the reader's.
  expect(row).toMatchObject({ role: 'system' })
  expect(rowText(row)).toBe('slash:/ui bad gambar 3 - foto ketiga blur\nfeedback sent · bad/gambar · #3')

  // One line, one place: the answer is not also stamped into the toast slot.
  expect($notifications.get().map(entry => entry.message)).not.toContain('feedback sent · bad/gambar · #3')
})

it('/ui list shows every row the gateway sent, under a column header', async () => {
  const lines = [
    '1 Jan 17:00 · bad/layout · – · fixed · #114 · header nutupin tabel · ditutup 1 Jan 18:00',
    '1 Jan 16:00 · bad/gambar · #3 · in_progress · agen-ui · foto ketiga blur',
    '1 Jan 15:00 · bad/lambat · – · queued · – · –'
  ]
  const { row } = await submitted('/ui list', { action: 'list', lines, text: lines[0] })
  const [command, ...block] = rowText(row).split('\n')

  expect(command).toBe('slash:/ui list')
  // Every row survives: `text` carries only the first one, and the desktop used to show only that.
  const shown = block.join('\n')
  expect(shown).toContain('header nutupin tabel')
  expect(shown).toContain('foto ketiga blur')
  expect(shown).toContain('in_progress')
  expect(shown).toContain('queued')

  // One header, then one line per row.
  expect(block).toHaveLength(lines.length + 1)
  expect(block[0]).toContain('waktu')
  expect(block[0]).toContain('verdict/tag')
  expect(block[0]).toContain('catatan')
})

it('/ui stats shows all three blocks', async () => {
  const lines = [
    'claude-x: ok 3 · bad 2 · bad 40%',
    'per status: queued 1 · in_progress 1 · fixed 1 · wontfix 0',
    'tag terbanyak: layout 2, gambar 1'
  ]
  const { row } = await submitted('/ui stats', { action: 'stats', lines, text: lines[0] })

  expect(rowText(row)).toBe(`slash:/ui stats\n${lines.join('\n')}`)
})
