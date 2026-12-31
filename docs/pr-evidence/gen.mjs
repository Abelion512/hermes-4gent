// The picture in each PR body, drawn from the code it explains.
//
// GitHub does not render an SVG served from a raw path, so this writes both:
// the SVG (the source of truth, small and diffable) and a PNG next to it for the
// body. Run it from the repository root:
//
//   node docs/pr-evidence/gen.mjs card-rail
//   node docs/pr-evidence/gen.mjs product-photo
//
// Both pictures answer the question a reader has before merging: what changes on
// screen. Plain shapes and plain words on purpose — the app is for people who do
// not read code.
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const W = 1200
const H = 660

const font = "font-family=\"Inter, 'Segoe UI', Helvetica, Arial, sans-serif\""

const esc = value => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const text = (x, y, size, fill, value, weight = 400, anchor = 'start') =>
  `<text x="${x}" y="${y}" ${font} font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}">${esc(value)}</text>`

/** One card: a picture block, then three lines standing in for its text. */
function card(x, y, w, h) {
  const picture = Math.round(h * 0.42)

  return [
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="14" fill="#f8fafc" stroke="#d8dee9" stroke-width="1.5"/>`,
    `<rect x="${x + 12}" y="${y + 12}" width="${w - 24}" height="${picture}" rx="8" fill="#e2e8f0"/>`,
    `<path d="M${x + 22} ${y + 12 + picture - 14} l${Math.round((w - 24) * 0.18)} -${Math.round(picture * 0.34)} l${Math.round((w - 24) * 0.14)} ${Math.round(picture * 0.22)} l${Math.round((w - 24) * 0.1)} -${Math.round(picture * 0.14)} l${Math.round((w - 24) * 0.16)} ${Math.round(picture * 0.26)} z" fill="#cbd5e1"/>`,
    `<rect x="${x + 12}" y="${y + h - 62}" width="${w - 44}" height="11" rx="5" fill="#cbd5e1"/>`,
    `<rect x="${x + 12}" y="${y + h - 42}" width="${w - 70}" height="9" rx="4" fill="#dbe2ea"/>`,
    `<rect x="${x + 12}" y="${y + h - 26}" width="${w - 92}" height="9" rx="4" fill="#dbe2ea"/>`
  ].join('')
}

function chevron(cx, cy, dir) {
  const d = dir === 'left' ? `M${cx + 4} ${cy - 8} l-8 8 l8 8` : `M${cx - 4} ${cy - 8} l8 8 l-8 8`

  return [
    `<circle cx="${cx}" cy="${cy}" r="17" fill="#ffffff" stroke="#94a3b8" stroke-width="1.5"/>`,
    `<path d="${d}" fill="none" stroke="#334155" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>`
  ].join('')
}

function panel(x, y, w, h, label, accent) {
  return [
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="18" fill="#ffffff" stroke="#e2e8f0" stroke-width="1.5"/>`,
    `<rect x="${x}" y="${y}" width="${w}" height="6" rx="3" fill="${accent}"/>`,
    text(x + 24, y + 44, 19, '#64748b', label, 600)
  ].join('')
}

function frame(title, subtitle, body, footer) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect width="${W}" height="${H}" fill="#ffffff"/>
  ${text(60, 74, 33, '#0f172a', title, 700)}
  ${text(60, 106, 18, '#64748b', subtitle)}
  ${body}
  <rect x="60" y="${H - 96}" width="${W - 120}" height="1.5" fill="#e2e8f0"/>
  ${text(60, H - 56, 18, '#334155', footer, 500)}
