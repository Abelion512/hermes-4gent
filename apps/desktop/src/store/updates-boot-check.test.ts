// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const checkHermesUpdate = vi.fn()

vi.mock('@/hermes', async () => ({
  ...(await vi.importActual<Record<string, unknown>>('@/hermes')),
  checkHermesUpdate: (...args: unknown[]) => checkHermesUpdate(...args)
}))

const { startUpdatePoller, stopUpdatePoller } = await import('./updates')
const { setConnection } = await import('./session')

const REMOTE = {
  baseUrl: 'http://box:9119',
  isFullscreen: false,
  mode: 'remote' as const,
  nativeOverlayWidth: 0,
  token: 't',
  wsUrl: 'ws://box:9119',
  logs: [],
  windowButtonPosition: null
}

/** The browser host's marker, which is what `isBrowserHostedDesktop()` reads. */
const setHost = (host: 'browser' | 'electron') => {
  if (host === 'browser') {
    document.documentElement.dataset.hermesDesktopHost = 'browser'
  } else {
    delete document.documentElement.dataset.hermesDesktopHost
  }
}

/** A requestIdleCallback the test drives, so "idle" means what the test says it means. */
const idleQueue: Array<() => void> = []
const flushIdle = () => {
  for (const task of idleQueue.splice(0)) {
    task()
  }
}

describe('the boot update check', () => {
  beforeEach(() => {
    setHost('browser')
    idleQueue.length = 0
    vi.stubGlobal('requestIdleCallback', (task: () => void) => {
      idleQueue.push(task)

      return idleQueue.length
    })
    checkHermesUpdate.mockReset()
    checkHermesUpdate.mockResolvedValue({
      install_method: 'git',
      current_version: 'git.abc1234',
      behind: 0,
      update_available: false,
      can_apply: true,
      channel_selectable: false,
      update_command: 'hermes update',
      message: null
    })
    Object.defineProperty(window, 'hermesDesktop', {
      configurable: true,
      value: {
        getVersion: vi.fn().mockResolvedValue(null),
        updates: { check: vi.fn().mockResolvedValue(null), onProgress: vi.fn(() => () => {}) }
      },
      writable: true
    })
    setConnection(REMOTE)
    stopUpdatePoller()
  })

  afterEach(() => {
    stopUpdatePoller()
    vi.unstubAllGlobals()
  })

  it('does not check the backend while the browser boot is still dialing', async () => {
    startUpdatePoller()
    await Promise.resolve()

    expect(checkHermesUpdate).not.toHaveBeenCalled()

    flushIdle()
    await vi.waitFor(() => expect(checkHermesUpdate).toHaveBeenCalled())
  })

  it('keeps the Electron boot check at mount', async () => {
    setHost('electron')
    startUpdatePoller()

    await vi.waitFor(() => expect(checkHermesUpdate).toHaveBeenCalled())
  })
})
