// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

import type { DesktopUpdateStatus } from '@/global'
import { I18nProvider } from '@/i18n/context'
import { en } from '@/i18n/en'
import { $shellChoice } from '@/store/shell-variant'
import {
  $desktopVersion,
  $updateOverlayOpen,
  $updateOverlayTarget,
  $updateStatus
} from '@/store/updates'

import { UpdatesOverlay } from './updates-overlay'

vi.mock('@/lib/update-notes', () => ({
  fetchUpdateNotes: vi.fn().mockResolvedValue({ items: [], missing: false }),
  updateNotesSource: () => null,
  updateNotesUrl: () => null,
  updateReleaseTag: () => null
}))

afterEach((): void => {
  cleanup()
  $shellChoice.set(false)
  $updateOverlayOpen.set(false)
  $updateStatus.set(null)
  $updateOverlayTarget.set('client')
  $desktopVersion.set(null)
})

async function openWith(status: Partial<DesktopUpdateStatus>): Promise<HTMLElement> {
  $desktopVersion.set({
    appVersion: '0.21.6',
    electronVersion: '37',
    hermesRoot: '/h',
    nodeVersion: '22',
    platform: 'linux'
  })
  $updateStatus.set({ behind: 0, commits: [], mechanism: 'posix-handoff', ...status, supported: true })
  $updateOverlayTarget.set('client')
  // The count tail lives in the classic card; the portal pitch counts its own.
  $shellChoice.set(false)
  $updateOverlayOpen.set(true)
  await act(async (): Promise<void> => {
    render(
      <I18nProvider configClient={null} initialLocale="en">
        <UpdatesOverlay />
      </I18nProvider>
    )
  })

  return screen.getByRole('dialog')
}

it('counts hidden changes only when there are rows above the count', async () => {
  // Every commit was filtered out, so the card carries no rows. A "+ 3 more
  // changes included" line under an empty list would count changes the reader
  // cannot see; the body already explains why the card is empty.
  const dialog = await openWith({
    behind: 3,
    commits: [{ at: 1, author: 'alice', sha: 'aaa1111', summary: 'chore: bump deps' }],
    updateAvailable: true
  })

  expect(within(dialog).queryAllByRole('listitem')).toHaveLength(0)
  expect(dialog.textContent).not.toContain(en.updates.moreChanges(3))
  expect(within(dialog).getByText(en.updates.availableBodyNoChangelog)).toBeTruthy()
  cleanup()

  // One row and three commits behind it: the tail still counts the two hidden ones.
  const withRows = await openWith({
    behind: 3,
    commits: [
      { at: 1, author: 'alice', sha: 'bbb2222', summary: 'fix: a real change' },
      { at: 2, author: 'alice', sha: 'ccc3333', summary: 'chore: bump deps' }
    ],
    updateAvailable: true
  })

  expect(within(withRows).getAllByRole('listitem')).toHaveLength(1)
  expect(within(withRows).getByText(en.updates.moreChanges(2))).toBeTruthy()
})
