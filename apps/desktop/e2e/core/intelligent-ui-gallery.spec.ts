/**
 * The library's own gallery in our app: every ported program drawn by the
 * library, photographed per example and per group, desktop and phone, light and
 * dark. Nothing is edited to look better: an example that draws badly is the
 * finding.
 *
 * A program that will not parse, or that crashes, says so in the DOM; a page that
 * fails to draw is recorded in `gallery-report.txt` with the words it produced, so
 * the report to the owner names each one.
 */

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { type Browser, expect, test } from '@playwright/test'

import { composer, send, webappLaunchLink, withWebapp } from './harness'

const OUT = (fallback: string) => process.env.AERO_E2E_OUT || fallback

/** One marker per group: the provider's script is registered before the app starts,
 *  so every group's answer has to be declared up front. The provider reads a marker
 *  as `U<digits>-<lowercase alnum>`, so the group name carries no hyphen. */
const markerFor = (group: string) => `U16-${group.replaceAll('-', '')}`

const LIBRARY_KEY = 'hermes.aero.openui.library'
const MODE_KEY = 'hermes.aero.openui.mode'

const GROUPS = ['layout', 'text', 'inputs', 'media-data', 'play'] as const

type Config = { mode: 'light' | 'dark'; viewport: 'desktop' | 'phone' }

const CONFIGS: Config[] = [
  { mode: 'light', viewport: 'desktop' },
  { mode: 'dark', viewport: 'desktop' },
  { mode: 'light', viewport: 'phone' },
  { mode: 'dark', viewport: 'phone' }
]

type Shot = { browser: Browser; sandbox: Parameters<typeof webappLaunchLink>[0]; out: string; config: Config }

/** One example: its words, its own parse errors, and its picture. */
async function shootExample(
  page: Parameters<typeof send>[0],
  name: string,
  out: string,
  config: Config,
  group: string,
  report: string[]
) {
  const example = page.locator(`[data-aero-intelligent-ui-example="${name}"]`).last()

  // A photo is searched for, then fetched: wait for the component's own loaded state
  // rather than photographing the shimmer. Fifteen seconds, then the result is written
  // down either way — a photo that never arrives is a finding, not a flake.
  const photos = example.locator('.iui-image')
  const photoCount = await photos.count().catch(() => 0)
  let photoNote = ''
  if (photoCount > 0) {
    // The component loads its photos lazily, so a box below the fold never fetches and
    // never reports loaded. Put it in view first; that is what a reader does too.
    await example.scrollIntoViewIfNeeded().catch(() => {})
    await example
      .locator('.iui-image.is-loaded')
      .first()
      .waitFor({ state: 'attached', timeout: 15_000 })
      .catch(() => {})
    photoNote = await example
      .evaluate((node: HTMLElement) => {
        const boxes = [...node.querySelectorAll('.iui-image')]
        const loaded = boxes.filter(box => box.classList.contains('is-loaded'))
        const empty = boxes.filter(box => box.querySelector('.iui-image-empty') !== null)
        const sources = boxes
          .map(box => (box.querySelector('img') as HTMLImageElement | null)?.src ?? '')
          .filter(Boolean)
          .map(src => {
            try {
              return `${new URL(src).host}${new URL(src).pathname.split('/').pop() ?? ''}`
            } catch {
              return src.slice(0, 40)
            }
          })

        return ` photos=${boxes.length} loaded=${loaded.length} empty=${empty.length}${
          sources.length > 0 ? ` src=${sources.slice(0, 2).join(',')}` : ''
        }`
      })
      .catch(() => ' photos=unknown')
  }

  const words = ((await example.textContent().catch(() => '')) ?? '').trim()
  const failures = await example
    .locator('[data-aero-intelligent-ui-example-error]')
    .allTextContents()
    .catch(() => [])

  report.push(
    `${config.viewport}/${config.mode} ${group}/${name}: ${words.length} chars${photoNote}${
      failures.length > 0 ? ` FAILED ${failures.join(' | ')}` : ''
    }`
  )

  for (const attempt of [1, 2]) {
    try {
      await example.screenshot({
        path: join(out, `example-${name}-${config.viewport}-${config.mode}.png`),
        animations: 'disabled',
        timeout: 20_000
      })

      return
    } catch (error) {
      if (attempt === 2) {
        report.push(`${config.viewport}/${config.mode} ${group}/${name}: screenshot failed ${String(error)}`)
      }
      await page.waitForTimeout(500)
    }
  }
}

/** One group in one configuration: the group's picture, then each example's. */
async function shootGroup(page: Parameters<typeof send>[0], out: string, config: Config, group: string, report: string[]) {
  await send(page, `${markerFor(group)} ${group}`)

  const gallery = page.locator(`[data-aero-intelligent-ui="gallery"][data-gallery-group="${group}"]`).last()
  try {
    await expect(gallery, `the ${group} gallery rendered`).toBeVisible({ timeout: 120_000 })
  } catch (error) {
    await page.screenshot({
      path: join(out, `gallery-${group}-${config.viewport}-${config.mode}-failed.png`),
      fullPage: true
    })
    report.push(`${config.viewport}/${config.mode} ${group}: GALLERY DID NOT RENDER`)
    throw error
  }

  await page.waitForTimeout(1500)
  await gallery.screenshot({
    path: join(out, `gallery-${group}-${config.viewport}-${config.mode}.png`),
    animations: 'disabled'
  })

  const names = await gallery
    .locator('[data-aero-intelligent-ui-example]')
    .evaluateAll(nodes => nodes.map(node => node.getAttribute('data-aero-intelligent-ui-example') ?? ''))

  for (const name of names) {
    await shootExample(page, name, out, config, group, report)
  }
}

/** One configuration: a fresh app, the five groups, then closed. */
async function shootConfig({ browser, sandbox, out, config }: Shot, report: string[]) {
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
      await shootGroup(page, out, config, group, report)
    }
  } finally {
    await context.close()
  }
}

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
      await shootConfig({ browser, sandbox, out, config }, report)
    }

    writeFileSync(join(out, 'gallery-report.txt'), `${report.join('\n')}\n`)
  })
})
