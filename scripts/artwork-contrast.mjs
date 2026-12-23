#!/usr/bin/env node
/**
 * Prints the artwork contrast table that `apps/desktop/src/app/redesign/artwork-themes.ts` records.
 *
 * The artwork sits behind a veil: for every non-Portal theme `--portal-surface-stage-veil-conversation`
 * is the theme's own background at 96%, so at most 4% of the pixels behind text come from the
 * artwork. The worst artwork ground is white, which lightens that composite the most. Against the
 * composited surface this measures the two text tokens the chat paints: `--portal-text-primary`
 * (the theme foreground) and `--portal-text-secondary` (the same colour at 70%).
 *
 * Usage: node scripts/artwork-contrast.mjs
 */
import { readFileSync } from 'node:fs'

const VEIL = 0.96
const SECONDARY_ALPHA = 0.7
const WHITE = [255, 255, 255]

const presets = readFileSync('apps/desktop/src/themes/presets.ts', 'utf8')
const palettes = readFileSync('apps/shared/src/theme-presets.ts', 'utf8')

const hex = (value) => {
  const h = value.replace('#', '')
  return [0, 2, 4].map((i) => Number.parseInt(h.slice(i, i + 2), 16))
}
const linear = (c) => {
  const v = c / 255
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
}
const luminance = (rgb) => 0.2126 * linear(rgb[0]) + 0.7152 * linear(rgb[1]) + 0.0722 * linear(rgb[2])
const over = (fg, alpha, bg) => fg.map((c, i) => c * alpha + bg[i] * (1 - alpha))
const ratio = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

const raw = []
const rows = []
const push = (theme, mode, bg, fg) => {
  const surface = over(hex(bg), VEIL, WHITE)
  rows.push({
    theme,
    mode,
    primary: Number(ratio(hex(fg), surface).toFixed(2)),
    secondary: Number(ratio(over(hex(fg), SECONDARY_ALPHA, surface), surface).toFixed(2))
  })
}

// Palette presets: `<id>: { colors: { … }, darkColors: { … } }`.
let id = null
let mode = null
let pending = null
for (const line of palettes.split('\n')) {
  if (/^  \}\s*$/.test(line)) {
    id = null
    mode = null
    continue
  }
  const open = /^  ([a-z0-9-]+): \{\s*$/.exec(line)
  if (open) {
    id = open[1]
    mode = null
    continue
  }
  if (/^    colors: \{\s*$/.test(line)) mode = 'light'
  if (/^    darkColors: \{\s*$/.test(line)) mode = 'dark'
  const bg = /^      background: '(#[0-9A-Fa-f]{6})'/.exec(line)
  const fg = /^      foreground: '(#[0-9A-Fa-f]{6})'/.exec(line)
  if (id && mode && bg) pending = { theme: id, mode, bg: bg[1] }
  if (id && mode && fg && pending) {
    pending.fg = fg[1]
    raw.push(pending)
    pending = null
  }
}

for (const row of raw) if (row.bg && row.fg) push(row.theme, row.mode, row.bg, row.fg)

// Themes that carry their own palette in presets.ts: Paper Gray (paper), Noir, Classic.
const own = [
  { theme: 'paper', mode: 'light', block: 'PAPER_LIGHT_COLORS' },
  { theme: 'paper', mode: 'dark', block: 'PAPER_DARK_COLORS' },
  { theme: 'noir', mode: 'light', bg: '#fafafa', fg: '#181818' },
  { theme: 'noir', mode: 'dark', bg: '#09090b', fg: '#f5f5f5' }
]
for (const entry of own) {
  if (!entry.block) {
    push(entry.theme, entry.mode, entry.bg, entry.fg)
    continue
  }
  const block = new RegExp(`const ${entry.block}: DesktopThemeColors = \\{([\\s\\S]*?)\\n\\}`).exec(presets)
  const bg = /background: '(#[0-9A-Fa-f]{6})'/.exec(block[1])[1]
  const fg = /foreground: '(#[0-9A-Fa-f]{6})'/.exec(block[1])[1]
  push(entry.theme, entry.mode, bg, fg)
}

const seen = new Set()
const table = rows.filter((row) => {
  const key = `${row.theme}:${row.mode}`
  if (seen.has(key)) return false
  seen.add(key)
  return true
})
table.sort((a, b) => a.theme.localeCompare(b.theme) || a.mode.localeCompare(b.mode))
console.log('theme        mode   primary  secondary  (min 4.5)')
for (const row of table) {
  const flag = row.primary < 4.5 ? '  <- blocks artwork' : ''
  console.log(`${row.theme.padEnd(12)} ${row.mode.padEnd(6)} ${String(row.primary).padStart(6)}  ${String(row.secondary).padStart(8)}${flag}`)
}
