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
    // The component loads its photos lazily, so a box outside the viewport never fetches
    // and never reports loaded. Scrolling the example is not enough: a card taller than
    // the window puts its top row of photos off-screen, which is exactly what the wardrobe
    // example did (photos=3 fetched=0). Put each photo box in view, as a reader does.
    for (let index = 0; index < photoCount; index += 1) {
      await photos.nth(index).scrollIntoViewIfNeeded().catch(() => {})
    }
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
        const fetched = boxes.filter(box => {
          const img = box.querySelector('img') as HTMLImageElement | null
          return img !== null && img.complete && img.naturalWidth > 0
        })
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

        return ` photos=${boxes.length} loaded=${loaded.length} fetched=${fetched.length} empty=${empty.length}${
          sources.length > 0 ? ` src=${sources.slice(0, 2).join(',')}` : ''
        }`
      })
      .catch(() => ' photos=unknown')
  }

  // A map is the one example whose picture is a canvas, so its text alone proves nothing.
  // Report what the DOM says (ready flag, box, canvas pixels, marker count) and photograph
  // the map on its own: the markers and the route line are the evidence.
  const map = example.locator('[data-aero-intelligent-ui="map"]')
  const mapCount = await map.count().catch(() => 0)
  let mapNote = ''
  if (mapCount > 0) {
    await example.scrollIntoViewIfNeeded().catch(() => {})
    // maplibre arrives as its own chunk and then builds a WebGL context, so the first
    // measurement caught it mid-load (map=false markers=0 with the canvas already there).
    // Wait for the ready flag it sets itself, then report what happened either way.
    await page
      .locator('[data-aero-intelligent-ui="map"][data-map-ready="true"]')
      .last()
      .waitFor({ state: 'attached', timeout: 30_000 })
      .catch(() => {})
    // The route is a canvas layer drawn one frame after load, so wait for the map's own
    // flag that says the line is on it before the shutter opens.
    await page
      .locator('[data-aero-intelligent-ui="map"][data-map-route]:not([data-map-route="?"])')
      .last()
      .waitFor({ state: 'attached', timeout: 15_000 })
      .catch(() => {})
    mapNote = await map
      .first()
      .evaluate((node: HTMLElement) => {
        const canvas = node.querySelector('canvas')
        const box = node.getBoundingClientRect()

        const failure = node.getAttribute('data-map-error')

        return ` map=${node.getAttribute('data-map-ready') ?? '?'} route=${node.getAttribute('data-map-route') ?? '?'} box=${Math.round(box.width)}x${Math.round(box.height)} canvas=${canvas ? `${canvas.width}x${canvas.height}` : 'none'} markers=${node.querySelectorAll('.maplibregl-marker').length}${failure ? ` err=${failure}` : ''}`
      })
      .catch(() => ' map=unknown')
    if (!mapNote.includes(' map=true ')) {
      report.push(`${config.viewport}/${config.mode} ${group}/${name}: MAP NOT READY${mapNote}`)
    }
    await map
      .first()
      .screenshot({
        path: join(out, `example-${name}-map-${config.viewport}-${config.mode}.png`),
        animations: 'disabled',
        timeout: 20_000
      })
      .catch(() => {
        report.push(`${config.viewport}/${config.mode} ${group}/${name}: MAP SCREENSHOT FAILED`)
      })
  }

  const words = ((await example.textContent().catch(() => '')) ?? '').trim()
  const failures = await example
    .locator('[data-aero-intelligent-ui-example-error]')
    .allTextContents()
    .catch(() => [])

  report.push(
    `${config.viewport}/${config.mode} ${group}/${name}: ${words.length} chars${photoNote}${mapNote}${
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
  // The card re-renders while the message settles, so a handle taken a moment earlier can be
  // detached by the time the shutter opens. Re-query and try once more, like the example shot.
  for (const attempt of [1, 2]) {
    try {
      await page
        .locator(`[data-aero-intelligent-ui="gallery"][data-gallery-group="${group}"]`)
        .last()
        .screenshot({
          path: join(out, `gallery-${group}-${config.viewport}-${config.mode}.png`),
          animations: 'disabled',
          timeout: 20_000
        })
      break
    } catch (error) {
      if (attempt === 2) {
        report.push(`${config.viewport}/${config.mode} ${group}: gallery screenshot failed ${String(error)}`)
      }
      await page.waitForTimeout(500)
    }
  }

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
  // Errors the renderer reports while the gallery draws. A map that fails silently says why
  // here, and the report carries it instead of leaving the next reader to guess.
  const consoleErrors: string[] = []
  page.on('console', message => {
    if (message.type() === 'error') {
      consoleErrors.push(message.text().slice(0, 200))
    }
  })

  try {
    await page.goto(webappLaunchLink(sandbox))
    await expect(composer(page)).toBeVisible({ timeout: 120_000 })

    for (const group of GROUPS) {
      await shootGroup(page, out, config, group, report)
    }
    report.push(
      `${config.viewport}/${config.mode}: console errors ${consoleErrors.length}${
        consoleErrors.length > 0 ? ` :: ${consoleErrors.slice(0, 3).join(' | ')}` : ''
      }`
    )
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
