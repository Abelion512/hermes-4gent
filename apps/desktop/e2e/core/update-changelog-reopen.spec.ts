/**
 * The update dialog's changelog across a close and a second open.
 *
 * The report this pins: the dialog showed the real changelog, the user closed it, reopened it, and
 * the list was gone (a placeholder row in older builds, an empty state in newer ones). Two causes
 * are covered here, one test each:
 *
 * 1. Opening the dialog used to force a fresh check every time. A check whose GitHub compare fails
 *    answers with no rows, so the second open had nothing to draw. Opening is not a request for a
 *    network round trip, and a failed re-read keeps the rows the last good check read
 *    (`store/updates.ts`, `lib/keep-last-changelog.ts`).
 * 2. A list that could not be read is not an empty list. The dialog now says the read failed
 *    (`lib/commit-changelog.ts: PLAIN_UNAVAILABLE_ITEM`) instead of "no user-facing changes".
 *
 * The merge itself (previous rows survive a failed re-read) is unit-tested in
 * `src/lib/keep-last-changelog.test.ts`; these specs pin what a user sees.
 *
 * Like the other core specs this drives the browser-hosted renderer, so it needs
 * `pnpm run build:webapp` (the core lane builds it). Shots land in
 * `apps/desktop/test-results/core/shots/`, which the lane uploads.
 */
import * as fs from 'node:fs'
import * as path from 'node:path'

import { expect, type Page, test } from '@playwright/test'

import { DISCOVERY_SPLASHES_SEEN, seedUiPreferences } from '../ui-preferences-seed'

import { composer, webappLaunchLink, withWebapp } from './harness'

const GUIDANCE_SEEN = {
  checkIn: 'dismissed',
  firstTimeSplash: 'seen',
  renameSplash: 'not_applicable',
  usageStatsOffer: 'cleared'
} as const

const SHOTS = path.resolve('test-results/core/shots')
const FAILED_SHOT = path.join(SHOTS, 'update-changelog-read-failed.png')

const ROWS = [
  'The card grammar is in the system prompt',
  'A transcript row always carries the reasoning field',
  'A table names the columns it cannot draw'
]

/** A check that read the changelog: a known count and its rows. */
const READ_OK = {
  behind: 3,
  branch: 'main',
  can_apply: true,
  channel_selectable: true,
  commits: ROWS.map((summary, index) => ({
    at: 1_765_320_000 - index * 60,
    author: 'Abelion512',
    sha: `01ced1${index}`,
    summary
  })),
  current_version: '1.0.5+1051.g196e7f4.dirty',
  install_method: 'git',
  message: null,
  update_available: true,
  update_command: 'hermes update'
}

/** What `/api/hermes/update/check` answers when the GitHub compare could not be read. */
const READ_FAILED = { ...READ_OK, behind: -1, behindReason: 'compare-failed', commits: [] }

async function stubUpdateCheck(page: Page, answer: (call: number) => unknown): Promise<void> {
  let calls = 0

  await page.route('**/api/hermes/update/check*', route => {
    calls += 1

    return route.fulfill({ body: JSON.stringify(answer(calls)), contentType: 'application/json', status: 200 })
  })
  await page.route('**/api/hermes/update/active-work*', route =>
    route.fulfill({ body: JSON.stringify({ active_work: [], count: 0 }), contentType: 'application/json', status: 200 })
  )
  // The dialog's Update button starts the install; the sandbox must not run one.
  await page.route(
    url => url.pathname === '/api/hermes/update',
    route =>
      route.request().method() === 'POST'
        ? route.fulfill({
            body: JSON.stringify({ action_id: 'act-reopen', name: 'hermes-update', ok: true, pid: 4242 }),
            contentType: 'application/json',
            status: 200
          })
        : route.continue()
  )
}

async function openDialog(page: Page) {
  // The rail's foot carries the "Update available" row; it opens the Updates window, where the
  // dialog shows what the update contains.
  const railUpdate = page.getByRole('button', { name: 'Update available' }).first()

  await expect(railUpdate).toBeVisible({ timeout: 60_000 })
  await railUpdate.click()

  const dialog = page.getByRole('dialog')

  await expect(dialog.getByText(ROWS[0])).toBeVisible({ timeout: 30_000 })

  return dialog
}

