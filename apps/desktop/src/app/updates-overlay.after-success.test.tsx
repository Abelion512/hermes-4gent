// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'
import { resetBackendUpdateWait } from '@/store/backend-update-wait'
import { $connection } from '@/store/session'
import {
  $backendUpdateApply,
  $backendUpdateStatus,
  $updateOverlayOpen,
  $updateOverlayTarget,
  reconcileApplyAfterStatus,
  resetUpdateApplyState
} from '@/store/updates'

import { UpdatesOverlay } from './updates-overlay'

vi.mock('@/app/open-session', () => ({ openSession: vi.fn() }))

vi.mock('@/hermes', async importOriginal => {
  const actual = await importOriginal<Record<string, unknown>>()

  return {
    ...actual,
    cancelHermesUpdate: vi.fn().mockResolvedValue({ cancelled: true, ok: true }),
    checkHermesUpdate: vi.fn().mockResolvedValue(null),
    getActionStatus: vi.fn().mockResolvedValue({ running: false }),
    getUpdateActiveWork: vi.fn().mockResolvedValue({ active_work: [], count: 0 }),
    updateHermes: vi.fn().mockResolvedValue({ ok: true })
  }
})

vi.mock('@/lib/update-notes', () => ({
  fetchUpdateNoteItems: vi.fn().mockResolvedValue([]),
  updateNotesSource: () => null,
  updateNotesUrl: () => null,
  updateReleaseTag: () => null
}))

/** What the follow loop writes when it gives up on a gateway that did not come back. */
const FAILED_APPLY = {
  applying: false,
  command: null,
  error: 'apply-failed',
  log: [],
  message: 'Backend update failed.',
  percent: null,
  stage: 'error'
} as const

const UPDATE_WAITING = {
  behind: 3,
  commits: [],
  fetchedAt: Date.now(),
  supported: true,
  updateAvailable: true
} as never

/** The build caught up: the update the failure was about has landed. */
const CAUGHT_UP = {
  behind: 0,
  commits: [],
  fetchedAt: Date.now(),
  supported: true,
  updateAvailable: false
} as never

function renderOverlay() {
  return render(
    <I18nProvider>
      <UpdatesOverlay />
    </I18nProvider>
  )
}

describe('the update dialog after a successful update', () => {
  beforeEach(() => {
    $connection.set({
      baseUrl: 'http://remote:8443',
      connectionId: 'remote-1',
      isFullscreen: false,
      logs: [],
      mode: 'remote',
      nativeOverlayWidth: 0,
      profile: 'default',
      token: 'tok',
      windowButtonPosition: { x: 0, y: 0 },
      wsUrl: 'ws://remote:8443/api/ws'
    } as never)
    $updateOverlayTarget.set('backend')
    $updateOverlayOpen.set(true)
    resetUpdateApplyState()
    resetBackendUpdateWait()
    $backendUpdateStatus.set(UPDATE_WAITING)
  })

  afterEach(() => {
    cleanup()
    resetUpdateApplyState()
    resetBackendUpdateWait()
    $updateOverlayOpen.set(false)
    $backendUpdateStatus.set(null)
  })

  it('shows the failure while the update is still waiting to be installed', () => {
    $backendUpdateApply.set({ ...FAILED_APPLY } as never)

    renderOverlay()

    expect(screen.getByText('Update didn’t finish')).toBeTruthy()
    expect(screen.getByText('Backend update failed.')).toBeTruthy()
    // A real failure with an update still pending is not stale: the retry belongs on screen.
    expect(reconcileApplyAfterStatus('backend', $backendUpdateStatus.get()!)).toBe(false)
    expect($backendUpdateApply.get().stage).toBe('error')
  })

  it('discards the failure once a check proves the build caught up', () => {
    $backendUpdateApply.set({ ...FAILED_APPLY } as never)
    $backendUpdateStatus.set(CAUGHT_UP)

    expect(reconcileApplyAfterStatus('backend', CAUGHT_UP)).toBe(true)
    expect($backendUpdateApply.get().stage).toBe('idle')
    expect($backendUpdateApply.get().message).toBe('')
    expect($backendUpdateApply.get().error).toBeNull()

    renderOverlay()

    expect(screen.queryByText('Update didn’t finish')).toBeNull()
    expect(screen.queryByText('Backend update failed.')).toBeNull()
    expect(screen.queryByText('Try again')).toBeNull()
  })

  it('leaves no failure behind after closing a failed attempt and opening it again', () => {
    $backendUpdateApply.set({ ...FAILED_APPLY } as never)

    renderOverlay()
    expect(screen.getByText('Update didn’t finish')).toBeTruthy()

    // What the dialog's own close path does for a terminal stage.
    $updateOverlayOpen.set(false)
    resetUpdateApplyState('backend')
    $updateOverlayOpen.set(true)

    cleanup()
    renderOverlay()

    expect(screen.queryByText('Update didn’t finish')).toBeNull()
    expect(screen.queryByText('Backend update failed.')).toBeNull()
  })

  it('settles a restart that never reports back once the build is current', () => {
    // The stage the user sat in front of: the update installed, the action endpoint never said so.
    $backendUpdateApply.set({
      ...FAILED_APPLY,
      applying: true,
      error: null,
      message: 'Restarting Hermes…',
      stage: 'restart'
    } as never)

    expect(reconcileApplyAfterStatus('backend', CAUGHT_UP)).toBe(true)
    expect($backendUpdateApply.get().stage).toBe('idle')
    expect($updateOverlayOpen.get()).toBe(false)

    cleanup()
    $updateOverlayOpen.set(true)
    renderOverlay()

    expect(screen.queryByText('Restarting Hermes…')).toBeNull()
    expect(screen.queryByText('Update didn’t finish')).toBeNull()
  })

  it('keeps waiting in the restart stage while the update is still not installed', () => {
    $backendUpdateApply.set({
      ...FAILED_APPLY,
      applying: true,
      error: null,
      message: 'Restarting Hermes…',
      stage: 'restart'
    } as never)

    expect(reconcileApplyAfterStatus('backend', UPDATE_WAITING)).toBe(false)
    expect($backendUpdateApply.get().stage).toBe('restart')
    expect($updateOverlayOpen.get()).toBe(true)
  })

  it('never clears a failure while the status itself is failing', () => {
    $backendUpdateApply.set({ ...FAILED_APPLY } as never)

    // Spelled out rather than spread from `CAUGHT_UP`: that constant is typed `never` for the
    // store's sake, and a `never` cannot be spread (TS2698).
    const failingStatus = {
      behind: 0,
      commits: [],
      fetchedAt: Date.now(),
      supported: true,
      updateAvailable: false,
      error: 'check-failed'
    } as never

    expect(reconcileApplyAfterStatus('backend', failingStatus)).toBe(false)
    expect($backendUpdateApply.get().stage).toBe('error')
  })
})
