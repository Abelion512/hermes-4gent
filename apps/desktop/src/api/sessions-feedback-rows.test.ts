// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/gateway-rpc', () => ({ isMissingRestEndpoint: () => false }))
vi.mock('@/store/transcript-tail', () => ({ pageHonorsLatestOrder: () => true, recordTranscriptTail: vi.fn() }))
vi.mock('./client', () => ({
  ambientOwnerConnectionId: vi.fn(() => 'prometheus'),
  capabilityScoped: vi.fn(),
  connectionScoped: vi.fn(() => ({})),
  getApiRequestConnection: vi.fn(() => 'prometheus'),
  getApiRequestProfile: vi.fn(() => null),
  hermesApi: vi.fn(),
  profileScoped: vi.fn(() => ({})),
  sessionMutationOwnerPin: vi.fn(() => ({})),
  sessionReadOwnerPin: vi.fn(() => ({}))
}))

const client = await import('./client')

const { getSessionMessages } = await import('./sessions')

const hermesApi = vi.mocked(client.hermesApi)

const page = (extra: Record<string, unknown> = {}) => ({
  messages: [
    { content: 'halo', role: 'user' as const, timestamp: 100 },
    { content: 'hai', role: 'assistant' as const, timestamp: 200 }
  ],
  pagination: { limit: 500, offset: 0, order: 'oldest' as const, returned: 2 },
  ...extra
})

beforeEach(() => {
  vi.clearAllMocks()
})

describe('/ui verdicts on reload', () => {
  it('draws a stored verdict back into the transcript where it happened', async () => {
    hermesApi.mockResolvedValue(
      page({
        feedback_rows: [{ answer: { action: 'ok', text: 'feedback sent · ok' }, command: '/ui ok - bagus', ts: 150 }]
      })
    )

    const result = await getSessionMessages('s1')

    expect(result.messages.map(message => message.content)).toEqual([
      'halo',
      'slash:/ui ok - bagus\nfeedback sent · ok',
      'hai'
    ])
  })

  it('keeps the answer the command gave, so the row reads as it did live', async () => {
    hermesApi.mockResolvedValue(
      page({
        feedback_rows: [
          {
            answer: { action: 'bad', tag: 'gambar', text: 'feedback sent · bad/gambar · #3' },
            command: '/ui bad gambar 3 - foto ketiga blur',
            ts: 300
          }
        ]
      })
    )

    const result = await getSessionMessages('s1')

    expect(result.messages.at(-1)?.content).toBe(
      'slash:/ui bad gambar 3 - foto ketiga blur\nfeedback sent · bad/gambar · #3'
    )
  })

  it('invents no row when the backend sends none', async () => {
    hermesApi.mockResolvedValue(page())

    const result = await getSessionMessages('s1')

    expect(result.messages).toHaveLength(2)
  })
})