test('closing and reopening the dialog keeps the changelog it already read', async () => {
  await withWebapp('update-changelog-reopen', async (sandbox, _provider, browser) => {
    seedUiPreferences(
      sandbox.hermesHome,
      {
        ...DISCOVERY_SPLASHES_SEEN,
        'hermes.desktop.guidance.v1': JSON.stringify(GUIDANCE_SEEN),
        'hermes-desktop-mode-v1': 'dark',
        'hermes-desktop-tips-enabled-v1': 'false'
      },
      { overwrite: true }
    )

    const context = await browser.newContext({
      colorScheme: 'dark',
      reducedMotion: 'reduce',
      viewport: { width: 1280, height: 860 }
    })

    try {
      const page = await context.newPage()

      // The first check reads the list; every later one comes back unusable, which is the state a
      // rate-limited or slow GitHub leaves behind on the second open.
      await stubUpdateCheck(page, call => (call === 1 ? READ_OK : READ_FAILED))
      await page.goto(webappLaunchLink(sandbox))
      await expect(composer(page)).toBeVisible({ timeout: 120_000 })
      await expect(page.locator('html')).toHaveAttribute('data-shell', 'portal', { timeout: 60_000 })

      const dialog = await openDialog(page)

      await expect(dialog.getByText(ROWS[1])).toBeVisible()

      await page.keyboard.press('Escape')
      await expect(dialog).toBeHidden({ timeout: 30_000 })

      const reopened = await openDialog(page)

      // The rows are still there, and nothing pretends the update is empty.
      for (const row of ROWS) {
        await expect(reopened.getByText(row)).toBeVisible()
      }
      await expect(reopened.getByText('Could not load what changed in this update')).toHaveCount(0)
      await expect(reopened.getByText('No user-facing changes to list in this update')).toHaveCount(0)
      await expect(reopened.getByText('Improvements and fixes')).toHaveCount(0)

      fs.mkdirSync(SHOTS, { recursive: true })
      await reopened.screenshot({ path: path.join(SHOTS, 'update-changelog-reopened.png') })
    } finally {
      await context.close()
    }
  })
})

test('a list that could not be read says so instead of naming an empty update', async () => {
  await withWebapp('update-changelog-read-failed', async (sandbox, _provider, browser) => {
    seedUiPreferences(
      sandbox.hermesHome,
      {
        ...DISCOVERY_SPLASHES_SEEN,
        'hermes.desktop.guidance.v1': JSON.stringify(GUIDANCE_SEEN),
        'hermes-desktop-mode-v1': 'dark',
        'hermes-desktop-tips-enabled-v1': 'false'
      },
      { overwrite: true }
    )

    const context = await browser.newContext({
      colorScheme: 'dark',
      reducedMotion: 'reduce',
      viewport: { width: 1280, height: 860 }
    })

    try {
      const page = await context.newPage()

      await stubUpdateCheck(page, () => READ_FAILED)
      await page.goto(webappLaunchLink(sandbox))
      await expect(composer(page)).toBeVisible({ timeout: 120_000 })
      await expect(page.locator('html')).toHaveAttribute('data-shell', 'portal', { timeout: 60_000 })

      const railUpdate = page.getByRole('button', { name: 'Update available' }).first()

      await expect(railUpdate).toBeVisible({ timeout: 60_000 })
      await railUpdate.click()

      const dialog = page.getByRole('dialog')

      // The failure is named as a failure: the rows exist, this check could not read them.
      await expect(dialog.getByText('Could not load what changed in this update')).toBeVisible({ timeout: 30_000 })
      await expect(dialog.getByText('No user-facing changes to list in this update')).toHaveCount(0)
      await expect(dialog.getByText('Improvements and fixes')).toHaveCount(0)

      fs.mkdirSync(SHOTS, { recursive: true })
      await dialog.screenshot({ path: FAILED_SHOT })
      expect(fs.statSync(FAILED_SHOT).size, 'the dialog screenshot was written').toBeGreaterThan(10_000)
    } finally {
      await context.close()
    }
  })
})
