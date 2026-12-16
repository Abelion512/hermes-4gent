/**
 * The rest of the Aero card surface, in the running app.
 *
 * The unit suites lock each card's shape and the words it keeps; these specs
 * prove the same cards reach a real transcript through the real renderer: the
 * app boots, a `::ui` directive arrives in the chat, the card draws its own
 * surface (not the prose fallback), and the words the answer carries are the
 * words the reader sees.
 *
 * One test per kind, each with its own scripted marker, so a failure names the
 * card that broke and the screenshots of the other cards still exist.
 */

import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test'

import { composer, renderedTranscript, send, webappLaunchLink, withWebapp } from './harness'

/** Every card on the new surface paints this container query on its root; the prose fallback does not. */
const CARD_SHELL = 'div[style*="container-type"]'

const STATUS =
  '::ui{version="1" id="e2e-status" kind="status" title="Gerbang rilis" items="Hook:siap|Kredensial:blocked|CI:siap"}'
const TABLE =
  '::ui{version="1" id="e2e-table" kind="table" title="Tiga paket" columns="Paket|Harga (Rp)|Kuota" rows="Hemat;8.299.000;10|Reguler;12.000.000;50|Besar;19.000.000;200"}'
const WIZARD =
  '::ui{version="1" id="e2e-wizard" kind="wizard" title="Rotasi rilis" steps="OpenCode|Hermes|9router"}'
const TRACE =
  '::ui{version="1" id="e2e-trace" kind="trace" title="Kenapa jawabannya begini" steps="Input dibaca|Bukti dari tes|Keputusan diambil"}'
const COMPARE =
  '::ui{version="1" id="e2e-compare" kind="compare" title="Dua jalan" left="OpenCode|Lebih murah" right="Hermes|Lebih rapi" pick="right"}'
const FORM =
  '::ui{version="1" id="e2e-form" kind="form" title="Data pengiriman" fields="Nama|Catatan" submit="Kirim data"}'

async function shot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  const path = testInfo.outputPath(`${name}.png`)
  await page.screenshot({ path, fullPage: false })
  await testInfo.attach(name, { path, contentType: 'image/png' })
}

/**
 * One card journey: a sandbox gateway serving the built renderer to a fresh
 * Chromium, the model scripted to answer `marker` with `directive`, and the
 * card handed to `body` once it is on screen.
 */
async function cardJourney(
  label: string,
  marker: string,
  directive: string,
  testInfo: TestInfo,
  body: (card: Locator, page: Page) => Promise<void>
): Promise<void> {
  await withWebapp(label, async (sandbox, provider, browser) => {
    provider.script(marker, [{ text: ['Siap, ini kartunya. ', `\n${directive}\n`] }])

    const context = await browser.newContext({ colorScheme: 'dark', viewport: { width: 520, height: 940 } })

    try {
      const page = await context.newPage()
      await page.goto(webappLaunchLink(sandbox))
      // A click that cannot be honoured must fail with the element it wanted, not run the test out of time.
      page.setDefaultTimeout(30_000)
      await expect(composer(page)).toBeVisible({ timeout: 120_000 })

      await send(page, `${marker} tolong tampilkan kartunya`)

      // Wait for the reply itself first, so a missing card can be told apart from a missing answer.
      await expect
        .poll(async () => (await renderedTranscript(page)).fullText, { timeout: 120_000, message: 'the reply arrived' })
        .toContain('Siap')

      const transcript = (await renderedTranscript(page)).fullText
      console.log('TRANSCRIPT >>>', transcript.slice(0, 1500))

      // The reply arrives a moment before the card mounts, so give the card its own deadline and keep
      // what the page actually said when it never comes.
      const card = page.locator(CARD_SHELL).first()
      try {
        await expect(card).toBeVisible({ timeout: 60_000 })
      } catch (error) {
        console.log('NO CARD IN DOM >>>', (await page.locator('body').innerText()).slice(0, 3000))
        await shot(page, testInfo, `no-card-${label}`)
        throw error
      }

      await body(card, page)
    } finally {
      await context.close()
    }
  })
}

test('the status card counts what is done and opens the rows that are fine', async ({}, testInfo) => {
  await cardJourney('aero-status', 'U1-aerostatus', STATUS, testInfo, async (card, page) => {
    await expect(card.getByText('Gerbang rilis', { exact: true })).toBeVisible()
    // One count for the reader, and it agrees with the rows underneath it.
    await expect(card.getByText('1 dari 3 belum beres', { exact: true })).toBeVisible()
    await expect(card.getByText('Kredensial', { exact: true })).toBeVisible()
    await expect(card.getByText('blocked', { exact: true })).toBeVisible()
    // The rows that are fine stay behind one control that names what it opens.
    const fine = card.getByRole('button', { name: 'lihat 2 yang siap' })
    await expect(fine).toBeVisible()
    await expect(card.getByText('Hook', { exact: true })).toHaveCount(0)

    await fine.click()
    await expect(card.getByRole('button', { name: 'sembunyikan 2 yang siap' })).toBeVisible()
    await expect(card.getByText('Hook', { exact: true })).toBeVisible()
    await expect(card.getByText('CI', { exact: true })).toBeVisible()

    await shot(page, testInfo, 'aero-status')
  })
})

