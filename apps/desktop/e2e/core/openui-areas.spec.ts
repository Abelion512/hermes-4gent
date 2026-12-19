/**
 * Every chat pane is the same chat, so OpenUI is the renderer in all of them.
 *
 * The app draws a transcript in more than one place at a time: the session you
 * are reading, and a second session opened beside it in a split. Both mount the
 * same `ChatView` → `Thread` → `MarkdownTextSurface` tree, so both reach the one
 * switch (`localStorage['hermes.aero.openui']`) through the same paragraph slot.
 * That is a claim about code; this spec is where it becomes a picture.
 *
 * Two panes, two different cards, on screen at once:
 *
 *  - the session in the primary pane answers with a `chart` card;
 *  - a second session opened with "Open in split → Down" answers with a `choice`
 *    card, and it must appear inside THAT pane, not the first one.
 *
 * Each card is measured where it is drawn, each pane is photographed, and the
 * report names the pane index the card was found in, so a card that silently
 * landed in the wrong pane cannot pass as a pane that drew it.
 */

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { expect, test, type Locator, type Page } from '@playwright/test'

import { composer, send, webappLaunchLink, withWebapp } from './harness'

const OUT = (fallback: string) => process.env.AERO_E2E_OUT || fallback

/** The one switch. `0` turns every OpenUI surface off without a rebuild. */
const SWITCH = 'hermes.aero.openui'

type Card = { directive: string; kind: string; marker: string }

/** The primary pane's card: a chart, so the two pictures cannot be confused. */
const FIRST: Card = {
  directive:
    '::ui{version="1" id="areas-chart" kind="chart" title="Pesanan per hari" labels="Senin|Selasa|Rabu" values="12|4|0" unit="pesanan" source="Rekap toko 14 Des"}',
  kind: 'chart',
  marker: 'U21-areaschart'
}

/** The second pane's card: a choice, a different kind and a different shape. */
const SECOND: Card = {
  directive:
    '::ui{version="1" id="areas-choice" kind="choice" title="Makan malam ini buat acara apa?" options="Keluarga|Nongkrong bareng temen|Date" step="2" of="4"}',
  kind: 'choice',
  marker: 'U21-areaschoice'
}

type Measured = { buttons: number; height: number; text: number; width: number }

const measure = (card: Locator): Promise<Measured> =>
  card.evaluate(element => {
    const box = element.getBoundingClientRect()

    return {
      buttons: element.querySelectorAll('button').length,
      height: Math.round(box.height),
      text: (element.textContent ?? '').trim().length,
      width: Math.round(box.width)
    }
  })

/** Which chat pane an element is drawn in, as an index into `[data-chat-surface]`. */
const paneIndexOf = (card: Locator): Promise<number> =>
  card.evaluate(element => {
    const panes = [...document.querySelectorAll('[data-chat-surface]')]
    const pane = element.closest('[data-chat-surface]')

    return pane ? panes.indexOf(pane) : -1
  })

/**
 * Type into ONE pane's composer. The harness `send` takes the first visible
 * composer on the page, which is the wrong one as soon as a second pane is on
 * screen — so the box is scoped to the pane under test.
 */
async function sendIn(pane: Locator, text: string): Promise<void> {
  const box = pane.locator('[data-slot="composer-root"] [contenteditable="true"]').filter({ visible: true }).first()
  await expect(box, 'the pane has a composer').toBeVisible({ timeout: 120_000 })

  const probe = text.slice(0, 12)
  await box.click()
  await box.fill(text)
  await expect(box).toContainText(probe)

  await expect
    .poll(
      async () => {
        const draft = (await box.textContent().catch(() => '')) ?? ''

        if (!draft.includes(probe)) {
          return 'accepted'
        }

        await box.press('Enter')

        return 'pending'
      },
      { intervals: [1_000, 2_000, 4_000], timeout: 120_000 }
    )
    .toBe('accepted')
}

