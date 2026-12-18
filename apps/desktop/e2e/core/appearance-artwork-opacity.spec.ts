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
    const artworkSwitch = page.getByRole('switch', { name: 'Artwork' })
    const opacityOnHtml = () =>
      page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--artwork-opacity').trim())

    const toAppearance = async () => {
      await page.evaluate(() => (window.location.hash = '#/settings?tab=config:appearance'))
      await expect(strength).toBeVisible({ timeout: 60_000 })
    }
    const backToChat = async () => {
      await page.goBack()
      await expect(composer(page)).toBeVisible({ timeout: 60_000 })
    }
    // A range input ignores fill(); React listens on the native setter, so drive it that way.
    const setStrength = (value: string) =>
      strength.evaluate((element: HTMLInputElement, next: string) => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
        setter?.call(element, next)
        element.dispatchEvent(new Event('input', { bubbles: true }))
      }, value)

    try {
      await page.goto(webappLaunchLink(sandbox))
      await expect(composer(page)).toBeVisible({ timeout: 120_000 })

      // Appearance first, while no turn is running: a route change mid-stream is not this test's subject.
      await toAppearance()
      await page.screenshot({ path: join(out, '1-artwork-full.png'), fullPage: true })

      await setStrength('0.35')
      await expect.poll(opacityOnHtml, { timeout: 30_000 }).toBe('0.35')
      await page.screenshot({ path: join(out, '2-artwork-dimmed.png'), fullPage: true })
      await page.screenshot({ path: join(out, '3-paper-artwork-on.png'), fullPage: true })

      await backToChat()
      await send(page, `${marker} halo`)
      await expect(page.getByText('Baik, ini jawabannya.').last()).toBeVisible({ timeout: 120_000 })
      await page.screenshot({ path: join(out, '4-paper-chat-artwork.png'), fullPage: true })

      await toAppearance()
      await artworkSwitch.click()
      await expect(strength).toBeDisabled()
      await page.screenshot({ path: join(out, '5-paper-artwork-off.png'), fullPage: true })
      await backToChat()
      await page.screenshot({ path: join(out, '6-paper-chat-no-artwork.png'), fullPage: true })
    } finally {
      await context.close()
    }
  })
})
