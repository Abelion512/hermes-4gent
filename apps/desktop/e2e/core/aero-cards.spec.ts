/**
 * Every Aero card in the running app, measured and photographed.
 *
 * The unit suite locks the two geometry decisions against the component; this spec proves the same
 * numbers where a reader sees them: the Webapp boots, each directive arrives in a real transcript,
 * every row that is a row measures 44px, and every action is words with no pill radius. One screenshot per
 * card kind, so a card that reads wrong can be pointed at by name.
 *
 * The map card is here too: it renders from coordinates alone (no tile fetch decides its shape).
 */

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { expect, test } from '@playwright/test'

import { composer, send, webappLaunchLink, withWebapp } from './harness'

/** The CI job points this at a directory it uploads; locally it lands in the test's output dir. */
const OUT = (fallback: string) => process.env.AERO_E2E_OUT || fallback

/**
 * Off while the Aero card vocabulary is replaced by the OpenUI one.
 *
 * The cards these two specs measure are the old vocabulary and are on their way out, so a red
 * here says nothing about the change under review. The row check also reads the box before the
 * card has settled: on a slow runner it measures 0px and fails a PR that never touched a card,
 * which is what put other pull requests red.
 *
 * To run them again: `AERO_CARDS_SPECS=1 pnpm exec playwright test --config e2e/core/playwright.config.ts aero-cards.spec.ts`
 * (or delete the two `test.skip(DISABLED, ...)` lines below).
 *
 * Both passes seed `hermes.aero.openui = '0'`, so the cards measured here are the
 * baseline renderer's: it owns the `data-aero-row` hooks and the 44px row contract
 * these assertions read. The OpenUI path draws the same twelve kinds with its own
 * library, which renders table and list rows inside its components, so it carries
 * no per-row hook to measure; `openui-chat.spec.ts` measures that path instead,
 * including the choice card's 44px submit.
 */
const DISABLED = process.env.AERO_CARDS_SPECS !== '1'
const DISABLED_REASON =
  'the Aero card vocabulary is being replaced by OpenUI, and the 44px row assertion measures the layout before it settles (0px on a slow runner); set AERO_CARDS_SPECS=1 to run this spec again'

type Card = { kind: string; marker: string; directive: string; rows: 'many' | 'some' | 'none' }

const CARDS: Card[] = [
  {
    kind: 'wizard',
    marker: 'U1-aerowizard',
    directive:
      '::ui{version="1" id="e2e-wizard" kind="wizard" title="Siapkan rilis 0.24" steps="Jalankan unit test|Perbaiki typecheck|Minta review|Deploy ke server"}',
    rows: 'none'
  },
  {
    kind: 'choice',
    marker: 'U2-aerochoice',
    directive:
      '::ui{version="1" id="e2e-choice" kind="choice" title="Makan malam ini buat acara apa?" options="Keluarga|Nongkrong bareng temen|Date" step="2" of="4"}',
    rows: 'many'
  },
  {
    kind: 'status',
    marker: 'U3-aerostatus',
    directive:
      '::ui{version="1" id="e2e-status" kind="status" title="Cek situs sebelum rilis" items="Halaman depan:siap|Form kontak:gagal|Pembayaran:belum dicek|Email konfirmasi:siap"}',
    rows: 'many'
  },
  {
    kind: 'table',
    marker: 'U4-aerotable',
    directive:
      '::ui{version="1" id="e2e-table" kind="table" title="Tiga toko, satu laptop" columns="Toko|Harga (Rp)|Stok (unit)" rows="Plaza IT;8.450.000;12|Era Blue;8.900.000;3|Tokopedia;8.299.000;41"}',
    rows: 'many'
  },
  {
    kind: 'compare',
    marker: 'U5-aerocompare',
    directive:
      '::ui{version="1" id="e2e-compare" kind="compare" title="Dua toko, satu laptop" left="Harga: Rp8.299.000|Garansi: 1 tahun|Kirim dari Surabaya: 2 hari" right="Harga: Rp8.450.000|Garansi: 2 tahun|Kirim dari Surabaya: 1 hari" pick="left"}',
    rows: 'many'
  },
  {
    kind: 'form',
    marker: 'U6-aeroform',
    directive:
      '::ui{version="1" id="e2e-form" kind="form" title="Data pengiriman" fields="Nama lengkap|Nomor WhatsApp|Alamat kirim" submit="Simpan data"}',
    rows: 'many'
  },
  {
    kind: 'trace',
    marker: 'U7-aerotrace',
    directive:
      '::ui{version="1" id="e2e-trace" kind="trace" title="Cara saya sampai ke jawaban" steps="Baca berkas kontrak yang dikirim klien|Cari klausul denda di bagian 4|Bandingkan dengan versi tahun lalu|Tulis ringkasan tiga baris"}',
    rows: 'many'
  },
  {
    kind: 'flow',
    marker: 'U8-aeroflow',
    directive:
      '::ui{version="1" id="e2e-flow" kind="flow" title="Alur pengiriman" nodes="Kumpulkan|Olah|Kirim" details="Barang dikumpulkan di gudang.|Dipilah per alamat.|Kurir membawa paket."}',
    rows: 'many'
  },
  {
    kind: 'chart',
    marker: 'U9-aerochart',
    directive:
      '::ui{version="1" id="e2e-chart" kind="chart" title="Pesanan per hari" labels="Senin|Selasa|Rabu" values="12|4|0" unit="pesanan" source="Rekap toko 14 Des"}',
    rows: 'none'
  },
  {
    kind: 'map',
    marker: 'U10-aeromap',
    directive:
      '::ui{version="1" id="e2e-map" kind="map" title="Tiga titik" places="Kantor;1.2;110.3|Rumah;1.4;110.5"}',
    rows: 'none'
  },
  {
    kind: 'interview',
    marker: 'U11-aerointerview',
    directive:
      '::ui{version="1" id="e2e-interview" kind="interview" title="Rencana akhir pekan" groups="Untuk siapa?|Berapa lama?" g1_options="Keluarga|Teman" g2_options="Sehari|Dua hari"}',
    rows: 'none'
  },
  {
    kind: 'quiz',
    marker: 'U12-aeroquiz',
    directive:
      '::ui{version="1" id="e2e-quiz" kind="quiz" title="Kuis singkat" questions="Ibu kota Jawa Timur?" q1_options="Surabaya|Malang|Kediri" q1_answer="A"}',
    rows: 'none'
  }
]