test('a second chat pane draws its own card through the one switch', async ({}, testInfo) => {
  test.setTimeout(1_800_000)

  await withWebapp('openui-areas', async (sandbox, provider, browser) => {
    provider.script(FIRST.marker, [{ text: ['Ini kartunya.', `\n${FIRST.directive}\n`] }])
    provider.script(SECOND.marker, [{ text: ['Ini kartunya.', `\n${SECOND.directive}\n`] }])

    const out = OUT(testInfo.outputPath())
    mkdirSync(out, { recursive: true })

    const context = await browser.newContext({ colorScheme: 'dark', viewport: { width: 1280, height: 900 } })
    // The switch is the product default; seeding it keeps this pass about the
    // panes, not the toggle.
    await context.addInitScript((key: string) => window.localStorage.setItem(key, '1'), SWITCH)
    const page = await context.newPage()

    try {
      await page.goto(webappLaunchLink(sandbox))
      await expect(composer(page)).toBeVisible({ timeout: 180_000 })

      // ── pane 1: the session the app opens on ──────────────────────────────
      await send(page, `${FIRST.marker} tampilkan kartu`)

      const firstCard = page.locator(`[data-aero-openui="card"][data-aero-kind="${FIRST.kind}"]`).last()
      await expect(firstCard, `${FIRST.kind} is drawn in the primary pane`).toBeVisible({ timeout: 120_000 })
      const firstPane = await paneIndexOf(firstCard)
      expect(firstPane, 'the first card sits in a chat pane').toBeGreaterThanOrEqual(0)

      // ── a second chat pane, opened the way a reader opens one ─────────────
      const newChatButton = page.locator('[data-slot="new-session-split"] button').first()
      await expect(newChatButton).toBeVisible({ timeout: 30_000 })
      await newChatButton.click({ button: 'right' })

      const splitTrigger = page.getByRole('menuitem', { name: 'Open in split' })
      await expect(splitTrigger).toBeVisible({ timeout: 10_000 })
      await splitTrigger.hover()

      const downItem = page.getByRole('menuitem', { name: 'Down', exact: true })
      await expect(downItem).toBeVisible({ timeout: 10_000 })
      await downItem.click()

      await expect(page.locator('[data-chat-surface]'), 'two chat panes on screen').toHaveCount(2, { timeout: 30_000 })

      // The new pane is the one WITHOUT the first card: the app may stack the
      // split above or below, and the test follows the picture rather than a
      // guessed DOM order.
      const secondPaneIndex = firstPane === 0 ? 1 : 0
      const secondPane = page.locator('[data-chat-surface]').nth(secondPaneIndex)
      await expect(secondPane, 'the second pane is on screen').toBeVisible({ timeout: 30_000 })

      // ── pane 2: its own session, its own card ─────────────────────────────
      await sendIn(secondPane, `${SECOND.marker} tampilkan kartu`)

      const secondCard = secondPane.locator(`[data-aero-openui="card"][data-aero-kind="${SECOND.kind}"]`).last()
      await expect(secondCard, `${SECOND.kind} is drawn in the second pane`).toBeVisible({ timeout: 120_000 })

      const secondPaneOfCard = await paneIndexOf(secondCard)
      expect(secondPaneOfCard, 'the second card is drawn in the second pane').toBe(secondPaneIndex)

      // Both cards, still drawn, at the same time: a pane that drew its card
      // and then lost it to the other pane's render would fail here.
      await expect(firstCard, 'the first pane keeps its card').toBeVisible()
      await expect(secondCard, 'the second pane keeps its card').toBeVisible()

      const first = await measure(firstCard)
      const second = await measure(secondCard)

      expect(first.text, `${FIRST.kind} carries its words`).toBeGreaterThan(0)
      expect(second.text, `${SECOND.kind} carries its words`).toBeGreaterThan(0)
      expect(first.height, `${FIRST.kind} has a body`).toBeGreaterThan(24)
      expect(second.height, `${SECOND.kind} has a body`).toBeGreaterThan(24)

      // Nothing fell back: every `[data-aero-kind]` on screen is an OpenUI card.
      const counts = await page.evaluate(() => ({
        all: document.querySelectorAll('[data-aero-kind]').length,
        openui: document.querySelectorAll('[data-aero-openui="card"]').length,
        panes: document.querySelectorAll('[data-chat-surface]').length,
        rejected: document.querySelectorAll('[data-aero-openui="rejected"]').length,
        unavailable: document.querySelectorAll('[data-aero-openui="unavailable"]').length
      }))

      expect(counts.panes, 'both panes are mounted').toBe(2)
      expect(counts.rejected + counts.unavailable, 'the library rejected nothing').toBe(0)
      expect(counts.openui, 'every card on screen was drawn by OpenUI').toBe(counts.all)

      await page.screenshot({ path: join(out, 'openui-areas-two-panes.png'), fullPage: true })
      await page.locator('[data-chat-surface]').nth(firstPane).screenshot({ path: join(out, 'openui-areas-pane-1.png') })
      await secondPane.screenshot({ path: join(out, 'openui-areas-pane-2.png') })

      const summary = [
        `switch=${SWITCH}=1 panes=${counts.panes} cards=${counts.all} openui=${counts.openui}`,
        `pane=${firstPane} kind=${FIRST.kind} textLen=${first.text} buttons=${first.buttons} height=${first.height} width=${first.width}`,
        `pane=${secondPaneOfCard} kind=${SECOND.kind} textLen=${second.text} buttons=${second.buttons} height=${second.height} width=${second.width}`
      ].join('\n')

      writeFileSync(join(out, 'openui-areas.txt'), `${summary}\n`)
      console.log(`OPENUI AREAS >>>\n${summary}`)
    } finally {
      await context.close()
    }
  })
})

