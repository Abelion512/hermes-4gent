import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

import { expect, test } from '@playwright/test'

import { composer, send, webappLaunchLink, withWebapp } from './harness'

/** Local proof for the composer card-mode pill: OpenUI -> Default -> OpenUI. */
test('the composer card-mode pill switches the transcript between OpenUI and default', async ({}, testInfo) => {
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

    try {
      await page.goto(webappLaunchLink(sandbox))
      await expect(composer(page)).toBeVisible({ timeout: 120_000 })

      await send(page, `${marker} tampilkan kartu`)
      await expect(page.locator('[data-openui="card"]').last()).toBeVisible({ timeout: 120_000 })
      await page.screenshot({ path: join(out, '1-openui-mode.png'), fullPage: true })

      const pill = page.getByTestId('card-mode-pill')
      await expect(pill).toBeVisible()
      await pill.click()
      await expect(page.getByTestId('card-mode-default')).toBeVisible()
      await page.screenshot({ path: join(out, '2-mode-menu.png'), fullPage: true })

      await page.getByTestId('card-mode-default').click()
      await expect(page.locator('[data-openui="card"]')).toHaveCount(0, { timeout: 30_000 })
      await page.screenshot({ path: join(out, '3-default-mode.png'), fullPage: true })

      await pill.click()
      await page.getByTestId('card-mode-openui').click()
      await expect(page.locator('[data-openui="card"]').last()).toBeVisible({ timeout: 30_000 })
      await page.screenshot({ path: join(out, '4-back-to-openui.png'), fullPage: true })
    } finally {
      await context.close()
    }
  })
})
