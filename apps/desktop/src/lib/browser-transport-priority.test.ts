// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { seedWebappSession } from '@/test/webapp-session'

import { browserApi, type BrowserBootstrap } from './browser-transport'
import { BACKGROUND_CONCURRENCY, backgroundReadState, resetReadPriority } from './request-priority'

const bootstrap: BrowserBootstrap = { authRequired: true, basePath: '', privateSession: false, token: '' }

const BACKGROUND_PATHS = [
  '/api/status',
  '/api/health',
  '/api/config',
  '/api/profiles',
  '/api/skills',
  '/api/tools/toolsets'
]

/** fetch that records the path it was asked for and hangs unless the path answers. */
function recordingFetch(answering: string) {
  const paths: string[] = []

  const fetchMock = vi.fn((input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const path = new URL(url, 'http://localhost').pathname
    paths.push(path)

    if (path === answering) {
      return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }))
    }

    return new Promise<Response>(() => undefined)
  })

  vi.stubGlobal('fetch', fetchMock)

  return paths
}

beforeEach(() => {
  seedWebappSession('served-token')
})

afterEach(() => {
  resetReadPriority()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('browser read priority', () => {
  it('sends a transcript read ahead of hanging background reads', async () => {
    const paths = recordingFetch('/api/sessions/sess-1/messages')

    // A boot burst that hangs: exactly the state the phone was in, six reads stuck on a busy gateway.
    for (const path of BACKGROUND_PATHS) {
      void browserApi(bootstrap, { path }).catch(() => undefined)
    }

    expect(paths).toHaveLength(BACKGROUND_CONCURRENCY)
    expect(backgroundReadState()).toEqual({ active: BACKGROUND_CONCURRENCY, queued: BACKGROUND_PATHS.length - BACKGROUND_CONCURRENCY })

    // The read the user is waiting for is not queued behind them, and it completes.
    await expect(browserApi(bootstrap, { path: '/api/sessions/sess-1/messages?limit=120' })).resolves.toEqual({ ok: true })
    expect(paths.at(-1)).toBe('/api/sessions/sess-1/messages')
  })

  it('two callers asking for the same background read share one request', async () => {
    const paths = recordingFetch('/api/health')

    const [first, second] = await Promise.all([
      browserApi(bootstrap, { path: '/api/health' }),
      browserApi(bootstrap, { path: '/api/health' })
    ])

    expect(paths).toEqual(['/api/health'])
    expect(first).toEqual(second)
  })

  it('a passive read of any path counts as background', async () => {
    const paths = recordingFetch('/api/nothing')

    for (let index = 0; index < BACKGROUND_CONCURRENCY + 2; index += 1) {
      void browserApi(bootstrap, { passive: true, path: `/api/sessions/sess-1/messages?limit=${index}` }).catch(
        () => undefined
      )
    }

    expect(paths).toHaveLength(BACKGROUND_CONCURRENCY)
  })
})
