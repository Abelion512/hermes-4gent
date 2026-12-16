/**
 * The choice card in the running app, not in jsdom.
 *
 * The unit suite locks the card's contract against the component; this spec proves
 * the same three things where the reader actually sees them: the app boots, a
 * choice directive arrives in a real transcript, the unpicked options are hollow
 * and only the picked one is filled, the label and the bar agree on the position,
 * and Kirim jawaban puts the answer in the chat that owns the card.
 */

import { expect, test } from '@playwright/test'

import { composer, renderedTranscript, send, webappLaunchLink, withWebapp } from './harness'

// The scripted provider keys a turn on a marker shaped like U<n>-<slug>; anything else gets its
// default 'ok' reply, which is exactly how the first run failed.
const MARKER = 'U1-aerochoice'
const DIRECTIVE =
  '::ui{version="1" id="e2e-choice" kind="choice" title="Makan malam ini buat acara apa?" options="Keluarga|Nongkrong bareng temen|Date" step="2" of="4"}'
const ANSWER = 'Jawaban: Makan malam ini buat acara apa? - Nongkrong bareng temen'

const TRANSPARENT = 'rgba(0, 0, 0, 0)'

test('the choice card reads at a glance and its answer reaches the chat', async ({}, testInfo) => {
  await withWebapp('aero-choice-card', async (sandbox, provider, browser) => {
    provider.script(MARKER, [{ text: ['Siap, ini kartunya. ', `\n${DIRECTIVE}\n`] }])

    const context = await browser.newContext({ colorScheme: 'dark', viewport: { width: 520, height: 940 } })

    try {
      const page = await context.newPage()
      await page.goto(webappLaunchLink(sandbox))
      // A click that cannot be honoured must fail with the element it wanted, not run the test out of time.
      page.setDefaultTimeout(30_000)
      await expect(composer(page)).toBeVisible({ timeout: 120_000 })

      await send(page, `${MARKER} tolong tampilkan kartu pilihan`)

      // Wait for the reply itself first, so a missing card can be told apart from a missing answer.
      await expect
        .poll(async () => (await renderedTranscript(page)).fullText, { timeout: 120_000, message: 'the reply arrived' })
        .toContain('Siap')

      const transcript = (await renderedTranscript(page)).fullText
      console.log('TRANSCRIPT >>>', transcript.slice(0, 1500))

      const card = page.locator('fieldset.aero-choice')
      if ((await card.count()) === 0) {
        console.log('NO CARD IN DOM >>>', (await page.locator('body').innerText()).slice(0, 2000))
        await page.screenshot({ path: testInfo.outputPath('no-card.png'), fullPage: false })
      }

      await expect(card).toBeVisible({ timeout: 60_000 })

      const painted = () =>
        card.evaluate((element) => {
          const cardElement = element.closest('div[style]') as HTMLElement
          const markers = [...element.querySelectorAll('[data-tone-marker]')].map((marker) => {
            const style = getComputedStyle(marker)

            // The card asks for a 1.5px hairline; the browser snaps a border to whole device pixels,
            // so the assertion is "a hairline is there", not one exact snapped number.
            return { background: style.backgroundColor, borderWidth: parseFloat(style.borderTopWidth), borderStyle: style.borderTopStyle }
          })
          const track = [...cardElement.querySelectorAll('div')].find(
            (candidate) => getComputedStyle(candidate).height === '3px'
          )
          const fill = track?.firstElementChild as HTMLElement | null

          return {
            markers,
            trackWidth: track?.getBoundingClientRect().width ?? 0,
            fillWidth: fill?.getBoundingClientRect().width ?? 0,
            surface: getComputedStyle(cardElement).backgroundColor
          }
        })

      await expect(card.locator('[data-tone-marker]')).toHaveCount(3)
      const before = await painted()
      for (const marker of before.markers) {
        expect(marker.background, 'an unpicked mark is hollow').toBe(TRANSPARENT)
        expect(marker.borderStyle, 'the ring keeps a hairline border').toBe('solid')
        expect(marker.borderWidth, 'the ring keeps a hairline border').toBeGreaterThan(0)
        expect(marker.borderWidth, 'the ring stays a hairline').toBeLessThanOrEqual(2)
      }

      await expect(page.getByText('Pertanyaan 2 dari 4', { exact: true })).toBeVisible()
      expect(before.trackWidth, 'the progress track is painted').toBeGreaterThan(40)
      expect(
        before.fillWidth / before.trackWidth,
        `the bar fills to 2 of 4 (fill ${before.fillWidth} of ${before.trackWidth})`
      ).toBeGreaterThan(0.45)
      expect(before.fillWidth / before.trackWidth).toBeLessThan(0.55)

      await card.getByText('Nongkrong bareng temen', { exact: true }).click()
      const after = await painted()
      expect(after.markers[0].background, 'the other marks stay hollow').toBe(TRANSPARENT)
      expect(after.markers[2].background, 'the other marks stay hollow').toBe(TRANSPARENT)
      expect(after.markers[1].background, 'the picked mark is filled').not.toBe(TRANSPARENT)

      await page.screenshot({ path: testInfo.outputPath('aero-choice-picked.png'), fullPage: false })
      await testInfo.attach('aero-choice-picked', {
        path: testInfo.outputPath('aero-choice-picked.png'),
        contentType: 'image/png'
      })

      // The submit button is the card's, not the option fieldset's: the fieldset holds only the options.
      await page.getByRole('button', { name: 'Kirim jawaban' }).click()
      await expect
        .poll(async () => (await renderedTranscript(page)).fullText, { timeout: 60_000 })
        .toContain(ANSWER)

      await page.screenshot({ path: testInfo.outputPath('aero-choice-sent.png'), fullPage: false })
      await testInfo.attach('aero-choice-sent', {
        path: testInfo.outputPath('aero-choice-sent.png'),
        contentType: 'image/png'
      })
    } finally {
      await context.close()
    }
  })
})