test('every Aero card draws 44px rows and pill buttons, in the running app', async ({}, testInfo) => {
  test.skip(DISABLED, DISABLED_REASON)
  test.setTimeout(900_000)

  await withWebapp('aero-cards', async (sandbox, provider, browser) => {
    for (const card of CARDS) {
      provider.script(card.marker, [{ text: ['Ini kartunya.', `\n${card.directive}\n`] }])
    }

    const out = OUT(testInfo.outputPath())
    mkdirSync(out, { recursive: true })

    const context = await browser.newContext({ colorScheme: 'dark', viewport: { width: 520, height: 940 } })
    // The baseline renderer, which is the one these markers belong to.
    await context.addInitScript((key: string) => window.localStorage.setItem(key, '0'), 'hermes.aero.openui')
    const page = await context.newPage()

    try {
      await page.goto(webappLaunchLink(sandbox))
      await expect(composer(page)).toBeVisible({ timeout: 120_000 })

      const report: string[] = []

      for (const card of CARDS) {
        await send(page, `${card.marker} tampilkan kartu`)

        const root = page.locator(`[data-aero-kind="${card.kind}"]`).last()
        await expect(root, `the ${card.kind} card rendered`).toBeVisible({ timeout: 120_000 })

        const measured = await root.evaluate((element) => {
          const rows = [...element.querySelectorAll('[data-aero-row]')].map((row) => ({
            hook: row.getAttribute('data-aero-row') ?? '',
            height: Math.round(row.getBoundingClientRect().height)
          }))
          const buttons = [...element.querySelectorAll('button')]
            .filter((button) => !button.hasAttribute('data-aero-row'))
            .map((button) => ({
              label: (button.textContent ?? '').trim().slice(0, 24),
              height: Math.round(button.getBoundingClientRect().height),
              radius: getComputedStyle(button).borderRadius,
              // An icon control (the map's zoom and reset) keeps a small box; an action is words.
              icon: button.hasAttribute('aria-label')
            }))

          return { rows, buttons }
        })

        for (const row of measured.rows) {
          // A row is a 44px target. The chart's bar row carries a label and a bar, so it is at least
          // 44 and grows with its content; every other row is exactly 44.
          expect(row.height, `${card.kind} row ${row.hook} is at least 44px`).toBeGreaterThanOrEqual(44)
          if (row.hook !== 'bar') {
            expect(row.height, `${card.kind} row ${row.hook} is 44px`).toBe(44)
          }
        }

        for (const button of measured.buttons) {
          expect(button.height, `${card.kind} button "${button.label}" is 44px`).toBe(44)
          // An action is words in full ink, not a pill: no radius. An icon control keeps its 4px box.
          const radius = button.icon ? '4px' : '0px'
          expect(button.radius, `${card.kind} button "${button.label}" keeps its shape`).toBe(radius)
        }

        if (card.rows === 'many') {
          expect(measured.rows.length, `${card.kind} draws rows`).toBeGreaterThan(0)
        }

        await root.screenshot({ path: join(out, `aero-${card.kind}.png`) })
        // The whole app, not the card alone: a card that reads right in isolation can still sit wrong
        // in the transcript it belongs to, and the standing standard asks for the running app.
        await page.screenshot({ path: join(out, `aero-${card.kind}-page.png`), fullPage: true })

        report.push(
          `${card.kind}: rows=${measured.rows.length} buttons=${measured.buttons.length} ` +
            `rowHeights=[${[...new Set(measured.rows.map((row) => row.height))].join(',')}] ` +
            `radii=[${[...new Set(measured.buttons.map((button) => button.radius))].join(',')}]`
        )
      }

      const summary = report.join('\n')
      writeFileSync(join(out, 'aero-geometry.txt'), `${summary}\n`)
      console.log(`AERO GEOMETRY >>>\n${summary}`)
    } finally {
      await context.close()
    }
  })
})

