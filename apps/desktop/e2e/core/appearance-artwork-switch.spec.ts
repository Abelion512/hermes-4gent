import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

import { expect, test } from '@playwright/test'

import { composer, webappLaunchLink, withWebapp } from './harness'

/**
 * The Appearance artwork row: a picture the person picks, and the switch that takes it away.
 *
 * The row is the only place the artwork is chosen or dropped, so this pass walks it the way a
 * reader does — open Appearance, pick a picture, look at the chat behind it, then turn the
 * artwork off — and reads the result off `<html data-artwork-dark>`, which is what actually
 * paints, not the picker's own "selected" mark.
 */
test('the Appearance artwork row paints a picture and turns it off', async ({}, testInfo) => {
  test.setTimeout(900_000)

  await withWebapp('artwork-switch', async (sandbox, provider, browser) => {
    provider.script('U20-artwork', [{ text: ['Baik, ini jawabannya.'] }])

    const out = process.env.AERO_E2E_OUT || testInfo.outputPath()
    mkdirSync(out, { recursive: true })

    const context = await browser.newContext({ colorScheme: 'dark', viewport: { width: 1280, height: 900 } })
    const page = await context.newPage()
    const painted = () => page.evaluate(() => document.documentElement.dataset.artworkDark ?? '')

    // The renderer mounts after the launch page loads and boots onto the chat: a hash set before the
    // router exists is overwritten by the default route, so wait for the app, then re-ask.
    const openAppearance = async () => {
      await expect(composer(page)).toBeVisible({ timeout: 180_000 })

      for (let attempt = 0; attempt < 5; attempt += 1) {
        await page.evaluate(() => (window.location.hash = '#/settings?tab=config:appearance'))

        if (
          await page
            .locator('label.discovery-artwork')
            .first()
            .waitFor({ state: 'visible', timeout: 15_000 })
            .then(() => true)
            .catch(() => false)
        ) {
          return
        }
      }

      await expect(page.locator('label.discovery-artwork').first()).toBeVisible({ timeout: 15_000 })
    }

    // Back to the chat without the launch link: that link is one-use, so `goBack()` re-requests a
    // spent ticket and the app never mounts. A hash change keeps the renderer alive.
    const backToChat = async () => {
      await page.evaluate(() => (window.location.hash = '#/'))
      await expect(composer(page)).toBeVisible({ timeout: 120_000 })
    }

    try {
      await page.goto(webappLaunchLink(sandbox))
      await openAppearance()

      // The sandbox starts on "No background": pick a picture the way a reader would.
      await page.locator('label.discovery-artwork[data-artwork="forest"]').click()
      await expect.poll(painted, { timeout: 30_000 }).not.toBe('none')
      await page.screenshot({ path: join(out, '1-artwork-chosen.png'), fullPage: true })

      await backToChat()
      await page.screenshot({ path: join(out, '2-artwork-behind-chat.png'), fullPage: true })

      await openAppearance()
      await page.getByRole('switch', { name: /background artwork/i }).click()
      await expect.poll(painted, { timeout: 30_000 }).toBe('none')
      await page.screenshot({ path: join(out, '3-artwork-off.png'), fullPage: true })

      await backToChat()
      await page.screenshot({ path: join(out, '4-chat-without-artwork.png'), fullPage: true })
    } finally {
      await context.close()
    }
  })
})