</svg>
`
}

const PANEL = { w: 520, h: 336, y: 142 }

function cardRail() {
  const left = 60
  const right = 620
  const rowTop = PANEL.y + 66
  const rowH = 220

  // Before: two cards and the sliver of a third, stopped dead at the panel edge.
  const before = [
    panel(left, PANEL.y, PANEL.w, PANEL.h, 'Before', '#fca5a5'),
    card(left + 24, rowTop, 196, rowH),
    card(left + 244, rowTop, 196, rowH),
    `<rect x="${left + 464}" y="${rowTop}" width="32" height="${rowH}" rx="10" fill="#f1f5f9" stroke="#d8dee9" stroke-width="1.5"/>`,
    `<path d="M${left + 480} ${rowTop + 24} v${rowH - 48}" stroke="#e2e8f0" stroke-width="10" stroke-linecap="round"/>`,
    text(left + 24, PANEL.y + PANEL.h - 14, 17, '#b91c1c', 'The third card is cut off and cannot be reached', 600)
  ].join('')

  // After: the same three cards fitting the row, with the arrows that move it.
  const after = [
    panel(right, PANEL.y, PANEL.w, PANEL.h, 'After', '#86efac'),
    card(right + 24, rowTop, 140, rowH),
    card(right + 180, rowTop, 140, rowH),
    card(right + 336, rowTop, 140, rowH),
    chevron(right + PANEL.w - 52, rowTop + rowH / 2, 'right'),
    text(right + 24, PANEL.y + PANEL.h - 14, 17, '#15803d', 'The arrow button moves the row to the next card', 600)
  ].join('')

  return frame(
    'A card row that does not fit the screen',
    'Cards in one row can now be moved, and the arrow buttons appear only when the row really does not fit.',
    before + after,
    'No buttons when the row fits. The right arrow moves forward; the left arrow appears so you can go back.'
  )
}

function productPhoto() {
  const left = 60
  const right = 620
  const rowTop = PANEL.y + 66
  const boxH = 220

  const before = [
    panel(left, PANEL.y, PANEL.w, PANEL.h, 'Before', '#fca5a5'),
    card(left + 24, rowTop, 196, boxH),
    `<rect x="${left + 244}" y="${rowTop}" width="212" height="24" rx="6" fill="#e2e8f0"/>`,
    `<rect x="${left + 244}" y="${rowTop + 38}" width="180" height="12" rx="6" fill="#eef2f7"/>`,
    `<rect x="${left + 244}" y="${rowTop + 60}" width="150" height="12" rx="6" fill="#eef2f7"/>`,
    text(left + 244, rowTop + 122, 17, '#b91c1c', 'Photo from an encyclopedia', 600),
    text(left + 244, rowTop + 148, 16, '#64748b', 'may be the wrong variant'),
    text(left + 24, PANEL.y + PANEL.h - 14, 17, '#b91c1c', 'The photo does not prove which product this is', 600)
  ].join('')

  const after = [
    panel(right, PANEL.y, PANEL.w, PANEL.h, 'After', '#86efac'),
    `<rect x="${right + 24}" y="${rowTop}" width="196" height="${boxH}" rx="14" fill="#f8fafc" stroke="#d8dee9" stroke-width="1.5" stroke-dasharray="8 6"/>`,
    `<rect x="${right + 90}" y="${rowTop + 74}" width="64" height="48" rx="8" fill="#e2e8f0"/>`,
    `<path d="M${right + 100} ${rowTop + 114} l16 -18 l12 12 l10 -10 l14 16 z" fill="#cbd5e1"/>`,
    text(right + 122, rowTop + 148, 16, '#475569', 'Photo not verified', 600, 'middle'),
    text(right + 122, rowTop + 170, 15, '#94a3b8', 'source link below', 400, 'middle'),
    `<rect x="${right + 244}" y="${rowTop}" width="212" height="24" rx="6" fill="#e2e8f0"/>`,
    `<rect x="${right + 244}" y="${rowTop + 38}" width="180" height="12" rx="6" fill="#eef2f7"/>`,
    `<rect x="${right + 244}" y="${rowTop + 60}" width="150" height="12" rx="6" fill="#eef2f7"/>`,
    text(right + 244, rowTop + 122, 17, '#15803d', 'An empty box, not a guess', 600),
    text(right + 244, rowTop + 148, 16, '#64748b', 'with a link to its source'),
    text(right + 24, PANEL.y + PANEL.h - 14, 17, '#15803d', 'A photo shows only when its source is clear', 600)
  ].join('')

  return frame(
    'Product photos: from an encyclopedia to an empty box',
    'A product photo is no longer taken from an encyclopedia. When there is no certain photo, the card says so.',
    before + after,
    'A photo is shown only when it comes from a link whose source is clear. Otherwise the card shows an empty box and that link.'
  )
}

const pictures = { 'card-rail': cardRail, 'product-photo': productPhoto }
const name = process.argv[2]

if (!pictures[name]) {
  console.error(`usage: node docs/pr-evidence/gen.mjs <${Object.keys(pictures).join('|')}>`)
  process.exit(1)
}

writeFileSync(join(here, `${name}.svg`), pictures[name]())
console.log(join(here, `${name}.svg`))
