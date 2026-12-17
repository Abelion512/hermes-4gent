/**
 * The OpenUI path in the running app: the flag turned on at runtime, one choice
 * answer drawn by the real OpenUI library, photographed at desktop and phone
 * width, plus the selected state.
 *
 * The flag is read from localStorage when the plugin registers, so it is set
 * before the page loads and this lane needs no rebuild with VITE_AERO_OPENUI.
 * The renderer itself is a chunk of its own: an option card that draws is what
 * proves the chunk arrived and OpenUI drew it.
 */

import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

import { expect, test } from '@playwright/test'

import { composer, send, webappLaunchLink, withWebapp } from './harness'

/** The CI job points this at a directory it uploads; locally it lands in the test's output dir. */
const OUT = (fallback: string) => process.env.AERO_E2E_OUT || fallback

const MARKER = 'U13-aeroopenui'
const DIRECTIVE =
  '::openui{title="Makan malam ini buat acara apa?" options="Keluarga|Nongkrong bareng temen|Date"}'
const OPTIONS = 3

test('the openui path draws its card in the running app', async ({}, testInfo) => {
  test.setTimeout(900_000)

  await withWebapp('aero-openui', async (sandbox, provider, browser) => {
    provider.script(MARKER, [{ text: ['Ini kartunya.', `\n${DIRECTIVE}\n`] }])

    const out = OUT(testInfo.outputPath())
    mkdirSync(out, { recursive: true })

    const context = await browser.newContext({ colorScheme: 'dark', viewport: { width: 1440, height: 900 } })
    // The flag is read when the plugin registers, before the first render.
    await context.addInitScript(() => window.localStorage.setItem('hermes.aero.openui', '1'))
    const page = await context.newPage()

    try {
      await page.goto(webappLaunchLink(sandbox))
      await expect(composer(page)).toBeVisible({ timeout: 120_000 })

      await send(page, `${MARKER} tampilkan kartu`)

      const surface = page.locator('[data-aero-openui="surface"]').last()
      await expect(surface, 'the OpenUI surface rendered').toBeVisible({ timeout: 120_000 })

      const options = surface.locator('.openui-option-card')
      await expect(options.first(), 'the OpenUI library drew the options').toBeVisible({ timeout: 120_000 })
      await expect(options, 'one card per option').toHaveCount(OPTIONS)

      await page.screenshot({ path: join(out, 'openui-desktop.png'), fullPage: true })

      await options.first().click()
      await expect(
        page.locator('[data-aero-openui="surface"] .openui-option-card--selected').last(),
        'the picked option reads as selected'
      ).toBeVisible({ timeout: 60_000 })
      await page.screenshot({ path: join(out, 'openui-desktop-selected.png'), fullPage: true })

      await page.setViewportSize({ width: 390, height: 844 })
      await expect(page.locator('[data-aero-openui="surface"]').last()).toBeVisible()
      await page.screenshot({ path: join(out, 'openui-phone.png'), fullPage: true })

      await page.locator('[data-aero-openui="surface"] .openui-option-card').last().click()
      await expect(
        page.locator('[data-aero-openui="surface"] .openui-option-card--selected').last(),
        'the phone layout keeps the selected state'
      ).toBeVisible({ timeout: 60_000 })
      await page.screenshot({ path: join(out, 'openui-phone-selected.png'), fullPage: true })
    } finally {
      await context.close()
    }
  })
})
