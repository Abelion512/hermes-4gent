/**
 * The Visual mode drop-down, walked the way the reader walks it: the app draws a
 * `::ui` card with OpenUI, Settings ▸ Plugins ▸ Aero shows the switch at OpenUI,
 * picking Default puts the Aero card back and keeps the prose, and picking OpenUI
 * again brings the OpenUI card back.
 *
 * The pictures are the point: the settings page with the drop-down open on both
 * choices, the settings page reading OpenUI, and the chat afterwards with the card
 * gone. `openui-chat.spec`
 * writes the switch straight into `localStorage['hermes.aero.openui']`; this pass
 * starts from the default and moves the control a reader actually sees, so it
 * proves the drop-down writes that key, not that a test knows it.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { expect, test } from '@playwright/test'

import { composer, currentSessionId, send, webappLaunchLink, withWebapp } from './harness'

const MARKER = 'U20-visualmode'
const PROSE = 'Ini kartunya.'
const CARD =
  '::ui{version="1" id="visual-mode-choice" kind="choice" title="Makan malam ini buat acara apa?" options="Keluarga|Nongkrong bareng temen|Date"}'

test('the Visual mode drop-down swaps OpenUI for the Aero card and back', async () => {
  test.setTimeout(1_800_000)

  await withWebapp('openui-visual-mode', async (sandbox, provider, browser) => {
    provider.script(MARKER, [{ text: [PROSE, `\n${CARD}\n`] }])

    // The pictures are what a reviewer reads on the PR, so they land in the folder the lane
    // uploads (test-results/core/shots, as the update-dialog shots do). The Aero lane points
    // AERO_E2E_OUT at its own artifact directory instead.
    const out = process.env.AERO_E2E_OUT || resolve('test-results/core/shots')
    mkdirSync(out, { recursive: true })

    const context = await browser.newContext({ colorScheme: 'dark', viewport: { width: 1280, height: 900 } })
    const page = await context.newPage()

    const setting = () => page.locator('[data-aero-visual-mode]')
    const trigger = () => setting().getByRole('combobox', { name: 'Visual mode' })
    const openUiCard = () => page.locator('[data-aero-openui="card"]')
    // The baseline card is every `[data-aero-kind]` node OpenUI did not draw: the same split
    // `openui-chat.spec` counts by, so the two passes measure one vocabulary.
    const baselineCard = () => page.locator('[data-aero-kind="choice"]:not([data-aero-openui])').last()
    const prose = () => page.getByText(PROSE).first()

    // The renderer mounts after the launch page loads and boots onto the chat: a hash set before
    // the router exists is overwritten by the default route, so wait for the app, then re-ask.
    const openVisualMode = async () => {
      await expect(composer(page)).toBeVisible({ timeout: 180_000 })

      for (let attempt = 0; attempt < 5; attempt += 1) {
        await page.evaluate(() => (window.location.hash = '#/settings?tab=plugins&plugin=aero:visual-mode'))

        if (
          await setting()
            .first()
            .waitFor({ state: 'visible', timeout: 15_000 })
            .then(() => true)
            .catch(() => false)
        ) {
          return
        }
      }

      await expect(setting().first()).toBeVisible({ timeout: 15_000 })
    }

    // Back to the chat without the launch link: that link is one-use, so `goBack()` re-requests a
    // spent ticket and the app never mounts. A hash change keeps the renderer alive, and the chat
    // is the route `#/<session id>`; plain `#/` is the Chats index, which draws no transcript.
    let session = ''
    const backToChat = async () => {
      await page.evaluate(id => (window.location.hash = `#/${id}`), session)
      await expect.poll(() => currentSessionId(page)).toBe(session)
      await expect(composer(page)).toBeVisible({ timeout: 120_000 })
    }

    const pick = async (mode: 'Default' | 'OpenUI') => {
      await trigger().click()
      await page.getByRole('option', { name: mode, exact: true }).click()
      await expect(trigger()).toContainText(mode, { timeout: 15_000 })
    }

    try {
      await page.goto(webappLaunchLink(sandbox))
      await expect(composer(page)).toBeVisible({ timeout: 180_000 })

      await send(page, `${MARKER} tampilkan kartu`)
      await expect(openUiCard().last()).toBeVisible({ timeout: 120_000 })
      await expect(prose()).toBeVisible()
      session = await currentSessionId(page)
      expect(session, 'the chat route carries the session id').not.toBe('')

      // 1-2: Settings ▸ Plugins ▸ Aero, the drop-down visible and reading OpenUI.
      await openVisualMode()
      await expect(trigger()).toContainText('OpenUI')

      // The list itself, open: both choices on screen and the active one marked. A picture of a
      // closed select only proves the page loaded; this proves the control carries the choice.
      await trigger().click()
      const list = page.getByRole('listbox')
      await expect(list).toBeVisible()
      await expect(list.getByRole('option')).toHaveCount(2)
      await expect(list.getByRole('option', { name: 'OpenUI', exact: true })).toHaveAttribute('data-state', 'checked')
      await expect(list.getByRole('option', { name: 'Default', exact: true })).toBeVisible()
      await page.screenshot({ path: join(out, 'visual-mode-dropdown-open.png'), fullPage: true })

      // Escape closes the list without writing: the shot above is the open state, and the mode
      // still reads OpenUI, which is what step 3 then changes.
      await page.keyboard.press('Escape')
      await expect(list).toHaveCount(0)
      await expect(trigger()).toContainText('OpenUI')
      await page.screenshot({ path: join(out, 'visual-mode-openui.png'), fullPage: true })

      // 3: Default.
      await pick('Default')

      // 4: the chat draws the Aero card, keeps the prose, and no longer draws the OpenUI card.
      await backToChat()
      await expect(openUiCard()).toHaveCount(0, { timeout: 60_000 })
      await expect(baselineCard()).toBeVisible({ timeout: 60_000 })
      await expect(prose()).toBeVisible()
      await page.screenshot({ path: join(out, 'visual-mode-default.png'), fullPage: true })

      // 5: OpenUI again, and the card comes back.
      await openVisualMode()
      await pick('OpenUI')
      await backToChat()
      await expect(openUiCard().last()).toBeVisible({ timeout: 60_000 })
      await page.screenshot({ path: join(out, 'visual-mode-openui-again.png'), fullPage: true })

      writeFileSync(
        join(out, 'visual-mode-report.txt'),
        ['visual mode: openui -> default -> openui', 'openui cards after default: 0', 'prose kept: yes'].join('\n')
      )
    } finally {
      await context.close()
    }
  })
})
