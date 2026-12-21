// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { seedWebappSession } from '@/test/webapp-session'

import { browserApi, type BrowserBootstrap } from './browser-transport'
import {
  BOOT_DIAL_GATE_MS,
  holdBackgroundReadsForBootDial,
  releaseBackgroundReadsForBootDial,
  resetReadPriority
} from './request-priority'

const bootstrap: BrowserBootstrap = { authRequired: true, basePath: '', privateSession: false, token: '' }

/** fetch that records the paths it was asked for and answers every one of them. */
function recordingFetch() {
  const paths: string[] = []

  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      paths.push(new URL(url, 'http://localhost').pathname)

      return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }))
    })
  )

  return paths
}

/** Let a queued read reach fetch, without waiting for the gate. */
const flush = () => new Promise(resolve => setTimeout(resolve, 0))

describe('the Webapp boot dials its socket before the shell reads anything', () => {
  beforeEach(() => {
    seedWebappSession('served-token')
    resetReadPriority()
  })

  afterEach(() => {
    releaseBackgroundReadsForBootDial()
    resetReadPriority()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('holds a background read until the dial starts', async () => {
    const paths = recordingFetch()
    holdBackgroundReadsForBootDial()

    const status = browserApi(bootstrap, { method: 'GET', path: '/api/status' })
    await flush()
    expect(paths).toEqual([])

    releaseBackgroundReadsForBootDial()
    await status
    expect(paths).toEqual(['/api/status'])
  })

  it('never holds a read the boot itself awaits before dialing', async () => {
    const paths = recordingFetch()
    holdBackgroundReadsForBootDial()

    await browserApi(bootstrap, { method: 'GET', path: '/api/gateway-connections' })

    expect(paths).toEqual(['/api/gateway-connections'])
  })

  it('lets the shell through when no dial ever starts', async () => {
    vi.useFakeTimers()
    const paths = recordingFetch()
    holdBackgroundReadsForBootDial()

    const status = browserApi(bootstrap, { method: 'GET', path: '/api/status' })
    await vi.advanceTimersByTimeAsync(BOOT_DIAL_GATE_MS)
    await status

    expect(paths).toEqual(['/api/status'])
  })

  it('is inert outside the browser host', async () => {
    const platform = await import('./platform')
    vi.spyOn(platform, 'isBrowserHostedDesktop').mockReturnValue(false)
    const paths = recordingFetch()
    holdBackgroundReadsForBootDial()

    await browserApi(bootstrap, { method: 'GET', path: '/api/status' })

    expect(paths).toEqual(['/api/status'])
  })
})
