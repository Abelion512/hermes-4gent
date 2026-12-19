/**
 * The update dialog after the update actually lands.
 *
 * The report this pins: the update succeeded, and the popup still showed the failure state
 * ("Update didn't finish" / "Backend update failed."). The failure is written by the follow loop
 * when the gateway is slow to come back, and nothing cleared it once the build caught up.
 *
 * This spec drives the real success path in the browser-hosted renderer: the update action is
 * started, its status reports a clean exit, the backend then answers the check with the build
 * caught up. The dialog must close itself, the failure text must be gone from the page, and the
 * rail must stop offering an update. `src/app/updates-overlay.after-success.test.tsx` covers the
 * other two orders (a failure the next check proves stale, and close then reopen).
 *
 * Needs `pnpm run build:webapp` (the core lane builds it). The shot lands in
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

const SHOT = path.resolve('test-results/core/shots/update-after-success.png')

interface MockState {
  /** Exit code the update action reports for the attempt being run. */
  exitCode: number
  running: boolean
  /** The action endpoint stops answering after the install starts: the restart gap. */
  silent: boolean
  started: number
}

const UPDATE_AVAILABLE_CHECK = {
  behind: 3,
  branch: 'main',
  can_apply: true,
  channel_selectable: true,
  commits: [
    { at: 1_760_000_000, author: 'Abelion512', sha: '1111111', summary: 'fix: keep active turns visible during the wait' },
    { at: 1_759_999_000, author: 'Abelion512', sha: '2222222', summary: 'feat: allow cancelling the pre-pause wait' }
  ],
  current_version: '0.23.6+10',
  install_method: 'git',
  message: '3 updates available.',
  update_available: true,
  update_command: 'hermes update'
}

async function installRoutes(page: Page, state: MockState): Promise<void> {
  await page.route('**/api/hermes/update/check*', route =>
    route.fulfill({
      body: JSON.stringify(
        state.exitCode === 0 && !state.running
          ? { ...UPDATE_AVAILABLE_CHECK, behind: 0, commits: [], update_available: false }
          : UPDATE_AVAILABLE_CHECK
      ),
      contentType: 'application/json',
      status: 200
    })
  )
  // The dialog's other source is public GitHub: release notes or merged PR titles. Left live, a
  // reachable GitHub replaces the stubbed rows and the assertions below would test the network.
  await page.route('https://api.github.com/**', route =>
    route.fulfill({ body: '[]', contentType: 'application/json', status: 200 })
  )
  await page.route('**/api/hermes/update/active-work*', route =>
    route.fulfill({ body: JSON.stringify({ active_work: [], count: 0 }), contentType: 'application/json', status: 200 })
  )
  await page.route(
    url => url.pathname === '/api/hermes/update',
    route => {
      if (route.request().method() !== 'POST') {
        return route.continue()
      }

      state.running = true
      state.started += 1

      return route.fulfill({
        body: JSON.stringify({ action_id: 'act-e2e-success', name: 'hermes-update', ok: true, pid: 4242 }),
        contentType: 'application/json',
        status: 200
      })
    }
  )
  await page.route('**/api/actions/hermes-update/status*', route => {
    if (state.silent) {
      // The gateway restarted and never answers the action endpoint again.
      return route.fulfill({ body: '{"detail":"gateway restarting"}', contentType: 'application/json', status: 503 })
    }

    if (state.running) {
      return route.fulfill({
        body: JSON.stringify({
          action_id: 'act-e2e-success',
          can_cancel: true,
          exit_code: null,
          lines: ['=== hermes-update started ===', '  pulling main'],
          name: 'hermes-update',
          pid: 4242,
          running: true,
          waiting_for_idle: false
        }),
        contentType: 'application/json',
        status: 200
      })
    }

    return route.fulfill({
      body: JSON.stringify({
        action_id: 'act-e2e-success',
        can_cancel: false,
        exit_code: state.exitCode,
        lines: state.exitCode === 0 ? ['✓ Update complete!'] : ['✗ Update failed'],
        name: 'hermes-update',
        pid: null,
        running: false,
        waiting_for_idle: false
      }),
      contentType: 'application/json',
      status: 200
    })
  })
}

