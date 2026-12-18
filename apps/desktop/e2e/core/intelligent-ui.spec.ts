/**
 * The Intelligent UI path in the running app: one choice answer drawn by
 * `@openuidev/intelligent-ui-library` with the library's own theme, as the
 * thesysdev demo draws it, photographed at desktop and phone width in light and
 * dark.
 *
 * The path is off by default. The spec turns it on the way a person can
 * (`localStorage['hermes.aero.openui.library'] = 'intelligent-ui'`) and asks the
 * library for each mode through `hermes.aero.openui.mode`. Nothing here repaints
 * the library: the point of the picture is what the package looks like on its
 * own, so a difference from the demo is the package's or ours, not a style
 * override's.
 */

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { expect, test } from '@playwright/test'

import { composer, send, webappLaunchLink, withWebapp } from './harness'

const OUT = (fallback: string) => process.env.AERO_E2E_OUT || fallback

const MARKER = 'U14-aerointelligentui'
const DIRECTIVE =
  '::intelligentui{title="Makan malam ini buat acara apa?" options="Keluarga|Nongkrong bareng temen|Date"}'

const LIBRARY_KEY = 'hermes.aero.openui.library'
const MODE_KEY = 'hermes.aero.openui.mode'

const SHOTS: Array<{ mode: 'light' | 'dark'; viewport: 'desktop' | 'phone' }> = [
  { mode: 'light', viewport: 'desktop' },
  { mode: 'dark', viewport: 'desktop' },
  { mode: 'light', viewport: 'phone' },
  { mode: 'dark', viewport: 'phone' }
]

test('the intelligent-ui package draws its card in the running app', async ({}, testInfo) => {
  test.setTimeout(900_000)

  await withWebapp('aero-intelligent-ui', async (sandbox, provider, browser) => {
    provider.script(MARKER, [{ text: ['Ini kartunya.', `\n${DIRECTIVE}\n`] }])

    const out = OUT(testInfo.outputPath())
    mkdirSync(out, { recursive: true })
    const notes: string[] = []

    for (const shot of SHOTS) {
      // The dark desktop pass is recorded: it is the clip the owner watches, so the
      // card is drawn and an option clicked inside it rather than photographed still.
      const recorded = shot.mode === 'dark' && shot.viewport === 'desktop'
      const context = await browser.newContext({
        colorScheme: shot.mode,
        viewport: shot.viewport === 'desktop' ? { width: 1440, height: 900 } : { width: 390, height: 844 },
        ...(recorded ? { recordVideo: { dir: join(out, 'video'), size: { width: 1280, height: 720 } } } : {})
      })
      await context.addInitScript(
        ([libraryKey, modeKey, mode]) => {
          window.localStorage.setItem(libraryKey!, 'intelligent-ui')
          window.localStorage.setItem(modeKey!, mode!)
        },
        [LIBRARY_KEY, MODE_KEY, shot.mode] as [string, string, string]
      )
      const page = await context.newPage()

      try {
        await page.goto(webappLaunchLink(sandbox))
        await expect(composer(page)).toBeVisible({ timeout: 120_000 })

        await send(page, `${MARKER} tampilkan kartu`)

        const surface = page.locator('[data-aero-intelligent-ui="surface"]').last()
        await expect(
          surface,
          `the intelligent-ui surface rendered in ${shot.mode} at ${shot.viewport}`
        ).toBeVisible({ timeout: 120_000 })

        // The library's own vocabulary draws one row per option. If the program
        // failed to parse, the frame is still there but the words are not.
        await expect(
          surface.getByText('Keluarga', { exact: false }).first(),
          `the library drew the first option in ${shot.mode}`
        ).toBeVisible({ timeout: 60_000 })

        // Every surface in the DOM, with the length of its words: when the measured text
        // comes back empty the log says whether the card was blank or whether a second,
        // empty surface had been appended after the one that drew.
        const surfaces = await page.evaluate(() =>
          [...document.querySelectorAll('[data-aero-intelligent-ui="surface"]')].map(
            node => (node.textContent ?? '').length
          )
        )
        console.log(`intelligent-ui surfaces ${shot.mode}/${shot.viewport}: ${JSON.stringify(surfaces)}`)

        const measured = await page.evaluate(() => {
          const surfaceEl = [...document.querySelectorAll('[data-aero-intelligent-ui="surface"]')].at(-1) as
            | HTMLElement
            | undefined
          if (!surfaceEl) {
            return null
          }
          const box = surfaceEl.getBoundingClientRect()
          const text = surfaceEl.textContent ?? ''
          const styles = getComputedStyle(surfaceEl)
          return {
            width: Math.round(box.width),
            height: Math.round(box.height),
            text,
            color: styles.color,
            background: styles.backgroundColor,
            font: styles.fontFamily
          }
        })
        notes.push(`${shot.mode}/${shot.viewport}: ${JSON.stringify(measured)}`)

        expect(measured?.text ?? '', 'the card carries its three options').toContain('Keluarga')
        expect(measured?.text ?? '').toContain('Date')

        if (recorded) {
          // Click an option while the video is running: a clip of a card nobody touches
          // does not show that the library's Pressable rows respond.
          await surface.getByText('Nongkrong bareng temen', { exact: false }).first().click()
          await page.waitForTimeout(1200)
        }

        await page.screenshot({
          path: join(out, `intelligent-ui-${shot.viewport}-${shot.mode}.png`),
          fullPage: true
        })
        // Re-resolve and retry: clicking an option re-renders the card, so a handle taken
        // a moment earlier can be detached by the time the shutter opens.
        for (const attempt of [1, 2]) {
          try {
            await page
              .locator('[data-aero-intelligent-ui="surface"]')
              .last()
              .screenshot({ path: join(out, `intelligent-ui-${shot.viewport}-${shot.mode}-card.png`) })
            break
          } catch (error) {
            if (attempt === 2) {
              throw error
            }
            await page.waitForTimeout(500)
          }
        }
      } finally {
        await context.close()
      }
    }

    writeFileSync(join(out, 'intelligent-ui-measured.txt'), `${notes.join('\n')}\n`)
  })
})
