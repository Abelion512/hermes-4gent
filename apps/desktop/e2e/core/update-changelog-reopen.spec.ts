/**
 * The update dialog's changelog when the newest read failed.
 *
 * The report this pins: the dialog showed the real changelog, the user closed it, reopened it, and
 * the list was gone (a placeholder row in older builds, an empty state in newer ones). The design
 * splits the two questions the dialog asks:
 *
 * 1. "Is there an update" comes from local git (`git rev-list --count HEAD..origin/<branch>`), so a
 *    failing GitHub compare can never hide the badge or the update button.
 * 2. "What changed" comes from the compare, and has its own failure path: the last list a check
 *    could read stays on screen with the time it was read, plus one line saying the newest read
 *    failed (`hermes_cli/source_check.py: _keep_last_good`, `lib/keep-last-changelog.ts`).
 *
 * Two specs, one for each half of what the user saw:
 * - closing and reopening keeps the list, and the update is still offered;
 * - a payload whose newest read failed still shows rows, their time and the failure line, and never
 *   the template row or "no user-facing changes".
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

/** The rows a check read, as `/api/hermes/update/check` reports them. */
const COMMITS = ROWS.map((summary, index) => ({
  at: 1_765_320_000 - index * 60,
  author: 'Abelion512',
  sha: `01ced1${index}`,
  summary
}))

/** A check that read the changelog: a known count and its rows. */
const READ_OK = {
  behind: 3,
  branch: 'main',
  can_apply: true,
  channel_selectable: true,
  commits: COMMITS,
  current_version: '1.0.5+1051.g196e7f4.dirty',
  install_method: 'git',
  message: null,
  update_available: true,
  update_command: 'hermes update'
}

/** What the backend answers when the newest read failed: the last list, its time, and the reason. */
const READ_FAILED_WITH_LAST_LIST = {
  ...READ_OK,
  behindReason: 'compare-failed',
  listFailedAt: 1_765_320_000_000,
  listReadAt: 1_765_260_000_000
}

async function stubUpdateCheck(page: Page, answer: (call: number) => unknown): Promise<void> {
  let calls = 0

  await page.route('**/api/hermes/update/check*', route => {
    calls += 1

    return route.fulfill({ body: JSON.stringify(answer(calls)), contentType: 'application/json', status: 200 })
  })
  // The dialog's other source is public GitHub: release notes or merged PR titles. Left live, a
  // reachable GitHub replaces the stubbed rows and the assertions below would test the network.
  await page.route('https://api.github.com/**', route =>
    route.fulfill({ body: '[]', contentType: 'application/json', status: 200 })
  )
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

async function launch(page: Page, sandbox: Parameters<typeof webappLaunchLink>[0]): Promise<void> {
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
  await page.goto(webappLaunchLink(sandbox))
  await expect(composer(page)).toBeVisible({ timeout: 120_000 })
  await expect(page.locator('html')).toHaveAttribute('data-shell', 'portal', { timeout: 60_000 })
}

/** The rail's foot carries the "Update available" row; it opens the Updates window. */
function updateRail(page: Page) {
  return page.getByRole('button', { name: 'Update available' }).first()
}

async function openDialog(page: Page) {
  await expect(updateRail(page)).toBeVisible({ timeout: 60_000 })
  await updateRail(page).click()

  const dialog = page.getByRole('dialog')

  await expect(dialog.getByText(ROWS[0])).toBeVisible({ timeout: 30_000 })

  return dialog
}

test('closing and reopening the dialog keeps the changelog and still offers the update', async () => {
  await withWebapp('update-changelog-reopen', async (sandbox, _provider, browser) => {
    const context = await browser.newContext({
      colorScheme: 'dark',
      reducedMotion: 'reduce',
      viewport: { width: 1280, height: 860 }
    })

    try {
      const page = await context.newPage()

      // The first check reads the list; every later one comes back unusable, which is what a
      // rate-limited or slow GitHub leaves behind on the second open.
      await stubUpdateCheck(page, call => (call === 1 ? READ_OK : READ_FAILED_WITH_LAST_LIST))
      await launch(page, sandbox)

      const dialog = await openDialog(page)

      await expect(dialog.getByText(ROWS[1])).toBeVisible()

      await page.keyboard.press('Escape')
      await expect(dialog).toBeHidden({ timeout: 30_000 })

      const reopened = await openDialog(page)

      for (const row of ROWS) {
        await expect(reopened.getByText(row)).toBeVisible()
      }
      // The update is still offered: the badge is not the changelog's hostage.
      await expect(updateRail(page)).toBeVisible()
      // And nothing pretends the update is empty.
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

test('a failed read shows the last list with its time, never a template row', async () => {
  await withWebapp('update-changelog-read-failed', async (sandbox, _provider, browser) => {
    const context = await browser.newContext({
      colorScheme: 'dark',
      reducedMotion: 'reduce',
      viewport: { width: 1280, height: 860 }
    })

    try {
      const page = await context.newPage()

      await stubUpdateCheck(page, () => READ_FAILED_WITH_LAST_LIST)
      await launch(page, sandbox)

      const dialog = await openDialog(page)

      // The rows survive, and they say when they were read.
      for (const row of ROWS) {
        await expect(dialog.getByText(row)).toBeVisible()
      }
      await expect(dialog.getByText(/Changes as of \d{4}-\d{2}-\d{2} \d{2}:\d{2}/)).toBeVisible()
      // One line names the failure instead of claiming there is nothing to show.
      await expect(dialog.getByText(/newest changes could not be read/i)).toBeVisible()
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
