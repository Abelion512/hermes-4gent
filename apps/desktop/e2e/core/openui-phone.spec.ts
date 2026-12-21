import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { expect, test } from '@playwright/test'

import { composer, send, shootElement, webappLaunchLink, withWebapp } from './harness'

/**
 * Every OpenUI kind on a phone. The desktop pass proves the card draws; this proves it fits a
 * 390×844 screen without spilling out of the transcript — the width a reader actually has.
 *
 * One kind's trouble must not hide the other ten: every kind is measured, each line is written to
 * `openui-phone.txt` as it is taken, and the assertions run once at the end over the whole table.
 * `map` is left out on purpose: the library draws no map, so there is nothing to measure.
 */

/** The one switch. `1` is the product default; the seed makes the pass independent of it. */
const SWITCH = 'hermes.aero.openui'

type Card = { kind: string; marker: string; directive: string }

const PHONE = { width: 390, height: 844 }

/** The same cards the desktop pass draws, so the two pictures are of one vocabulary. */
const CARDS: Card[] = [
  {
    kind: 'wizard',
    marker: 'U20-openuiwizard',
    directive:
      '::ui{version="1" id="e2e-wizard" kind="wizard" title="Siapkan rilis 0.24" steps="Jalankan unit test|Perbaiki typecheck|Minta review|Deploy ke server"}'
  },
  {
    kind: 'choice',
    marker: 'U20-openuichoice',
    directive:
      '::ui{version="1" id="e2e-choice" kind="choice" title="Makan malam ini buat acara apa?" options="Keluarga|Nongkrong bareng temen|Date" step="2" of="4"}'
  },
  {
    kind: 'status',
    marker: 'U20-openuistatus',
    directive:
      '::ui{version="1" id="e2e-status" kind="status" title="Cek situs sebelum rilis" items="Halaman depan:siap|Form kontak:gagal|Pembayaran:belum dicek|Email konfirmasi:siap"}'
  },
  {
    kind: 'table',
    marker: 'U20-openuitable',
    directive:
      '::ui{version="1" id="e2e-table" kind="table" title="Tiga toko, satu laptop" columns="Toko|Harga (Rp)|Stok (unit)" rows="Plaza IT;8.450.000;12|Era Blue;8.900.000;3|Tokopedia;8.299.000;41"}'
  },
  {
    kind: 'compare',
    marker: 'U20-openuicompare',
    directive:
      '::ui{version="1" id="e2e-compare" kind="compare" title="Dua toko, satu laptop" left="Harga: Rp8.299.000|Garansi: 1 tahun|Kirim dari Surabaya: 2 hari" right="Harga: Rp8.450.000|Garansi: 2 tahun|Kirim dari Surabaya: 1 hari" pick="left"}'
  },
  {
    kind: 'form',
    marker: 'U20-openuiform',
    directive:
      '::ui{version="1" id="e2e-form" kind="form" title="Data pengiriman" fields="Nama lengkap|Nomor WhatsApp|Alamat kirim" submit="Simpan data"}'
  },
  {
    kind: 'trace',
    marker: 'U20-openuitrace',
    directive:
      '::ui{version="1" id="e2e-trace" kind="trace" title="Cara saya sampai ke jawaban" steps="Baca berkas kontrak yang dikirim klien|Cari klausul denda di bagian 4|Bandingkan dengan versi tahun lalu|Tulis ringkasan tiga baris"}'
  },
  {
    kind: 'flow',
    marker: 'U20-openuiflow',
    directive:
      '::ui{version="1" id="e2e-flow" kind="flow" title="Alur pengiriman" nodes="Kumpulkan|Olah|Kirim" details="Barang dikumpulkan di gudang.|Dipilah per alamat.|Kurir membawa paket."}'
  },
  {
    kind: 'chart',
    marker: 'U20-openuichart',
    directive:
      '::ui{version="1" id="e2e-chart" kind="chart" title="Pesanan per hari" labels="Senin|Selasa|Rabu" values="12|4|0" unit="pesanan" source="Rekap toko 14 Des"}'
  },
  {
    kind: 'interview',
    marker: 'U20-openuiinterview',
    directive:
      '::ui{version="1" id="e2e-interview" kind="interview" title="Rencana akhir pekan" groups="Untuk siapa?|Berapa lama?" g1_options="Keluarga|Teman" g2_options="Sehari|Dua hari"}'
  },
  {
    kind: 'quiz',
    marker: 'U20-openuiquiz',
    directive:
      '::ui{version="1" id="e2e-quiz" kind="quiz" title="Kuis singkat" questions="Ibu kota Jawa Timur?" q1_options="Surabaya|Malang|Kediri" q1_answer="A"}'
  }
]

