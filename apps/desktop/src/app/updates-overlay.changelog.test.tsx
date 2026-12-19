import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import type { DesktopUpdateStatus } from '@/global'
import { I18nProvider } from '@/i18n/context'
import {
  $backendUpdateStatus,
  $desktopVersion,
  $updateOverlayOpen,
  $updateOverlayTarget,
  $updateStatus
} from '@/store/updates'

import { UpdatesOverlay } from './updates-overlay'

beforeEach((): void => {
  // GitHub notes are the dialog's other source; make them unavailable so these cases
  // exercise the commit list on its own.
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ json: async () => [], ok: false, status: 503 }))
  )
})

afterEach((): void => {
  vi.unstubAllGlobals()
  cleanup()
  $updateOverlayOpen.set(false)
  $updateStatus.set(null)
  $backendUpdateStatus.set(null)
  $updateOverlayTarget.set('client')
  $desktopVersion.set(null)
})

async function openWith(status: Partial<DesktopUpdateStatus>): Promise<void> {
  $desktopVersion.set({
    appVersion: '1.0.5',
    electronVersion: '37',
    hermesRoot: '/h',
    nodeVersion: '22',
    platform: 'linux'
  })
  $updateStatus.set({ behind: 1, mechanism: 'posix-handoff', updateAvailable: true, ...status, supported: true })
  $updateOverlayTarget.set('client')
  $updateOverlayOpen.set(true)
  await act(async (): Promise<void> => {
    render(
      <I18nProvider configClient={null} initialLocale="en">
        <UpdatesOverlay />
      </I18nProvider>
    )
  })
}

const placeholder = 'Improvements and fixes'

it('lists the real commits when the commit list loads', async () => {
  await openWith({ commits: [{ sha: 'a'.repeat(40), summary: 'feat: add the changelog', author: 'ada', at: 1734566400000 }] })

  expect(screen.getByText('Add the changelog')).toBeTruthy()
  expect(screen.queryByText(placeholder)).toBeNull()
  expect(screen.queryByText('Could not load what changed in this update')).toBeNull()
  expect(screen.queryByText('No user-facing changes to list in this update')).toBeNull()
})

it('says the list could not be loaded instead of pretending it is a changelog', async () => {
  // What the backend answers when it cannot count the commits: behind -1 and no rows.
  await openWith({ behind: -1 })

  expect(screen.getByText('Could not load what changed in this update')).toBeTruthy()
  expect(screen.queryByText(placeholder)).toBeNull()
  expect(screen.queryByText('No user-facing changes to list in this update')).toBeNull()
})

it('says the list could not be read when the backend names a failed compare', async () => {
  // What a compare that failed looks like after mapping: no count, no rows, and the reason.
  await openWith({ behind: null, behindReason: 'compare-failed', commits: [] })

  expect(screen.getByText('Could not load what changed in this update')).toBeTruthy()
  expect(screen.queryByText('No user-facing changes to list in this update')).toBeNull()
  expect(screen.queryByText(placeholder)).toBeNull()
})

it('says nothing has been read yet when no check produced a list', async () => {
  await openWith({ behind: null, commits: [] })

  expect(screen.getByText('This update has not been checked yet')).toBeTruthy()
  expect(screen.queryByText('Could not load what changed in this update')).toBeNull()
  expect(screen.queryByText('No user-facing changes to list in this update')).toBeNull()
  expect(screen.queryByText(placeholder)).toBeNull()
})

it('says nothing is listable when every commit is filtered out', async () => {
  await openWith({ behind: 1, commits: [{ sha: 'b'.repeat(40), summary: 'chore: bump deps', author: 'ada', at: 1734566400000 }] })

  expect(screen.getByText('No user-facing changes to list in this update')).toBeTruthy()
  expect(screen.queryByText(placeholder)).toBeNull()
  expect(screen.queryByText('Could not load what changed in this update')).toBeNull()
})