/**
 * What the map card actually draws, and how long its basemap took to arrive.
 *
 * The first pass photographed pins on an empty panel and read it as "no basemap";
 * that picture was taken the moment the card mounted. The map now says which
 * basemap it is showing (`data-map-basemap`), so this pass waits for the map's own
 * word, times the first tile, and photographs the card after that word — not after
 * "the card is visible". A map that never gets a tile stays `background`, and the
 * run reports that instead of a picture that could pass for a street map.
 */
const MAP: Card = {
  directive: '::ui{version="1" id="areas-map" kind="map" title="Tiga titik" places="Kantor;1.2;110.3|Rumah;1.4;110.5"}',
  kind: 'map',
  marker: 'U21-areasmap'
}

test('the map card says which basemap it drew, and how long the first tile took', async ({}, testInfo) => {
  test.setTimeout(900_000)

  await withWebapp('openui-map', async (sandbox, provider, browser) => {
    provider.script(MAP.marker, [{ text: ['Ini kartunya.', `\n${MAP.directive}\n`] }])

    const out = OUT(testInfo.outputPath())
    mkdirSync(out, { recursive: true })

    const context = await browser.newContext({ colorScheme: 'dark', viewport: { width: 1280, height: 900 } })
    await context.addInitScript((key: string) => window.localStorage.setItem(key, '1'), SWITCH)
    const page = await context.newPage()

    try {
      await page.goto(webappLaunchLink(sandbox))
      await expect(composer(page)).toBeVisible({ timeout: 180_000 })

      const started = Date.now()
      await send(page, `${MAP.marker} tampilkan kartu`)

      const card = page.locator(`[data-aero-openui="card"][data-aero-kind="${MAP.kind}"]`).last()
      await expect(card, 'the map card is drawn by OpenUI').toBeVisible({ timeout: 120_000 })

      const map = card.locator('[data-map-basemap]').first()
      await expect(map, 'the map says which basemap it drew').toBeVisible({ timeout: 60_000 })

      // Bounded: a provider that never answers must not hold the lane. The
      // answer is recorded either way, and `background` is a real answer.
      await page
        .waitForFunction(
          () => document.querySelector('[data-map-basemap="tiles"]') !== null,
          undefined,
          { timeout: 45_000 }
        )
        .catch(() => undefined)

      const firstTileMs = Date.now() - started
      const evidence = await map.evaluate(element => {
        const box = element.getBoundingClientRect()

        return {
          attribution: element.getAttribute('data-map-attribution') ?? '',
          basemap: element.getAttribute('data-map-basemap') ?? '',
          canvases: element.querySelectorAll('canvas').length,
          error: element.getAttribute('data-map-error') ?? '',
          height: Math.round(box.height),
          width: Math.round(box.width)
        }
      })

      // Attribution is part of the basemap, never an afterthought: a card that
      // claims tiles must also carry the credit for them.
      if (evidence.basemap === 'tiles') {
        expect(evidence.attribution, 'a tiled basemap carries its attribution').toContain('OpenStreetMap')
      }

      await page.screenshot({ path: join(out, 'openui-areas-map.png'), fullPage: true })
      await card.screenshot({ path: join(out, 'openui-areas-map-card.png') })

      const summary = [
        `kind=map openui=1 basemap=${evidence.basemap} firstTileMs=${firstTileMs} width=${evidence.width} height=${evidence.height}`,
        `canvases=${evidence.canvases} error="${evidence.error}"`,
        `attribution="${evidence.attribution}"`
      ].join('\n')

      writeFileSync(join(out, 'openui-areas-map.txt'), `${summary}\n`)
      console.log(`OPENUI MAP >>>\n${summary}`)
    } finally {
      await context.close()
    }
  })
})
