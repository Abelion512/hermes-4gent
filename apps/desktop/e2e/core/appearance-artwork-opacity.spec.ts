import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

import { expect, test } from '@playwright/test'

import { composer, webappLaunchLink, withWebapp } from './harness'

/** The Appearance artwork row: pick a picture, dim it, turn it off. */
test('the Appearance artwork row paints a picture, dims it, and turns it off', async ({}, testInfo) => {
  test.setTimeout(600_000)

  await withWebapp('artwork-opacity', async (sandbox, _provider, browser) => {
    const out = process.env.AERO_E2E_OUT || testInfo.outputPath()
    mkdirSync(out, { recursive: true })

    const context = await browser.newContext({ colorScheme: 'dark', viewport: { width: 1280, height: 900 } })
    // A theme that is not the Portal default, so the proof covers "every theme", not just Portal.
    await context.addInitScript(() => {
      window.localStorage.setItem('hermes-desktop-theme-v2', 'paper')
    })
    const page = await context.newPage()
    const toAppearance = () => page.evaluate(() => (window.location.hash = '#/settings?tab=config:appearance'))
    const strength = page.getByRole('slider', { name: 'Artwork strength' })
    const opacityOnHtml = () =>
      page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--artwork-opacity').trim())

    try {
      await page.goto(webappLaunchLink(sandbox))
      await expect(composer(page)).toBeVisible({ timeout: 120_000 })

      await toAppearance()
      await expect(strength).toBeVisible({ timeout: 60_000 })
      await page.screenshot({ path: join(out, '1-artwork-full.png'), fullPage: true })

      await strength.evaluate((element: HTMLInputElement) => {
        element.value = '0.35'
        element.dispatchEvent(new Event('input', { bubbles: true }))
        element.dispatchEvent(new Event('change', { bubbles: true }))
      })
      await expect.poll(opacityOnHtml).toBe('0.35')
      await page.screenshot({ path: join(out, '2-artwork-dimmed.png'), fullPage: true })

      await page.screenshot({ path: join(out, '3-paper-artwork-on.png'), fullPage: true })

      // The chat itself, on that theme, with the artwork on.
      await page.evaluate(() => (window.location.hash = '#/'))
      await expect(composer(page)).toBeVisible({ timeout: 60_000 })
      await page.screenshot({ path: join(out, '4-paper-chat-artwork.png'), fullPage: true })

      // And with it off: the same chat, no picture.
      await toAppearance()
      await page.getByRole('switch', { name: 'Artwork' }).click()
      await expect(strength).toBeDisabled()
      await page.screenshot({ path: join(out, '5-paper-artwork-off.png'), fullPage: true })
      await page.evaluate(() => (window.location.hash = '#/'))
      await expect(composer(page)).toBeVisible({ timeout: 60_000 })
      await page.screenshot({ path: join(out, '6-paper-chat-no-artwork.png'), fullPage: true })
    } finally {
      await context.close()
    }
  })
})
