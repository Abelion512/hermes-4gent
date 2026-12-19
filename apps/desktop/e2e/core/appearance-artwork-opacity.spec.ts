import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

import { expect, test } from '@playwright/test'

import { composer, send, webappLaunchLink, withWebapp } from './harness'

/** The Appearance artwork row on a theme that is not the Portal default: on, dimmed, off. */
test('the Appearance artwork row paints a picture, dims it, and turns it off', async ({}, testInfo) => {
  test.setTimeout(900_000)

  await withWebapp('artwork-opacity', async (sandbox, provider, browser) => {
    const marker = 'U20-artwork'
    provider.script(marker, [{ text: ['Baik, ini jawabannya.'] }])

    const out = process.env.AERO_E2E_OUT || testInfo.outputPath()
    mkdirSync(out, { recursive: true })

    const context = await browser.newContext({ colorScheme: 'dark', viewport: { width: 1280, height: 900 } })
    // A theme that is not the Portal default, so the proof covers "every theme", not just Portal.
    await context.addInitScript(() => {
      window.localStorage.setItem('hermes-desktop-theme-v2', 'paper')
    })
    const page = await context.newPage()
    const strength = page.getByRole('slider', { name: 'Artwork strength' })
    const artworkSwitch = page.getByRole('switch', { name: /artwork/i }).first()
    const opacityOnHtml = () =>
      page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--artwork-opacity').trim())
    const paintedArtwork = () => page.evaluate(() => document.documentElement.dataset.artworkDark ?? '')

    // The renderer mounts after the launch page loads, and it boots onto the chat: a hash set
    // before the router exists is overwritten by the default route, which leaves the settings page
    // unreachable for the rest of the pass. Wait for the app, then re-ask until the row answers.
    const openAppearance = async () => {
      await expect(composer(page)).toBeVisible({ timeout: 180_000 })

      for (let attempt = 0; attempt < 5; attempt += 1) {
        await page.evaluate(() => (window.location.hash = '#/settings?tab=config:appearance'))

        if (
          await strength
            .waitFor({ state: 'visible', timeout: 15_000 })
            .then(() => true)
            .catch(() => false)
        ) {
          return
        }
      }

      await expect(strength, 'the Appearance artwork row answered').toBeVisible({ timeout: 15_000 })
    }

    // Back to the chat without the launch link: that link is one-use, so `goBack()` re-requests a
    // spent ticket and the app never mounts. A hash change keeps the renderer alive and opens the
    // chat surface the artwork sits behind.
    const backToChat = async () => {
      await page.evaluate(() => (window.location.hash = '#/'))
      await expect(composer(page)).toBeVisible({ timeout: 120_000 })
    }

    // A range input ignores fill(); React listens on the native setter, so drive it that way.
    const setStrength = (value: string) =>
      strength.evaluate((element: HTMLInputElement, next: string) => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
        setter?.call(element, next)
        element.dispatchEvent(new Event('input', { bubbles: true }))
      }, value)

    try {
      // Settings first, and its own row is the readiness signal: the app paints a boot splash over
      // the chat, so waiting for the composer alone can photograph the splash.
      await page.goto(webappLaunchLink(sandbox))
      await openAppearance()
      // The sandbox starts on "No background": pick a picture the way a reader would.
      await page.locator('label.discovery-artwork[data-artwork="forest"]').click()
      await expect.poll(paintedArtwork, { timeout: 30_000 }).not.toBe('none')
      await page.screenshot({ path: join(out, '1-artwork-full.png'), fullPage: true })

      await setStrength('0.35')
      await expect.poll(opacityOnHtml, { timeout: 30_000 }).toBe('0.35')
      await page.screenshot({ path: join(out, '2-artwork-dimmed.png'), fullPage: true })
      await page.screenshot({ path: join(out, '3-paper-artwork-on.png'), fullPage: true })

      await backToChat()
      await send(page, `${marker} halo`)
      await expect(page.getByText('Baik, ini jawabannya.').last()).toBeVisible({ timeout: 120_000 })
      await page.screenshot({ path: join(out, '4-paper-chat-artwork.png'), fullPage: true })

      await openAppearance()
      await artworkSwitch.click()
      await expect.poll(paintedArtwork, { timeout: 30_000 }).toBe('none')
      await expect(strength).toBeDisabled({ timeout: 30_000 })
      await page.screenshot({ path: join(out, '5-paper-artwork-off.png'), fullPage: true })

      await backToChat()
      await page.screenshot({ path: join(out, '6-paper-chat-no-artwork.png'), fullPage: true })
    } finally {
      await context.close()
    }
  })
})
