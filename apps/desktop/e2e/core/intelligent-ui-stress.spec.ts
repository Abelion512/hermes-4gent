/**
 * The chat layer under load, in the running app: twenty cards drawn one after
 * another in a single session, a theme switch halfway, and a card after it. The
 * whole run is recorded, so the footage is the app itself and not a rendering of
 * a log; the numbers go to `intelligent-ui-stress.txt` beside it.
 *
 * The point is to see whether the layer holds: a render time that climbs card
 * after card, or heap that only grows, is a finding and is reported, not smoothed.
 */

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { expect, test } from '@playwright/test'

import { composer, send, webappLaunchLink, withWebapp } from './harness'

const OUT = (fallback: string) => process.env.AERO_E2E_OUT || fallback

const MARKER = 'U15-aerointelligentuistress'
const DIRECTIVE =
  '::intelligentui{title="Makan malam ini buat acara apa?" options="Keluarga|Nongkrong bareng temen|Date"}'

const LIBRARY_KEY = 'hermes.aero.openui.library'
const MODE_KEY = 'hermes.aero.openui.mode'

/** Twenty cards: enough for a trend, short enough that the lane stays minutes. */
const CARD_COUNT = 20

test('twenty cards and a theme switch, recorded', async ({}, testInfo) => {
  test.setTimeout(1_800_000)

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
    const heapAfterCard: Array<number | null> = []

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
        heapAfterCard.push(await heap())

        // Halfway: the app's own skin changes under the chat layer, then a card is
        // drawn in the new skin.
        if (index === Math.floor(CARD_COUNT / 2) - 1) {
          await send(page, '/skin paper')
          await page.waitForTimeout(2000)
        }
      }

      const after = await heap()

      const measured = {
        cards: CARD_COUNT,
        renderMs,
        firstMs: renderMs[0],
        lastMs: renderMs.at(-1),
        medianMs: [...renderMs].sort((a, b) => a - b)[Math.floor(renderMs.length / 2)],
        driftMs: (renderMs.at(-1) ?? 0) - (renderMs[0] ?? 0),
        heapBefore: before,
        heapAfter: after,
        heapDelta: before !== null && after !== null ? after - before : null,
        heapAfterCard
      }
      writeFileSync(join(out, 'intelligent-ui-stress.txt'), `${JSON.stringify(measured, null, 2)}\n`)

      expect(renderMs, 'every card rendered').toHaveLength(CARD_COUNT)
      await expect(
        page.locator('[data-aero-intelligent-ui="surface"]').last(),
        'the last card is still on screen after the theme switch'
      ).toBeVisible()
    } finally {
      await context.close()
    }
  })
})
