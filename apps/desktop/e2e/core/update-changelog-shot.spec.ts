/**
 * The update dialog's changelog when the compare cannot be read, photographed.
 *
 * The backend answers this payload when the GitHub compare request fails (a 500, a
 * rate limit, a body over the read cap): the count is unknown (`behind: -1`) and the
 * rows come from the commits feed. `tests/hermes_cli/test_source_check.py::
 * test_a_failed_compare_still_lists_the_newest_commits` pins that producer contract;
 * this spec pins what the user sees for it — the newest commits, never a placeholder.
 *
 * The dialog is a browser-hosted renderer, so the run needs `pnpm run build:webapp`
 * (the core lane builds it) and Chromium. It writes a PNG the lane uploads as an
 * artifact: apps/desktop/test-results/core/shots/update-changelog-fallback.png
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

const SHOT = path.resolve('test-results/core/shots/update-changelog-fallback.png')

/** What `/api/hermes/update/check` answers after the compare request failed. */
const FAILED_COMPARE_CHECK = {
  behind: -1,
  branch: 'main',
  can_apply: true,
  channel_selectable: true,
  commits: [
    { at: 1_765_320_000, author: 'Abelion512', sha: '01ced18', summary: 'feat(aero): the card grammar is in the system prompt' },
    { at: 1_765_250_000, author: 'Abelion512', sha: '4da488c', summary: 'test(aero): a card caught mid-re-render is polled until its numbers settle' },
    { at: 1_765_180_000, author: 'Abelion512', sha: 'bedfe24', summary: 'fix(history): a transcript row always carries the reasoning field' },
    { at: 1_765_100_000, author: 'Abelion512', sha: 'e059c5a', summary: 'fix: name the empty changelog states instead of a placeholder row' },
    { at: 1_765_040_000, author: 'Abelion512', sha: '11724a3', summary: 'fix(openui): a table names the columns it cannot draw' }
  ],
  current_version: '1.0.5+1051.g196e7f4.dirty',
  install_method: 'git',
  message: null,
  update_available: true,
  update_command: 'hermes update'
}

async function stubUpdateCheck(page: Page): Promise<void> {
  await page.route('**/api/hermes/update/check*', route =>
    route.fulfill({ body: JSON.stringify(FAILED_COMPARE_CHECK), contentType: 'application/json', status: 200 })
  )
  // The rows below are the stubbed payload's. Public GitHub answers the dialog's release-note /
  // PR-title fetch too, and when it is reachable it replaces them, so the assertions only held on
  // a runner that could not reach GitHub.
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
            body: JSON.stringify({ action_id: 'act-shot', name: 'hermes-update', ok: true, pid: 4242 }),
            contentType: 'application/json',
            status: 200
          })
        : route.continue()
  )
}

test('the update dialog lists the newest commits when the compare failed', async () => {
  await withWebapp('update-changelog-shot', async (sandbox, _provider, browser) => {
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

      await stubUpdateCheck(page)
      await page.goto(webappLaunchLink(sandbox))
      await expect(composer(page)).toBeVisible({ timeout: 120_000 })
      await expect(page.locator('html')).toHaveAttribute('data-shell', 'portal', { timeout: 60_000 })

      // The rail's foot carries the "Update available" row; it opens the Updates window,
      // where the dialog shows what the update contains. Update buttons elsewhere start
      // the install instead of showing it.
      const railUpdate = page.getByRole('button', { name: 'Update available' }).first()
      await expect(railUpdate).toBeVisible({ timeout: 60_000 })
      await railUpdate.click()

      const dialog = page.getByRole('dialog')
      // The rows are the point of this shot; the title only proves the dialog is the one.
      await expect(dialog.getByText('The card grammar is in the system prompt')).toBeVisible({ timeout: 30_000 })
      await expect(dialog.getByText(/update available/i).first()).toBeVisible({ timeout: 30_000 })
      await expect(dialog.getByText('A transcript row always carries the reasoning field')).toBeVisible()
      await expect(dialog.getByText('A table names the columns it cannot draw')).toBeVisible()
      // The two empty states must not stand in for a list that exists.
      await expect(dialog.getByText('Could not load what changed in this update')).toHaveCount(0)
      await expect(dialog.getByText('No user-facing changes to list in this update')).toHaveCount(0)
      await expect(dialog.getByText('Improvements and fixes')).toHaveCount(0)

      fs.mkdirSync(path.dirname(SHOT), { recursive: true })
      await dialog.screenshot({ path: SHOT })
      await page.screenshot({ path: SHOT.replace(/\.png$/, '-fullpage.png') })
      expect(fs.statSync(SHOT).size, 'the dialog screenshot was written').toBeGreaterThan(10_000)
    } finally {
      await context.close()
    }
  })
})
