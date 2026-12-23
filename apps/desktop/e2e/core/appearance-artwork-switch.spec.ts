import { appendFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

import { expect, test } from '@playwright/test'

import { DISCOVERY_SPLASHES_SEEN, seedUiPreferences } from '../ui-preferences-seed'

import { composer, webappLaunchLink, withWebapp } from './harness'

/**
 * The Appearance artwork row: a picture the person picks, and the switch that takes it away.
 *
 * The row is the only place the artwork is chosen or dropped, so this pass walks it the way a
 * reader does — open Appearance, pick a picture, look at the chat behind it, then turn the
 * artwork off — and reads the result off `<html data-artwork-dark>`, which is what actually
 * paints, not the picker's own "selected" mark.
 */
test('the Appearance artwork row paints a picture and turns it off', async ({}, testInfo) => {
  test.setTimeout(900_000)

  await withWebapp('artwork-switch', async (sandbox, provider, browser) => {
    provider.script('U20-artwork', [{ text: ['Baik, ini jawabannya.'] }])

    const out = process.env.AERO_E2E_OUT || testInfo.outputPath()
    mkdirSync(out, { recursive: true })

    const context = await browser.newContext({ colorScheme: 'dark', viewport: { width: 1280, height: 900 } })
    const page = await context.newPage()
    const painted = () => page.evaluate(() => document.documentElement.dataset.artworkDark ?? '')

    // The renderer mounts after the launch page loads and boots onto the chat: a hash set before the
    // router exists is overwritten by the default route, so wait for the app, then re-ask.
    const openAppearance = async () => {
      await expect(composer(page)).toBeVisible({ timeout: 180_000 })

      for (let attempt = 0; attempt < 5; attempt += 1) {
        await page.evaluate(() => (window.location.hash = '#/settings?tab=config:appearance'))

        if (
          await page
            .locator('label.discovery-artwork')
            .first()
            .waitFor({ state: 'visible', timeout: 15_000 })
            .then(() => true)
            .catch(() => false)
        ) {
          return
        }
      }

      await expect(page.locator('label.discovery-artwork').first()).toBeVisible({ timeout: 15_000 })
    }

    // Back to the chat without the launch link: that link is one-use, so `goBack()` re-requests a
    // spent ticket and the app never mounts. A hash change keeps the renderer alive.
    const backToChat = async () => {
      await page.evaluate(() => (window.location.hash = '#/'))
      await expect(composer(page)).toBeVisible({ timeout: 120_000 })
    }

    try {
      await page.goto(webappLaunchLink(sandbox))
      await openAppearance()

      // The sandbox starts on "No background": pick a picture the way a reader would.
      await page.locator('label.discovery-artwork[data-artwork="forest"]').click()
      await expect.poll(painted, { timeout: 30_000 }).not.toBe('none')
      await page.screenshot({ path: join(out, '1-artwork-chosen.png'), fullPage: true })

      await backToChat()
      await page.screenshot({ path: join(out, '2-artwork-behind-chat.png'), fullPage: true })

      await openAppearance()
      await page.getByRole('switch', { name: /background artwork/i }).click()
      await expect.poll(painted, { timeout: 30_000 }).toBe('none')
      await page.screenshot({ path: join(out, '3-artwork-off.png'), fullPage: true })

      await backToChat()
      await page.screenshot({ path: join(out, '4-chat-without-artwork.png'), fullPage: true })
    } finally {
      await context.close()
    }
  })
})

/**
 * Background artwork on a theme that is not the default one.
 *
 * The lane that runs this file skips draft pull requests (`chat-ui-surfaces-e2e.yml`, the job's
 * `if:`), so the PR has to be ready for review before any of these pictures exist.
 *
 * The artwork used to be Portal-only: the Appearance row disabled its switch and picker and told the
 * reader to switch theme. It now paints on every theme, so this pass proves the two states a reader
 * cares about on Paper Gray — artwork on, artwork off — from the app itself, and reads the result off
 * `<html data-artwork-dark>`, which is what actually paints. The full-page screenshots are the visual
 * proof for the PR: the sandbox that wrote the change cannot build the Webapp renderer.
 */
test('Paper Gray paints background artwork, and turns it off again', async ({}, testInfo) => {
  test.setTimeout(900_000)

  await withWebapp('artwork-paper-gray', async (sandbox, provider, browser) => {
    provider.script('U20-artwork-paper', [{ text: ['Baik, ini jawabannya.'] }])

    const out = process.env.AERO_E2E_OUT || testInfo.outputPath()
    mkdirSync(out, { recursive: true })

    const context = await browser.newContext({ colorScheme: 'dark', viewport: { width: 1280, height: 900 } })

    // The theme is read before the renderer mounts (themes/context.tsx), so it has to be in storage on
    // the first paint: clicking a swatch afterwards would prove a switch, not the theme it boots in.
    await context.addInitScript(() => window.localStorage.setItem('hermes-desktop-theme-v2', 'paper'))

    const page = await context.newPage()
    const painted = () => page.evaluate(() => document.documentElement.dataset.artworkDark ?? '')
    const storedTheme = () => page.evaluate(() => window.localStorage.getItem('hermes-desktop-theme-v2') ?? '')

    const openAppearance = async () => {
      await expect(composer(page)).toBeVisible({ timeout: 180_000 })

      for (let attempt = 0; attempt < 5; attempt += 1) {
        await page.evaluate(() => (window.location.hash = '#/settings?tab=config:appearance'))

        if (
          await page
            .locator('label.discovery-artwork')
            .first()
            .waitFor({ state: 'visible', timeout: 15_000 })
            .then(() => true)
            .catch(() => false)
        ) {
          return
        }
      }

      await expect(page.locator('label.discovery-artwork').first()).toBeVisible({ timeout: 15_000 })
    }

    // A hash change keeps the renderer alive: the launch link is one-use, so `goBack()` would spend a
    // ticket that is already gone.
    const backToChat = async () => {
      await page.evaluate(() => (window.location.hash = '#/'))
      await expect(composer(page)).toBeVisible({ timeout: 120_000 })
    }

    try {
      await page.goto(webappLaunchLink(sandbox))
      await openAppearance()

      await expect.poll(storedTheme, { timeout: 60_000 }).toBe('paper')

      // The row is usable on this theme: no disabled picker, no "switch to Portal" note.
      await expect(page.getByRole('switch', { name: /background artwork/i })).toBeEnabled()
      await expect(page.getByText(/only available on the default Portal theme/i)).toHaveCount(0)

      // Artwork ON: pick a picture the way a reader would, then look at the chat behind it.
      await page.locator('label.discovery-artwork[data-artwork="forest"]').click()
      await expect.poll(painted, { timeout: 30_000 }).not.toBe('none')
      await page.screenshot({ path: join(out, 'paper-1-artwork-on-appearance.png'), fullPage: true })

      await backToChat()
      await expect.poll(painted, { timeout: 30_000 }).not.toBe('none')
      await page.screenshot({ path: join(out, 'paper-2-artwork-on-chat.png'), fullPage: true })

      // Artwork OFF: the switch, then the same chat page again.
      await openAppearance()
      await page.getByRole('switch', { name: /background artwork/i }).click()
      await expect.poll(painted, { timeout: 30_000 }).toBe('none')
      await page.screenshot({ path: join(out, 'paper-3-artwork-off-appearance.png'), fullPage: true })

      await backToChat()
      await expect.poll(painted, { timeout: 30_000 }).toBe('none')
      await page.screenshot({ path: join(out, 'paper-4-artwork-off-chat.png'), fullPage: true })
    } finally {
      await context.close()
    }
  })
})


/**
 * Background artwork on every theme, one full-page screenshot per theme and mode.
 *
 * The artwork used to be Portal-only. This pass is the evidence that it now paints on each built-in
 * theme without breaking the reading: same picture everywhere (`forest`), the chat open, artwork on,
 * one file per theme named `<theme>-<mode>.png`, plus two controls with the artwork off (Paper Gray
 * and Noir) so the difference is visible side by side.
 *
 * The theme and mode are seeded before launch rather than clicked, because that is the state a
 * reader boots into and it keeps every screenshot comparable. `data-artwork-dark` on `<html>` is
 * what actually paints, so each pass records it in `matrix.txt` next to the pictures.
 */

const LIGHT_AND_DARK = [
  'portal',
  'nous',
  'github',
  'catppuccin',
  'everforest',
  'solarized',
  'classic',
  'noir',
  'paper',
  'paper-warm'
]

/** Palettes that define only one mode; a second screenshot would repeat the first. */
const SINGLE_MODE = ['midnight', 'ember', 'mono', 'cyberpunk', 'slate', 'nous-alt']

/**
 * Themes the artwork gate blocks, and why. An explicit list, not an import: a spec that reads its
 * expectation from the code under test cannot catch that code losing a theme.
 *
 * `solarized` is blocked for contrast, not for taste: its primary text measures 4.75:1 on its own
 * canvas and 4.24:1 over the artwork veil, under the 4.5:1 floor (`app/redesign/artwork-themes.ts`).
 * Both of its modes therefore paint the ground and no picture, which is the correct outcome.
 */
const EXPECTED_BLOCKED = new Set(['solarized'])

const CASES: { theme: string; mode: 'light' | 'dark'; artwork: string }[] = [
  ...LIGHT_AND_DARK.flatMap(theme => [
    { theme, mode: 'light' as const, artwork: 'forest' },
    { theme, mode: 'dark' as const, artwork: 'forest' }
  ]),
  ...SINGLE_MODE.map(theme => ({ theme, mode: 'dark' as const, artwork: 'forest' })),
  // Controls: the same themes with no artwork, so "on" has something to be compared against. They
  // cover a theme the shell paints from its own seeds and plain presets, so the pixel proof is not
  // one theme twice.
  { theme: 'paper', mode: 'dark', artwork: 'none' },
  { theme: 'noir', mode: 'dark', artwork: 'none' },
  { theme: 'everforest', mode: 'dark', artwork: 'none' },
  { theme: 'github', mode: 'dark', artwork: 'none' }
]

const out = (testInfo: { outputPath: () => string }) => process.env.AERO_E2E_OUT || testInfo.outputPath()

for (const item of CASES) {
  const name = `${item.theme}-${item.mode}${item.artwork === 'none' ? '-off' : ''}`

  test(`artwork behind the chat: ${name}`, async ({}, testInfo) => {
    test.setTimeout(300_000)

    await withWebapp(`artwork-${name}`, async (sandbox, provider, browser) => {
      provider.script(`U20-${name}`, [{ text: ['Baik, ini jawabannya.'] }])

      const dir = out(testInfo)
      mkdirSync(dir, { recursive: true })

      seedUiPreferences(
        sandbox.hermesHome,
        {
          ...DISCOVERY_SPLASHES_SEEN,
          'hermes-desktop-theme-v2': item.theme,
          'hermes-desktop-mode-v1': item.mode,
          'hermes.desktop.portalArtwork.v1': item.artwork
        },
        { overwrite: true }
      )

      const context = await browser.newContext({
        colorScheme: item.mode,
        reducedMotion: 'reduce',
        viewport: { width: 1280, height: 900 }
      })
      const page = await context.newPage()
      const painted = () => page.evaluate(() => document.documentElement.dataset.artworkDark ?? '')

      try {
        await page.goto(webappLaunchLink(sandbox))
        await expect(composer(page)).toBeVisible({ timeout: 180_000 })

        // The composer exists under the boot overlay, so waiting for it alone catches the splash
        // ("Let's set up your agent / Starting Hermes…"). A picture of the splash proves nothing
        // about the artwork, so the pass fails rather than recording a number for it.
        await expect(page.getByText(/Starting Hermes/)).toHaveCount(0, { timeout: 120_000 })
        await expect(page.locator('[data-chat-surface]').first()).toBeVisible({ timeout: 60_000 })

        // The artwork layer loads its picture after the first paint; give it the frame it needs so a
        // screenshot never catches the ground colour alone.
        await page.waitForTimeout(1_500)

        // The artwork's box and a sample of the picture itself, printed for every theme: the PR asks
        // for the numbers, and a 30 MB artifact is not something a reader can open.
        const geometry = await page.evaluate(async () => {
          const cs = getComputedStyle(document.documentElement)
          const num = (name: string) => Number.parseFloat(cs.getPropertyValue(name)) || 0
          const unit = Math.max(window.innerWidth / 1280, window.innerHeight / 880)
          const image = cs.getPropertyValue('--artwork-image').trim()
          const url = /url\(["']?([^"')]+)["']?\)/.exec(image)?.[1] ?? null
          let sample: string | null = null

          if (url) {
            try {
              const img = new Image()

              img.src = url
              await img.decode()
              const canvas = document.createElement('canvas')

              canvas.width = 1
              canvas.height = 1
              const ctx = canvas.getContext('2d')

              ctx?.drawImage(img, img.width / 2, img.height / 2, 1, 1, 0, 0, 1, 1)
              const [r, g, b, a] = ctx?.getImageData(0, 0, 1, 1).data ?? [0, 0, 0, 0]

              sample = `rgba(${r}, ${g}, ${b}, ${((a ?? 0) / 255).toFixed(2)})`
            } catch {
              sample = 'unreadable'
            }
          }

          return {
            box: {
              x: Math.round(window.innerWidth / 2 + (num('--artwork-x') - 635) * unit),
              y: Math.round(window.innerHeight / 2 + (num('--artwork-y') - 435) * unit),
              w: Math.round(num('--artwork-w') * unit),
              h: Math.round(num('--artwork-h') * unit)
            },
            artwork: /url\(["']?([^"')]+)["']?\)/.exec(image)?.[1]?.split('/').pop() ?? image.slice(0, 24),
            sample,
            canvas: cs.getPropertyValue('--portal-surface-canvas').trim(),
            veil: cs.getPropertyValue('--artwork-veil').trim()
          }
        })

        console.log(`ARTWORK GEOMETRY ${name} ${JSON.stringify(geometry)}`)

        // The bug this catches: a theme that quietly paints no artwork used to pass, because the pass
        // only recorded what it saw. A picture is now required of every theme the gate lets paint,
        // and a bare ground is required of the two states that must not.
        const shouldPaint = item.artwork !== 'none' && !EXPECTED_BLOCKED.has(item.theme)
        const paintsImage = geometry.artwork.endsWith('.avif')
        const paintsGround = geometry.artwork === '' || geometry.artwork.startsWith('linear-gradient')

        if (shouldPaint) {
          expect(geometry.box.w, `${name} paints a picture of real width`).toBeGreaterThan(0)
          expect(geometry.box.h, `${name} paints a picture of real height`).toBeGreaterThan(0)
          expect(paintsImage, `${name} paints an artwork file, not a bare ground`).toBe(true)
          expect(geometry.sample, `${name} samples a colour from its artwork`).toMatch(/^rgba\(/)
        } else {
          expect(paintsGround, `${name} paints the ground only`).toBe(true)
          expect(geometry.canvas, `${name} still names a canvas colour`).not.toBe('')
        }

        const state = await painted()
        // The attribute says what was decided; `--artwork-image` says whether a rule actually drew it,
        // which is the half the attribute alone cannot prove.
        const image = await page.evaluate(() =>
          getComputedStyle(document.documentElement).getPropertyValue('--artwork-image').trim().slice(0, 40)
        )

        appendFileSync(join(dir, 'matrix.txt'), `${name}\t${state}\t${image}\n`)

        await page.screenshot({ path: join(dir, `${name}.png`), fullPage: true })
      } finally {
        await context.close()
      }
    })
  })
}