test('an update that succeeded closes the dialog and leaves no failure text behind', async () => {
  await withWebapp('update-after-success', async (sandbox, _provider, browser) => {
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
      const state: MockState = { exitCode: 0, running: false, silent: false, started: 0 }

      await installRoutes(page, state)
      await page.goto(webappLaunchLink(sandbox))
      await expect(composer(page)).toBeVisible({ timeout: 120_000 })
      await expect(page.locator('html')).toHaveAttribute('data-shell', 'portal', { timeout: 60_000 })

      const railUpdate = page.getByRole('button', { name: 'Update available' }).first()

      await expect(railUpdate).toBeVisible({ timeout: 60_000 })
      await railUpdate.click()

      const dialog = page.getByRole('dialog')

      await expect(dialog.getByText(/update available/i).first()).toBeVisible({ timeout: 30_000 })

      // Start the install, then let the action finish cleanly: the update landed.
      await dialog.getByRole('button', { name: /^update/i }).first().click()
      state.running = false

      // The dialog closes itself on success.
      await expect(dialog).toBeHidden({ timeout: 60_000 })

      // And nothing on the page still claims the update failed.
      await expect(page.getByText('Update didn’t finish')).toHaveCount(0)
      await expect(page.getByText('Backend update failed.')).toHaveCount(0)
      await expect(page.getByText(/didn’t come back online/i)).toHaveCount(0)
      // The rail stops offering an update once the check reports the build caught up.
      await expect(page.getByRole('button', { name: 'Update available' })).toHaveCount(0, { timeout: 60_000 })

      fs.mkdirSync(path.dirname(SHOT), { recursive: true })
      await page.screenshot({ path: SHOT })
      expect(fs.statSync(SHOT).size, 'the after-success screenshot was written').toBeGreaterThan(10_000)

      // A reload must not bring the failure back by re-attaching to the finished action.
      await page.reload()
      await expect(composer(page)).toBeVisible({ timeout: 120_000 })
      await expect(page.getByText('Update didn’t finish')).toHaveCount(0)
      await expect(page.getByText('Backend update failed.')).toHaveCount(0)
    } finally {
      await context.close()
    }
  })
})

test('a failed attempt that is retried and succeeds leaves no failure behind', async () => {
  await withWebapp('update-retry-success', async (sandbox, _provider, browser) => {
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
      // First attempt exits non-zero, the retry exits clean.
      const state: MockState = { exitCode: 1, running: false, silent: false, started: 0 }

      await installRoutes(page, state)
      await page.goto(webappLaunchLink(sandbox))
      await expect(composer(page)).toBeVisible({ timeout: 120_000 })
      await expect(page.locator('html')).toHaveAttribute('data-shell', 'portal', { timeout: 60_000 })

      const railUpdate = page.getByRole('button', { name: 'Update available' }).first()

      await expect(railUpdate).toBeVisible({ timeout: 60_000 })
      await railUpdate.click()

      const dialog = page.getByRole('dialog')

      await expect(dialog.getByText(/update available/i).first()).toBeVisible({ timeout: 30_000 })
      await dialog.getByRole('button', { name: /^update/i }).first().click()
      state.running = false

      // The failure is on screen, with the retry the user reported seeing.
      await expect(dialog.getByText('Update didn’t finish')).toBeVisible({ timeout: 60_000 })

      state.exitCode = 0
      await dialog.getByRole('button', { name: 'Try again' }).click()

      // The retry lands: the dialog closes itself and the failure goes with it.
      await expect(dialog).toBeHidden({ timeout: 60_000 })
      await expect(page.getByText('Update didn’t finish')).toHaveCount(0)
      await expect(page.getByText('Backend update failed.')).toHaveCount(0)
      expect(state.started).toBe(2)
    } finally {
      await context.close()
    }
  })
})


test('a restart that never reports back ends as a success when the build is current', async () => {
  await withWebapp('update-restart-silent', async (sandbox, _provider, browser) => {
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
      // The install lands, then the gateway never answers the action endpoint again.
      const state: MockState = { exitCode: 0, running: false, silent: true, started: 0 }

      await installRoutes(page, state)
      await page.goto(webappLaunchLink(sandbox))
      await expect(composer(page)).toBeVisible({ timeout: 120_000 })
      await expect(page.locator('html')).toHaveAttribute('data-shell', 'portal', { timeout: 60_000 })

      const railUpdate = page.getByRole('button', { name: 'Update available' }).first()

      await expect(railUpdate).toBeVisible({ timeout: 60_000 })
      await railUpdate.click()

      const dialog = page.getByRole('dialog')

      await expect(dialog.getByText(/update available/i).first()).toBeVisible({ timeout: 30_000 })
      await dialog.getByRole('button', { name: /^update/i }).first().click()
      state.running = false

      // The restart stage appears, then the check proves the build is current and the dialog
      // closes as a success instead of waiting out the return window.
      await expect(dialog).toBeHidden({ timeout: 90_000 })
      await expect(page.getByText('Update didn’t finish')).toHaveCount(0)
      await expect(page.getByText('Backend update failed.')).toHaveCount(0)
    } finally {
      await context.close()
    }
  })
})
