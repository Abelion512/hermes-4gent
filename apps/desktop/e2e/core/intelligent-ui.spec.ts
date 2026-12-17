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

        const measured = await page.evaluate(() => {
          const surfaceEl = [...document.querySelectorAll('[data-aero-intelligent-ui="surface"]')].at(-1) as
            | HTMLElement
            | undefined
          if (!surfaceEl) {
            return null
          }
          const box = surfaceEl.getBoundingClientRect()
          const text = surfaceEl.innerText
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
        await surface.screenshot({
          path: join(out, `intelligent-ui-${shot.viewport}-${shot.mode}-card.png`)
        })
      } finally {
        await context.close()
      }
    }

    writeFileSync(join(out, 'intelligent-ui-measured.txt'), `${notes.join('\n')}\n`)
  })
})

/**
 * Eight cards in one session, then a theme switch with a ninth: the numbers the
 * owner asked for. A render time that climbs card after card, or heap that only
 * grows, is a finding and goes in the report rather than being smoothed over.
 */
test('the chat layer holds under eight cards and a theme switch', async ({}, testInfo) => {
  test.setTimeout(900_000)

  await withWebapp('aero-intelligent-ui-stress', async (sandbox, provider, browser) => {
    provider.script(MARKER, [{ text: ['Ini kartunya.', `\n${DIRECTIVE}\n`] }])

    const out = OUT(testInfo.outputPath())
    mkdirSync(out, { recursive: true })

    const context = await browser.newContext({
      colorScheme: 'dark',
      viewport: { width: 1440, height: 900 },
      recordVideo: { dir: join(out, 'video'), size: { width: 1280, height: 720 } }
    })
    await context.addInitScript(
      ([libraryKey, modeKey]) => {
        window.localStorage.setItem(libraryKey!, 'intelligent-ui')
        window.localStorage.setItem(modeKey!, 'dark')
      },
      [LIBRARY_KEY, MODE_KEY] as [string, string]
    )
    const page = await context.newPage()

    const heap = () =>
      page.evaluate(() => {
        const memory = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory
        return memory ? memory.usedJSHeapSize : null
      })

    const renderMs: number[] = []
    const CARD_COUNT = 8

    try {
      await page.goto(webappLaunchLink(sandbox))
      await expect(composer(page)).toBeVisible({ timeout: 120_000 })

      const before = await heap()

      for (let index = 0; index < CARD_COUNT; index += 1) {
        const started = Date.now()
        await send(page, `${MARKER} kartu ${index + 1}`)
        await expect(
          page.locator('[data-aero-intelligent-ui="surface"]').nth(index),
          `card ${index + 1} of ${CARD_COUNT} rendered`
        ).toBeVisible({ timeout: 120_000 })
        renderMs.push(Date.now() - started)
      }

      const after = await heap()

      // A theme switch mid-session, with a card drawn after it: the layer must keep
      // drawing once the app's own skin changes underneath it.
      await send(page, '/skin paper')
      await page.waitForTimeout(2000)
      const switchStarted = Date.now()
      await send(page, `${MARKER} setelah ganti tema`)
      await expect(
        page.locator('[data-aero-intelligent-ui="surface"]').nth(CARD_COUNT),
        'the card after the theme switch rendered'
      ).toBeVisible({ timeout: 120_000 })
      const afterSwitchMs = Date.now() - switchStarted

      const measured = {
        cards: CARD_COUNT,
        renderMs,
        firstMs: renderMs[0],
        lastMs: renderMs.at(-1),
        driftMs: (renderMs.at(-1) ?? 0) - (renderMs[0] ?? 0),
        heapBefore: before,
        heapAfter: after,
        heapDelta: before !== null && after !== null ? after - before : null,
        afterSwitchMs
      }
      writeFileSync(join(out, 'intelligent-ui-stress.txt'), `${JSON.stringify(measured, null, 2)}\n`)

      expect(renderMs, 'every card rendered').toHaveLength(CARD_COUNT)
      expect(afterSwitchMs, 'a card still renders after the theme switch').toBeLessThan(120_000)
    } finally {
      await context.close()
    }
  })
})
