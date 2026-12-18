import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

import { expect, test } from '@playwright/test'

import { composer, send, webappLaunchLink, withWebapp } from './harness'

/** Local proof for the Appearance answer-cards choice: OpenUI -> Default -> OpenUI. */
test('the Appearance answer-cards choice switches the transcript between OpenUI and default', async ({}, testInfo) => {
  test.setTimeout(900_000)

  await withWebapp('card-mode', async (sandbox, provider, browser) => {
    const marker = 'U20-cardmode'
    provider.script(marker, [
      {
        text: [
          'Ini kartunya.',
          '\n::ui{version="1" id="cm" kind="table" title="Tiga toko" columns="Toko|Harga (Rp)" rows="Plaza IT;8.450.000|Era Blue;8.900.000"}',
          '\n'
        ]
      }
    ])

    const out = process.env.AERO_E2E_OUT || testInfo.outputPath()
    mkdirSync(out, { recursive: true })

    const context = await browser.newContext({ colorScheme: 'dark', viewport: { width: 1280, height: 900 } })
    const page = await context.newPage()
    const toAppearance = () => page.evaluate(() => (window.location.hash = '#/settings?tab=config:appearance'))
    const toChat = () => page.evaluate(() => (window.location.hash = '#/'))
    const openui = page.getByRole('button', { name: 'OpenUI, more visual' })
    const fallback = page.getByRole('button', { name: 'Default, Hermes UI' })

    try {
      await page.goto(webappLaunchLink(sandbox))
      await expect(composer(page)).toBeVisible({ timeout: 120_000 })

      await send(page, `${marker} tampilkan kartu`)
      await expect(page.locator('[data-openui="card"]').last()).toBeVisible({ timeout: 120_000 })
      await page.screenshot({ path: join(out, '1-openui-mode.png'), fullPage: true })

      await toAppearance()
      await expect(openui).toBeVisible({ timeout: 60_000 })
      await expect(fallback).toBeVisible()
      await page.screenshot({ path: join(out, '2-appearance-choice.png'), fullPage: true })

      await fallback.click()
      await expect(fallback).toHaveAttribute('aria-pressed', 'true')
      await toChat()
      await expect(page.locator('[data-openui="card"]')).toHaveCount(0, { timeout: 30_000 })
      await page.screenshot({ path: join(out, '3-default-mode.png'), fullPage: true })

      await toAppearance()
      await openui.click()
      await expect(openui).toHaveAttribute('aria-pressed', 'true')
      await toChat()
      await expect(page.locator('[data-openui="card"]').last()).toBeVisible({ timeout: 60_000 })
      await page.screenshot({ path: join(out, '4-back-to-openui.png'), fullPage: true })
    } finally {
      await context.close()
    }
  })
})