test('every OpenUI kind fits a phone', async ({}, testInfo) => {
  test.setTimeout(1_800_000)

  await withWebapp('openui-phone', async (sandbox, provider, browser) => {
    for (const card of CARDS) {
      provider.script(card.marker, [{ text: ['Ini kartunya.', `\n${card.directive}\n`] }])
    }

    const out = process.env.AERO_E2E_OUT || testInfo.outputPath()
    mkdirSync(out, { recursive: true })
    // Written line by line: a pass that runs out of time still leaves the numbers it took.
    const table = join(out, 'openui-phone.txt')
    writeFileSync(table, '')
    const report: string[] = []
    const note = (line: string) => {
      report.push(line)
      appendFileSync(table, `${line}\n`)
    }
    const broken: string[] = []
    const undrawn: string[] = []

    const context = await browser.newContext({
      colorScheme: 'dark',
      deviceScaleFactor: 2,
      hasTouch: true,
      isMobile: true,
      viewport: PHONE
    })
    // The switch is the product's default; seeding it keeps this pass about the phone, not the toggle.
    await context.addInitScript(switchKey => {
      window.localStorage.setItem(switchKey, '1')
    }, SWITCH)
    const page = await context.newPage()

    try {
      await page.goto(webappLaunchLink(sandbox))
      await expect(composer(page)).toBeVisible({ timeout: 180_000 })

      for (const card of CARDS) {
        await send(page, `${card.marker} tampilkan kartu`)

        // `isVisible()` answers about right now, so both checks wait explicitly: an answer that has
        // not come back yet is not a card that failed to draw.
        const answered = await page
          .getByText('Ini kartunya.')
          .last()
          .waitFor({ state: 'visible', timeout: 45_000 })
          .then(() => true)
          .catch(() => false)
        const drawn = page.locator(`[data-aero-kind="${card.kind}"][data-aero-openui="card"]`).last()
        const onScreen = await drawn
          .waitFor({ state: 'visible', timeout: 45_000 })
          .then(() => drawn.scrollIntoViewIfNeeded({ timeout: 20_000 }).then(() => true))
          .catch(() => false)

        if (!onScreen) {
          const state = await page.evaluate(kind => {
            const all = [...document.querySelectorAll(`[data-aero-kind="${kind}"]`)].map(node =>
              node.getAttribute('data-aero-openui')
            )

            return all.length ? all.join(',') : 'absent'
          }, card.kind)

          note(`${card.kind}@phone NOT DRAWN (answer=${answered ? 'yes' : 'no'} states=${state})`)
          undrawn.push(`${card.kind}: ${state}`)

          continue
        }

        await expect
          .poll(async () => Math.round((await drawn.boundingBox())?.height ?? 0), {
            message: `${card.kind} has a laid-out body`,
            timeout: 30_000
          })
          .toBeGreaterThan(24)

        const measured = await drawn.evaluate(element => {
          const box = element.getBoundingClientRect()
          const widest = [...element.querySelectorAll('*')].reduce(
            (worst, node) => {
              const inner = node.getBoundingClientRect()

              return inner.width > worst.width ? { tag: node.tagName.toLowerCase(), width: Math.round(inner.width) } : worst
            },
            { tag: '', width: 0 }
          )

          return {
            clipped: [...element.querySelectorAll('*')].filter(node => node.scrollWidth > node.clientWidth + 1).length,
            height: Math.round(box.height),
            innerOverflow: element.scrollWidth - element.clientWidth,
            pageWidth: Math.round(document.documentElement.scrollWidth),
            widest,
            width: Math.round(box.width)
          }
        })

        await shootElement(drawn, join(out, `openui-${card.kind}-phone.png`))
        note(
          `${card.kind}@phone width=${measured.width} height=${measured.height} ` +
            `innerOverflow=${measured.innerOverflow} clipped=${measured.clipped} pageWidth=${measured.pageWidth} ` +
            `widest=${measured.widest.tag}:${measured.widest.width}`
        )

        if (measured.width > PHONE.width) {
          broken.push(`${card.kind}: card is ${measured.width}px wide on a ${PHONE.width}px screen`)
        }

        if (measured.innerOverflow > 0) {
          broken.push(`${card.kind}: overflows its own box by ${measured.innerOverflow}px`)
        }

        if (measured.pageWidth > PHONE.width + 1) {
          broken.push(`${card.kind}: the page scrolls sideways to ${measured.pageWidth}px`)
        }
      }

      console.log(`OPENUI PHONE >>>\n${report.join('\n')}`)

      expect(report, 'every kind was measured on a phone').toHaveLength(CARDS.length)
      expect(undrawn, 'every kind reached the screen').toEqual([])
      expect(broken, 'every kind fits a phone').toEqual([])
    } finally {
      await context.close()
    }
  })
})