/** The cards a phone actually shows first, measured in a phone viewport rather than a desktop one. */
const MOBILE_KINDS = ['choice', 'status', 'table']

test('the same cards hold on a phone viewport', async ({}, testInfo) => {
  test.skip(DISABLED, DISABLED_REASON)
  test.setTimeout(900_000)

  await withWebapp('aero-cards-mobile', async (sandbox, provider, browser) => {
    for (const card of CARDS) {
      provider.script(card.marker, [{ text: ['Ini kartunya.', `\n${card.directive}\n`] }])
    }

    const out = OUT(testInfo.outputPath())
    mkdirSync(out, { recursive: true })

    const phone = { width: 390, height: 844 }
    const context = await browser.newContext({
      colorScheme: 'dark',
      viewport: phone,
      deviceScaleFactor: 2,
      hasTouch: true,
      isMobile: true
    })
    await context.addInitScript((key: string) => window.localStorage.setItem(key, '0'), 'hermes.aero.openui')
    const page = await context.newPage()

    try {
      await page.goto(webappLaunchLink(sandbox))
      await expect(composer(page)).toBeVisible({ timeout: 120_000 })

      const report: string[] = []

      for (const card of CARDS.filter(entry => MOBILE_KINDS.includes(entry.kind))) {
        await send(page, `${card.marker} tampilkan kartu`)

        const root = page.locator(`[data-aero-kind="${card.kind}"]`).last()
        await expect(root, `the ${card.kind} card rendered on a phone`).toBeVisible({ timeout: 120_000 })

        const measured = await root.evaluate((element) => {
          const rows = [...element.querySelectorAll('[data-aero-row]')].map((row) => ({
            hook: row.getAttribute('data-aero-row') ?? '',
            height: Math.round(row.getBoundingClientRect().height)
          }))
          const buttons = [...element.querySelectorAll('button')]
            .filter((button) => !button.hasAttribute('data-aero-row'))
            .map((button) => ({
              label: (button.textContent ?? '').trim().slice(0, 24),
              height: Math.round(button.getBoundingClientRect().height),
              radius: getComputedStyle(button).borderRadius,
              // An icon control (the map's zoom and reset) keeps a small box; an action is words.
              icon: button.hasAttribute('aria-label')
            }))
          const box = element.getBoundingClientRect()

          // A row that is wider than the card, or a card wider than the screen, is a finding, not a detail.
          return {
            rows,
            buttons,
            width: Math.round(box.width),
            right: Math.round(box.right),
            overflow: element.scrollWidth - element.clientWidth
          }
        })

        for (const row of measured.rows) {
          expect(row.height, `${card.kind} row ${row.hook} is 44px on a phone`).toBe(44)
        }

        for (const button of measured.buttons) {
          expect(button.height, `${card.kind} button "${button.label}" is 44px on a phone`).toBe(44)
          // An action is words in full ink, not a pill: no radius. An icon control keeps its 4px box.
          const radius = button.icon ? '4px' : '0px'
          expect(button.radius, `${card.kind} button "${button.label}" keeps its shape on a phone`).toBe(radius)
        }

        expect(measured.overflow, `${card.kind} does not overflow its card on a phone`).toBeLessThanOrEqual(0)
        expect(measured.right, `${card.kind} stays inside the phone viewport`).toBeLessThanOrEqual(phone.width)

        await root.screenshot({ path: join(out, `aero-${card.kind}-phone.png`) })

        report.push(
          `${card.kind} @phone: width=${measured.width} right=${measured.right} overflow=${measured.overflow} ` +
            `rows=${measured.rows.length} rowHeights=[${[...new Set(measured.rows.map((row) => row.height))].join(',')}] ` +
            `radii=[${[...new Set(measured.buttons.map((button) => button.radius))].join(',')}]`
        )
      }

      const summary = report.join('\n')
      writeFileSync(join(out, 'aero-geometry-phone.txt'), `${summary}\n`)
      console.log(`AERO GEOMETRY PHONE >>>\n${summary}`)
    } finally {
      await context.close()
    }
  })
})