test('the table card keeps the numbers with their unit and marks the cheapest in words', async ({}, testInfo) => {
  await cardJourney('aero-table', 'U1-aerotable', TABLE, testInfo, async (card, page) => {
    await expect(card.getByText('Tiga paket', { exact: true })).toBeVisible()
    await expect(card.locator('th', { hasText: 'Harga (Rp)' })).toBeVisible()
    await expect(card.getByText('Hemat', { exact: true })).toBeVisible()
    // A number carries the unit its own column declares.
    await expect(card.getByText('Rp8.299.000', { exact: true })).toBeVisible()
    await expect(card.getByText('Rp19.000.000', { exact: true })).toBeVisible()
    // The winner is a word, not a second meaning for the status markers.
    await expect(card.getByText('termurah', { exact: true })).toBeVisible()

    await shot(page, testInfo, 'aero-table')
  })
})

test('the wizard card moves one step at a time and sends the step it is on', async ({}, testInfo) => {
  await cardJourney('aero-wizard', 'U1-aerowizard', WIZARD, testInfo, async (card, page) => {
    await expect(card.getByText('Rotasi rilis', { exact: true })).toBeVisible()
    // The label and the bar measure the same thing: where the reader is in the sequence.
    await expect(card.getByText('Pertanyaan 1 dari 3', { exact: true })).toBeVisible()
    await expect(card.getByText('OpenCode', { exact: true })).toBeVisible()

    await card.getByRole('button', { name: 'Lanjut' }).click()

    await expect
      .poll(async () => (await renderedTranscript(page)).fullText, { timeout: 60_000 })
      .toContain('Langkah 1 dari 3: OpenCode')
    await expect(card.getByText('Pertanyaan 2 dari 3', { exact: true })).toBeVisible()
    await expect(card.getByText('Hermes', { exact: true })).toBeVisible()

    await shot(page, testInfo, 'aero-wizard')
  })
})

test('the trace card names the steps and keeps them one click away', async ({}, testInfo) => {
  await cardJourney('aero-trace', 'U1-aerotrace', TRACE, testInfo, async (card, page) => {
    await expect(card.getByText('Kenapa jawabannya begini', { exact: true })).toBeVisible()
    const summary = card.getByText('Kenapa: 3 langkah', { exact: true })
    await expect(summary).toBeVisible()

    await summary.click()
    await expect(card.getByText('1. Input dibaca', { exact: true })).toBeVisible()
    await expect(card.getByText('3. Keputusan diambil', { exact: true })).toBeVisible()

    await shot(page, testInfo, 'aero-trace')
  })
})

test('the compare card aligns the two sides and says which one is picked', async ({}, testInfo) => {
  await cardJourney('aero-compare', 'U1-aerocompare', COMPARE, testInfo, async (card, page) => {
    await expect(card.getByText('Dua jalan', { exact: true })).toBeVisible()
    await expect(card.getByText('dipilih', { exact: true })).toBeVisible()
    // Row i on the left sits on the same line as row i on the right.
    await expect(card.locator('[data-side="left"][data-row="0"]')).toHaveText('OpenCode')
    await expect(card.locator('[data-side="right"][data-row="0"]')).toHaveText('Hermes')
    await expect(card.locator('[data-side="left"][data-row="1"]')).toHaveText('Lebih murah')
    await expect(card.locator('[data-side="right"][data-row="1"]')).toHaveText('Lebih rapi')

    await shot(page, testInfo, 'aero-compare')
  })
})

test('the form card takes the values and sends them through the owning chat', async ({}, testInfo) => {
  await cardJourney('aero-form', 'U1-aeroform', FORM, testInfo, async (card, page) => {
    await expect(card.getByText('Data pengiriman', { exact: true })).toBeVisible()

    const inputs = card.locator('input[type="text"]')
    await expect(inputs).toHaveCount(2)
    await inputs.nth(0).fill('Abel')
    await inputs.nth(1).fill('tes')

    await card.getByRole('button', { name: 'Kirim data' }).click()

    await expect
      .poll(async () => (await renderedTranscript(page)).fullText, { timeout: 60_000 })
      .toContain('Nama=Abel; Catatan=tes')

    await shot(page, testInfo, 'aero-form')
  })
})
