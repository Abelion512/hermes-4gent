/**
 * The library's own gallery in our app: every ported program drawn by the
 * library, photographed per example and per group, desktop and phone, light and
 * dark. Nothing is edited to look better: an example that draws badly is the
 * finding.
 *
 * A page that fails to draw is recorded in `gallery-report.txt` with the words it
 * did or did not produce, so the report to the owner names each one.
 */

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { expect, test } from '@playwright/test'

import { composer, send, webappLaunchLink, withWebapp } from './harness'

const OUT = (fallback: string) => process.env.AERO_E2E_OUT || fallback

/** One marker per group: the provider's script is registered before the app starts,
 *  so every group's answer has to be declared up front. */
const markerFor = (group: string) => `U16-${group.replaceAll('-', '')}`
const LIBRARY_KEY = 'hermes.aero.openui.library'
const MODE_KEY = 'hermes.aero.openui.mode'

const GROUPS = ['layout', 'text', 'inputs', 'media-data', 'play'] as const

const CONFIGS: Array<{ mode: 'light' | 'dark'; viewport: 'desktop' | 'phone' }> = [
  { mode: 'light', viewport: 'desktop' },
  { mode: 'dark', viewport: 'desktop' },
  { mode: 'light', viewport: 'phone' },
  { mode: 'dark', viewport: 'phone' }
]

test('the library gallery draws in our app', async ({}, testInfo) => {
  test.setTimeout(1_800_000)

  await withWebapp('aero-intelligent-ui-gallery', async (sandbox, provider, browser) => {
    for (const group of GROUPS) {
      provider.script(markerFor(group), [{ text: ['Galeri.', `\n::intelligentui{gallery="${group}"}\n`] }])
    }

    const out = OUT(testInfo.outputPath())
    mkdirSync(out, { recursive: true })
    const report: string[] = []

    for (const config of CONFIGS) {
      const context = await browser.newContext({
        colorScheme: config.mode,
        viewport: config.viewport === 'desktop' ? { width: 1440, height: 900 } : { width: 390, height: 844 }
      })
      await context.addInitScript(
        ([libraryKey, modeKey, mode]) => {
          window.localStorage.setItem(libraryKey!, 'intelligent-ui')
          window.localStorage.setItem(modeKey!, mode!)
        },
        [LIBRARY_KEY, MODE_KEY, config.mode] as [string, string, string]
      )
      const page = await context.newPage()

      try {
        await page.goto(webappLaunchLink(sandbox))
        await expect(composer(page)).toBeVisible({ timeout: 120_000 })

        for (const group of GROUPS) {
          await send(page, `${markerFor(group)} ${group}`)

          const gallery = page.locator(`[data-aero-intelligent-ui="gallery"][data-gallery-group="${group}"]`).last()
          try {
            await expect(gallery, `the ${group} gallery rendered`).toBeVisible({ timeout: 120_000 })
          } catch (error) {
            // Keep the evidence before failing: a picture of what the app showed instead.
            await page.screenshot({
              path: join(out, `gallery-${group}-${config.viewport}-${config.mode}-failed.png`),
              fullPage: true
            })
            report.push(`${config.viewport}/${config.mode} ${group}: GALLERY DID NOT RENDER`)
            throw error
          }
          await page.waitForTimeout(1500)

          await page.screenshot({
            path: join(out, `gallery-${group}-${config.viewport}-${config.mode}.png`),
            fullPage: true
          })

          // A program that crashed leaves its own line in the DOM; name it in the report
          // rather than inferring it from a blank picture.
          for (const failed of await gallery.locator('[data-aero-intelligent-ui-example-error]').all()) {
            const name = (await failed.getAttribute('data-aero-intelligent-ui-example-error')) ?? 'unknown'
            report.push(`${config.viewport}/${config.mode} ${group}/${name}: FAILED ${((await failed.textContent()) ?? '').trim()}`)
          }

          const examples = gallery.locator('[data-aero-intelligent-ui-example]')
          const count = await examples.count()
          for (let index = 0; index < count; index += 1) {
            const example = examples.nth(index)
            const name = (await example.getAttribute('data-aero-intelligent-ui-example')) ?? `unknown-${index}`
            const words = ((await example.textContent()) ?? '').trim()
            report.push(`${config.viewport}/${config.mode} ${group}/${name}: ${words.length} chars`)
            await example.screenshot({ path: join(out, `example-${name}-${config.viewport}-${config.mode}.png`) })
          }
        }
      } finally {
        await context.close()
      }
    }

    writeFileSync(join(out, 'gallery-report.txt'), `${report.join('\n')}\n`)
  })
})
