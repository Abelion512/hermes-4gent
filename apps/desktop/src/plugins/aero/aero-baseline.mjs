/**
 * aero — Intelligent UI: native transcript cards rendered inline in the
 * WebApp/Desktop transcript via the plugin transcript-directive area.
 *
 * Install: symlink the `desktop/` folder into
 *   $HERMES_HOME/desktop-plugins/aero
 * Use in a reply (alone on its own line):
 *   ::ui{version="1" id="wiz-01" kind="wizard"  title="Rotasi" steps="OpenCode|Hermes|9router"}
 *   ::ui{version="1" id="stat-01" kind="status"  title="Gate" items="Hook:siap|Credential:blocked"}
 *   ::ui{version="1" id="trace-01" kind="trace"   title="Kenapa" steps="Input|Bukti|Keputusan"}
 *   ::ui{version="1" id="cmp-01" kind="compare" title="Opsi" left="A|B" right="C|D" pick="left"}
 *   ::ui{version="1" id="form-01" kind="form"    title="Input" fields="Nama|Catatan" submit="Kirim"}
 *
 * All attrs are untrusted strings. They are capped, never parsed as markup,
 * and rendered as React text children. No direct network; user clicks submit only through the owning chat composer.
 */
import { jsx as renderJsx, jsxs as renderJsxs } from 'react/jsx-runtime'
import { useEffect, useRef, useState, useId } from 'react'
import { TRANSCRIPT_DIRECTIVE_AREA, host, haptic } from '@hermes/plugin-sdk'
import { normalizeInterview, normalizeQuiz, InterviewView, QuizView } from './forms.mjs'

/** One geometry decision, locked 17 Dec: a row is 44px tall. */
export const ROW_HEIGHT = 44
/**
 * An answer row's height is its own role (tokens/space.css, `--portal-answer-row-height`), not the
 * coarse-pointer touch target. Aero has no pill radius: its one action is a text action.
 */
export const ANSWER_ROW_HEIGHT = 'var(--portal-answer-row-height, 44px)'
/** A row you can click is not a button: it keeps a small corner, so it never reads as one. */
export const ROW_RADIUS = 10
/**
 * The card is as wide as the transcript column and no wider: the app's own column
 * (`min(86%, 44rem)`), so a card can never be a second column of its own invention.
 */
export const READING_MAX = 'min(86%, 44rem)'
/** A wide kind is the same column; content wider than it scrolls inside the card. */
export const WIDE_MAX = READING_MAX

// The SDK consumes plain JS, so pass keys separately just as compiled JSX does.
function jsx(type, props, identity) {
  const { key, ...rest } = props
  return renderJsx(type, rest, identity ?? key)
}
function jsxs(type, props, identity) {
  const { key, ...rest } = props
  return renderJsxs(type, rest, identity ?? key)
}

const ID = 'aero'
const VERSION = '1'
// One allowed catalog is used by validation and rendering. Models describe data,
// never executable expressions, component imports or arbitrary styling.
export const catalog = Object.freeze({
  wizard: { input: 'steps', max: 8 }, status: { input: 'items', max: 8 },
  trace: { input: 'steps', max: 8 }, compare: { input: 'left', max: 6 },
  form: { input: 'fields', max: 6 },
  choice: { input: 'options', max: 6, min: 2, event: 'answer' },
  flow: { input: 'nodes', max: 6, min: 2, event: 'local' },
  chart: { input: 'labels', max: 6, min: 1, event: 'local' },
  interview: { input: 'groups', max: 4, min: 1, event: 'answer' },
  quiz: { input: 'questions', max: 5, min: 1, event: 'local' },
  table: { input: 'columns', max: 5, min: 1, event: 'local' },
  map: { input: 'places', max: 5, min: 1, event: 'local' },
})
const KINDS = new Set(Object.keys(catalog))
// The kinds that carry the card surface. The rest keep the transparent shell until their own pass lands.

/** Words that count things, and the nouns they count in a card title. */
const COUNT_WORD = '(?:satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh|\\d+)'
// Any "<count> <thing>" part is a count, not a name: "tiga toko", "satu laptop", "dua layar".
const COUNTING = new RegExp(`^${COUNT_WORD}\\s+\\S`, 'i')

/**
 * A heading names the subject. "Tiga toko, satu laptop" describes the shape of the data the rows
 * already show, so it is never the heading: the counting part becomes a caption under the subject,
 * and when every part counts something there is no heading at all. The card never invents a name.
 */
export function titleParts(raw, max) {
  const title = typeof raw === 'string' ? raw.trim().slice(0, max) : ''
  if (!title) return { subject: '', count: '' }

  const parts = title.split(/\s*[,·—]\s*/).filter(Boolean)
  const counted = parts.filter(part => COUNTING.test(part))
  const named = parts.filter(part => !COUNTING.test(part))

  if (!counted.length) return { subject: title, count: '' }
  return { subject: named.join(', '), count: counted.join(', ') }
}

const SURFACE_KINDS = new Set(['choice', 'status', 'table', 'wizard', 'trace', 'compare', 'form', 'chart', 'interview', 'quiz', 'flow', 'map'])
/** The two kinds whose content is genuinely two columns: they keep the wider frame. */
const WIDE_KINDS = new Set(['table', 'compare'])

// Normalize the new data-rich cards into a small typed representation first.
// Legacy five-kind inputs retain their established caps and behavior.
export function normalize(attrs) {
  const kind = text(attrs.kind, 20)
  if (!['choice', 'flow', 'chart', 'interview', 'quiz', 'table', 'map'].includes(kind)) return null
  if (kind === 'interview') return normalizeInterview(attrs)
  if (kind === 'quiz') return normalizeQuiz(attrs)
  if (kind === 'map') return normalizeMap(attrs)
  const spec = catalog[kind]
  const label = kind === 'table' ? 'tabel' : 'kartu'
  if (kind === 'chart' && (!attrs.labels || !attrs.values)) {
    return { error: 'Belum ada angka yang bisa digambar dari jawaban ini.' }
  }
  const raw = attrs[spec.input]
  // Keep allocation bounded even if a future caller bypasses the host parser.
  if ((attrs.details?.length || 0) > 2048 || (attrs.values?.length || 0) > 256) return { error: `Data ${label} terlalu panjang.` }
  if (typeof raw !== 'string' || raw.length > 2048) return { error: `Data ${label} ini belum lengkap untuk ditampilkan.` }
  const values = raw.split('|').map(v => v.trim())
  // A flow keeps the card and drops the nodes past its documented size, the same way a wizard drops
  // its ninth step, instead of refusing the whole answer over one extra node. Only the nodes that will
  // render are validated. A table's values are its COLUMNS, so it keeps the column maximum here; its
  // extra rows are dropped in normalizeTable.
  // The choice card validates its own labels: a blank entry is dropped and a long one is marked, so it
  // never spends the whole card on one entry the generic row rules would refuse.
  if (kind === 'choice') return normalizeChoice(attrs, values)
  const cappable = kind === 'flow'
  const rendered = cappable ? values.slice(0, spec.max) : values
  // A chart label that runs long is marked, not a reason to refuse the whole chart; the other kinds keep
  // the row bound.
  // A flow keeps its card and shortens an over-long stage the same way it drops a stage past its cap:
  // refusing the answer over one long word is the silent drop this renderer exists to avoid.
  if (rendered.length < spec.min || (!cappable && values.length > spec.max) || rendered.some(v => (kind === 'flow' ? false : !v) || (kind !== 'chart' && kind !== 'flow' && v.length > ROW_MAX))) {
    return { error: `Data ${label} ini belum bisa ditampilkan apa adanya.` }
  }
  if (kind === 'flow') return normalizeFlow(attrs, values)
  if (kind === 'table') return normalizeTable(attrs, values)
  return normalizeChart(attrs, values)
}

function normalizeChoice(attrs, values) {
  if (attrs.multiple !== undefined && !['true', 'false'].includes(attrs.multiple)) return { error: 'Mode pilihan tidak didukung.' }
  // A blank entry is not a choice: it is dropped instead of rendering a row that looks like a value or
  // costing the reader the options that are real.
  const options = values.map(value => value.trim()).filter(Boolean).map(value => clip(value, CHOICE_OPTION_MAX))
  if (options.length < 2) return { error: 'Pilihan di kartu ini belum lengkap.' }
  if (options.length > catalog.choice.max) return { error: 'Data kartu ini belum bisa ditampilkan apa adanya.' }
  if (new Set(options).size !== options.length) return { error: 'Ada pilihan yang isinya sama.' }
  return { kind: 'choice', options, multiple: attrs.multiple === 'true' }
}

function normalizeFlow(attrs, values) {
  const cap = catalog.flow.max
  const allDetails = typeof attrs.details === 'string' ? attrs.details.split('|').map(v => v.trim()) : []
  // A blank stage is not a stage: it goes, together with its own detail, and the stages that are real
  // keep their order.
  const pairs = values.map((node, index) => ({ node: node.trim(), detail: (allDetails[index] || '').trim() })).filter(pair => pair.node || pair.detail)
  const keptNodes = pairs.map(pair => pair.node)
  const keptDetails = pairs.map(pair => pair.detail)
  if (keptNodes.length < catalog.flow.min) return { error: 'Alur ini belum punya cukup tahap untuk ditampilkan.' }
  if (keptDetails.length !== keptNodes.length) return { error: 'Ada tahap yang belum ada penjelasannya.' }
  // Drop first, then validate: an extra seventh node that is empty is dropped, not a reason to refuse
  // the card the way a wizard's ninth step is not. A stage or an explanation that runs long is
  // shortened and marked, so the card keeps its shape and the reader can see where the words stopped.
  const nodes = keptNodes.slice(0, cap).map(node => clip(node, ROW_MAX))
  const details = keptDetails.slice(0, cap).map(detail => clip(detail, 180))
  if (details.some(v => !v)) return { error: 'Ada tahap yang belum ada penjelasannya.' }
  return { kind: 'flow', nodes, details }
}

function normalizeChart(attrs, values) {
  const numbers = typeof attrs.values === 'string' ? attrs.values.split('|').map(v => v.trim()) : []
  if (numbers.length !== values.length || numbers.some(v => !/^(?:0|[1-9]\d{0,8})(?:\.\d{1,4})?$/.test(v))) {
    return { error: 'Ada angka grafik yang belum berpasangan dengan labelnya.' }
  }
  return { kind: 'chart', labels: values.map(v => clip(v, ROW_MAX)), values: numbers.map(Number), unit: clip(text(attrs.unit, 400), 16), source: clip(text(attrs.source, 400), 100) }
}

function normalizeTable(attrs, values) {
  if (typeof attrs.rows !== 'string' || attrs.rows.length > 2048) return { error: 'Data tabel ini belum lengkap untuk ditampilkan.' }
  // A blank row is not data: it is dropped, and the table keeps the rows that are real. A cell that has
  // to be shortened is marked, never quietly cut.
  const allRows = attrs.rows.split('|').map(v => v.trim()).filter(Boolean)
  if (!allRows.length) return { error: 'Data tabel ini belum lengkap untuk ditampilkan.' }
  const rows = allRows.slice(0, TABLE_ROWS)
  const cells = rows.map(row => row.split(';').map(c => clip(c.trim(), ROW_MAX)))
  if (cells.some(r => r.length !== values.length || r.some(c => !c))) return { error: 'Baris tabel tidak lengkap: jumlah sel harus sama dengan jumlah kolom.' }
  return { kind: 'table', columns: values, rows: cells }
}

function normalizeMap(attrs) {
  if (typeof attrs.places !== 'string' || attrs.places.length > 2048) return { error: 'Data peta ini belum lengkap untuk ditampilkan.' }
  const parts = attrs.places.split('|').map(v => v.trim()).filter(Boolean)
  if (!parts.length || parts.length > 5) return { error: 'Data peta ini belum bisa ditampilkan apa adanya.' }
  const places = parts.map(part => {
    const f = part.split(';').map(x => x.trim())
    // Number('') is 0, so a missing coordinate must be rejected before conversion.
    return { name: f[0] || '', lat: f[1] ? Number(f[1]) : Number.NaN, lon: f[2] ? Number(f[2]) : Number.NaN, note: f[3] || '' }
  })
  const bad = places.some(pl => !pl.name || pl.name.length > 40 || pl.note.length > 60 ||
    !Number.isFinite(pl.lat) || !Number.isFinite(pl.lon) || Math.abs(pl.lat) > 85 || Math.abs(pl.lon) > 180)
  if (bad) return { error: 'Setiap tempat perlu nama;lintang;bujur yang valid.' }
  return { kind: 'map', places }
}

function text(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

// 60 characters is the authoring target, not a render cut: a longer row wraps instead of losing its
// words, which is what a 1440px card showed before this. ROW_MAX is the safety bound, not a layout rule.
const ROW_MAX = 160
// A card that carries the model's words may not lose them quietly. Past a bound the cut is marked, so
// the reader can tell a short answer from a shortened one.
const CLIP_MARK = '\u2026'
function clip(value, max) {
  const trimmed = typeof value === 'string' ? value.trim() : ''
  if (trimmed.length <= max) return trimmed
  return trimmed.slice(0, Math.max(0, max - 1)).trimEnd() + CLIP_MARK
}
// The choice card carries a question and its options, so it takes a longer title and longer labels than
// the one-line kinds; both still stop somewhere, and where they stop is visible.
const TITLE_MAX = 200
const CHOICE_OPTION_MAX = 2000
const TABLE_ROWS = 8

function items(value, max) {
  if (typeof value !== 'string') return []
  return value.slice(0, 16384)
    .split('|')
    .map((part) => clip(part.trim(), ROW_MAX))
    .filter(Boolean)
    .slice(0, max)
}

/**
 * How many rows the answer actually carried, before the card's own cap. A card that cannot show all
 * of them says how many it left out: rows past the cap used to disappear, and a count built from the
 * visible ones then described the card instead of the answer ("Semua 8 beres" for nine items).
 */
function rowCount(value) {
  if (typeof value !== 'string') return 0
  return value.slice(0, 16384).split('|').map(part => part.trim()).filter(Boolean).length
}

const CURRENCY_UNIT = /^(Rp|IDR|USD|EUR|GBP|\$|\u20ac|\u00a3)$/i
// A number keeps the digits it was given; the only thing added is the unit its own column declares.
function plainNumber(value, header) {
  const raw = String(value).trim()
  // The digits are shown exactly as they were sent. Re-grouping them silently turned "1.2345" into
  // "12.345", which is a different number.
  const grouped = raw
  const declared = (/\(([^)]+)\)/.exec(header) || [])[1]
  const unit = (declared || '').trim()
  if (!unit) return grouped
  return CURRENCY_UNIT.test(unit) ? `${unit}${grouped}` : `${grouped} ${unit}`
}

// A state is carried by a shape and a word, never by the accent hue.
const TONE_OK = /^(pass|ok|allow|siap|green|lulus|selesai|done)$/
const TONE_FAIL = /^(fail|gagal|blocked|error|merah|tolak|reject|salah)$/
function toneOf(state) {
  return TONE_OK.test(state) ? 'ok' : TONE_FAIL.test(state) ? 'fail' : 'wait'
}
// Double-click heuristic, not an in-flight lock: the host composer.submit is synchronous (true = accepted) and exposes no
// pending state. An identical prompt from the same owner AND the same card (cardKey) within this window of an ACCEPTED
// send is treated as one click. A second card with the same prompt is a different answer and always reaches the host.
// Rejected or thrown submits are never recorded, so a retry after a rejection always reaches the host.
const recentSends = new Map()
const DUPLICATE_WINDOW_MS = 2000

// The host accepts a 240-character prompt. A row of up to ROW_MAX plus an 80-character title can go
// past that, so the row is shortened to fit here instead of failing the click afterwards.
const PROMPT_MAX = 240
function promptWithin(prefix, body, suffix = '') {
  const room = Math.max(0, PROMPT_MAX - prefix.length - suffix.length)
  const text = typeof body === 'string' ? body : ''
  return prefix + (text.length > room ? clip(text, room) : text) + suffix
}

function send(sessionId, prompt, setError, cardKey = '') {
  if (typeof sessionId !== 'string' || !sessionId.trim()) {
    setError('Chat pemilik kartu tidak tersedia. Tidak ada pesan dikirim.')
    return
  }
  if (prompt.length > 240) {
    setError('Pesan melebihi 240 karakter. Pendekkan isian; tidak ada pesan dikirim.')
    return
  }
  const dedupeKey = `${sessionId}\u0000${cardKey}`
  const last = recentSends.get(dedupeKey)
  if (last && last.prompt === prompt && Date.now() - last.at < DUPLICATE_WINDOW_MS) {
    setError('')
    return true
  }
  try {
    const accepted = host?.composer?.submit?.(sessionId, prompt)
    if (accepted !== true) {
      setError('Pesan ini belum bisa dikirim.')
      return
    }
  } catch {
    setError('Pesan ini belum bisa dikirim.')
    return
  }
  recentSends.set(dedupeKey, { prompt, at: Date.now() })
  setError('')
  try { haptic('tap') } catch { /* Optional feedback cannot undo an accepted send. */ }
  return true
}

const SECRET_FIELD = /pass(word|code|phrase)|kata\s*sandi|\bsandi\b|\bpin\b|\botp\b|\bcvv\b|\bcvc\b|token|secret|api[\s_-]*key|kunci\s*(api|rahasia|pribadi)|private[\s_-]*key|seed|recovery/i

// Duplicate step labels get an occurrence suffix so the 2nd 'Review' is not saved or restored as the 1st.
function stepKeys(rows) {
  const seen = new Map()
  return rows.map(row => { const n = seen.get(row) || 0; seen.set(row, n + 1); return n ? `${row}\u0000${n}` : row })
}

function restoreDone(storage, storageKey, rows) {
  try {
    const saved = storageKey ? storage?.get?.(storageKey) : null
    if (!Array.isArray(saved)) return []
    const keys = stepKeys(rows)
    const savedSet = new Set(saved.slice(0, 16).filter(v => typeof v === 'string'))
    const result = []
    keys.forEach((key, index) => { if (savedSet.has(key)) result.push(index) })
    return result
  } catch { return [] }
}

function renderChoice(p) {
  const { model, owner, title, muted, attrs, optionRow, choiceName, selection, setSelection, note, setNote, setError, sentSig, setSentSig, button } = p
  const children = []
  const labelsNow = model.options.filter((_, i) => selection.includes(i))
  const promptNow = promptWithin(`Jawaban: ${title} - `, labelsNow.join('; '), note.trim() ? '; Catatan: ' + note.trim() : '')
  const alreadySent = sentSig === promptNow
  const canChange = Boolean(sentSig) && !alreadySent && selection.length > 0
  const empty = selection.length === 0
  const blocked = !owner || empty || alreadySent

  // Where this question sits in a short series, when the answer says so. The bar measures the same
  // thing the label names, so the card never shows two numbers for one piece of progress.
  const stepNow = Number(attrs?.step)
  const ofNow = Number(attrs?.of)
  if (Number.isInteger(stepNow) && Number.isInteger(ofNow) && ofNow > 1 && stepNow >= 1 && stepNow <= ofNow) {
    // No count in words: the line under the question is the only step indicator the card draws.
    children.push(jsx('div', {
      key: 'step-bar',
      style: { height: 3, marginTop: 8, borderRadius: 99, overflow: 'hidden', background: 'var(--ui-stroke-secondary, var(--border))' },
      children: jsx('div', { style: { width: `${Math.round((stepNow / ofNow) * 100)}%`, height: '100%', borderRadius: 99, background: 'var(--ui-text-primary, currentColor)' } }),
    }))
  }


  children.push(jsx('fieldset', {
    className: 'aero-choice',
    key: 'choices',
    style: { border: 0, margin: '10px 0 0', padding: 0, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 8 },
    children: model.options.map((label, index) => {
      const picked = selection.includes(index)
      // Apple's list row: the words carry the row, and the choice is marked at the far right.
      // A single-select card never draws a box; only a card that takes more than one answer does.
      return jsxs('label', {
        key: index,
        'data-aero-row': 'choice',
        'data-aero-selected': picked ? 'true' : 'false',
        'data-tone': picked ? 'ok' : 'wait',
        style: {
          ...optionRow,
          border: 0,
          background: 'transparent',
          padding: '0 2px',
          borderRadius: ROW_RADIUS,
        },
        children: [
          jsx('input', {
            type: model.multiple ? 'checkbox' : 'radio',
            name: choiceName,
            checked: picked,
            style: { position: 'absolute', width: 20, height: 20, margin: 0, opacity: 0, pointerEvents: 'none' },
            onChange: () => setSelection(prev => model.multiple ? (prev.includes(index) ? prev.filter(i => i !== index) : [...prev, index]) : [index]),
          }),
          jsx('span', {
            'data-aero-label': '',
            style: {
              flex: 1,
              minWidth: 0,
              // The picked row is heavier, not boxed: weight and the tick are the whole difference.
              fontWeight: picked ? 600 : 400,
              color: picked ? 'var(--ui-text-primary, var(--foreground))' : 'var(--ui-text-secondary, var(--muted-foreground))',
            },
            children: label,
          }),
        ],
      })
    }),
  }))

  children.push(jsxs('label', { key: 'note', style: { display: 'block', marginTop: 12 }, children: [
    jsx('span', { style: muted, children: 'Tambah catatan (opsional)' }),
    jsx('input', {
      'data-aero-row': 'note',
      type: 'text', maxLength: 80, autoComplete: 'off', value: note,
      onChange: e => setNote(e.target.value.slice(0, 80)),
      style: {
        display: 'block', width: '100%', boxSizing: 'border-box', minHeight: ROW_HEIGHT, height: ROW_HEIGHT, marginTop: 6,
        // A field reads as a field: one hairline on the transcript's own stroke role and the row corner.
        padding: '0 12px', color: 'inherit', background: 'transparent', font: 'inherit',
        fontSize: 14, border: '1px solid var(--ui-stroke-tertiary, var(--border))', borderRadius: ROW_RADIUS,
      },
    }),
  ] }))

  children.push(jsx('button', {
    key: 'answer',
    type: 'button',
    disabled: blocked,
    style: {
      // The action leaves the list rhythm: 24px (--portal-target-min, the only 24 in space.css) is
      // three times the 8px between rows, so the words below the list are not read as one more row.
      ...button,
      marginTop: 24,
      // The live action is full ink. A blocked one says so with quieter ink, not with a dimmed
      // version of the same colour, so nothing that can be pressed ever looks dead.
      color: blocked ? 'var(--ui-text-tertiary, var(--muted-foreground))' : 'var(--ui-text-primary, var(--foreground))',
      cursor: blocked ? 'default' : 'pointer',
    },
    onClick: () => {
      if (empty || alreadySent) return
      if (send(owner, promptNow, setError, choiceName) === true) setSentSig(promptNow)
    },
    children: alreadySent ? 'Jawaban terkirim' : canChange ? 'Kirim jawaban baru' : 'Kirim jawaban',
  }))

  if (alreadySent) children.push(jsx('div', { key: 'sent-hint', role: 'status', style: { ...muted, marginTop: 6 }, children: 'Ubah pilihan atau catatan untuk mengirim jawaban baru.' }))
  // The app prints the answer back as a transcript message; the card itself only records it in one line,
  // under the controls, the way the running app shows it.
  if (alreadySent) children.push(jsx('div', {
    key: 'recorded',
    role: 'status',
    style: { ...muted, marginTop: 8 },
    children: `Dicatat: ${labelsNow.join(' · ')}${note.trim() ? ' · ' + note.trim() : ''}`,
  }))

  return children
}

function renderFlow(p) {
  const { model, button, line, muted, stage, setStage } = p
  const children = []

    children.push(jsx('p', { key: 'hint', style: muted, children: 'Pilih tahap untuk melihat hubungan dan penjelasannya.' }))
    children.push(jsx('style', { key: 'flow-layout', children: '@container (max-width:520px){.aero-flow{flex-direction:column}.aero-flow>li{flex:none!important;flex-direction:column}.aero-flow>li>button{width:100%}.aero-flow>li>span{transform:rotate(90deg)}}' }))
    children.push(jsx('ol', { key: 'flow', className: 'aero-flow', 'aria-label': 'Alur', style: { listStyle: 'none', margin: '10px 0', padding: 0, display: 'flex', flexWrap: 'nowrap', gap: 8 },
      children: model.nodes.map((label, index) => jsxs('li', { key: index, style: { display: 'flex', alignItems: 'center', gap: 8, flex: '1 1 0', minWidth: 0 }, children: [
        jsx('button', { type: 'button', 'data-aero-row': 'flow', 'aria-pressed': stage === index, onClick: () => setStage(index), style: { ...button, flex: 1, minWidth: 0, minHeight: ROW_HEIGHT, background: stage === index ? 'var(--portal-surface-row-hover, var(--ui-stroke-secondary))' : 'transparent', borderColor: stage === index ? 'var(--ui-text-primary, currentColor)' : 'var(--ui-stroke-secondary, var(--border))' }, children: `${index + 1}. ${label}` }),
        index < model.nodes.length - 1 ? jsx('span', { 'aria-hidden': true, children: '→' }) : null,
      ] })),
    }))
    children.push(jsxs('div', { key: 'explanation', role: 'status', style: { ...line, padding: '12px 0' }, children: [
      jsx('strong', { children: model.nodes[stage] }),
      jsx('p', { style: { margin: '6px 0', lineHeight: 1.6 }, children: model.details[stage] }),
      jsx('div', { style: muted, children: stage + 1 < model.nodes.length ? `Berikutnya: ${model.nodes[stage + 1]}` : 'Tahap akhir' }),
    ] }))

  return children
}

function renderChart(p) {
  const { model, title, button, line, muted, stage, setStage, table, setTable } = p
  const children = []

    const max = Math.max(...model.values) || 1
    children.push(jsx('p', { key: 'chart-hint', style: muted, children: 'Bandingkan panjang batang; angka tetap ditampilkan. Pilih batang untuk fokus.' }))
    children.push(jsx('div', { key: 'bars', role: 'group', 'aria-label': 'Grafik batang', children: model.labels.map((label, index) => jsxs('button', {
      key: index, type: 'button', 'data-aero-row': 'bar', 'data-bar': String(index), 'aria-pressed': stage === index, onClick: () => setStage(index),
      style: { ...button, display: 'block', textAlign: 'left', width: '100%', padding: '10px 8px', margin: '6px 0', color: 'var(--ui-text-primary, var(--foreground))', borderColor: stage === index ? 'var(--ui-text-primary, currentColor)' : 'var(--ui-stroke-secondary, var(--border))' },
      children: [
        jsxs('span', { style: { display: 'flex', justifyContent: 'space-between', gap: 8 }, children: [jsx('span', { children: label }), jsx('strong', { children: `${model.values[index]}${model.unit ? ' ' + model.unit : ''}` })] }),
        jsx('span', { 'aria-hidden': true, style: { display: 'block', height: 10, background: 'var(--ui-stroke-secondary, var(--border))', marginTop: 8, borderRadius: 3 }, children: jsx('span', { 'data-bar-fill': '', style: { display: 'block', height: '100%', width: `${100 * model.values[index] / max}%`, background: 'var(--ui-text-primary, currentColor)', borderRadius: 3 } }) }),
      ],
    })) }))
    children.push(jsx('div', { key: 'focus', role: 'status', style: muted, children: `Fokus: ${model.labels[stage]} = ${model.values[stage]}${model.unit ? ' ' + model.unit : ''}` }))
    if (model.source) children.push(jsx('p', { key: 'source', style: muted, children: `Sumber: ${model.source}` }))
    children.push(jsx('button', { key: 'table-toggle', type: 'button', 'aria-expanded': table, onClick: () => setTable(v => !v), style: { ...button, marginTop: 8 }, children: table ? 'Tutup tabel data' : 'Tabel data' }))
    if (table) children.push(jsxs('table', { key: 'table', style: { width: '100%', borderCollapse: 'collapse', marginTop: 8 }, children: [
      jsx('caption', { style: muted, children: title }),
      jsx('thead', { children: jsxs('tr', { children: [jsx('th', { scope: 'col', style: { ...line, textAlign: 'left' }, children: 'Label' }), jsx('th', { scope: 'col', style: line, children: model.unit || 'Nilai' })] }) }),
      jsx('tbody', { children: model.labels.map((label, index) => jsxs('tr', { key: index, children: [jsx('th', { scope: 'row', style: { ...line, textAlign: 'left' }, children: label }), jsx('td', { style: { ...line, textAlign: 'center' }, children: model.values[index] })] })) }),
    ] }))
  return children
}

function renderTable(p) {
  const { model } = p
  const columns = model.columns.length
  // Every column keeps a fixed share of the width so the grid does not move between answers, and a
  // column whose every cell is a number is right-aligned.
  const numeric = model.columns.map((_, index) => model.rows.every((row) => /^[0-9][0-9.,  ]*$/.test(row[index])))
  const widths = columns === 1 ? ['100%'] : ['38%', ...Array.from({ length: columns - 1 }, () => `${(62 / (columns - 1)).toFixed(4)}%`)]
  const head = { padding: '9px 8px 9px 16px', borderBottom: '1px solid var(--ui-stroke-secondary, var(--border))', textAlign: 'left', fontWeight: 600, whiteSpace: 'nowrap', height: ROW_HEIGHT, fontSize: 13, color: 'var(--ui-text-primary, var(--foreground))' }
  // The cheapest row is marked in words, so the answer is visible without comparing every number.
  const priceCol = model.columns.findIndex((column) => /harga|biaya|tarif|price|cost/i.test(column))
  // A price is only a price when the cell holds one: digits, optionally grouped with dots and an
  // optional decimal comma. "gratis" and "12,5 juta" are not numbers we can rank, so those rows stay
  // out of the comparison instead of collapsing to 0 and stealing the word "termurah".
  const price = (cell) => {
    const raw = String(cell).trim().replace(/^(rp|idr)\s*/i, '')
    if (!/^\d{1,3}(?:\.\d{3})*(?:,\d+)?$|^\d+(?:,\d+)?$/.test(raw)) return null
    return Number(raw.replace(/\./g, '').replace(',', '.'))
  }
  let best = -1
  // The column does not have to be numeric end to end: one unreadable cell does not stop the rows
  // around it from being ranked.
  if (priceCol >= 0) {
    const prices = model.rows.map((row) => price(row[priceCol]))
    const readable = prices.filter((value) => value !== null)
    if (readable.length) {
      const cheapest = Math.min(...readable)
      const winners = prices.reduce((hits, value, index) => (value === cheapest ? hits.concat(index) : hits), [])
      // Only a single cheapest row earns the word; a tie marks nobody rather than both.
      if (winners.length === 1) best = winners[0]
    }
  }
  return [jsx('div', { key: 'table-wrap', style: { overflowX: 'auto', margin: '8px -14px 0' }, children: jsxs('table', { style: { width: '100%', tableLayout: 'fixed', borderCollapse: 'collapse' }, children: [
    jsx('colgroup', { children: widths.map((width, index) => jsx('col', { key: index, style: { width } })) }),
    jsx('thead', { children: jsxs('tr', { children: model.columns.map((column, index) => jsx('th', { key: index, scope: 'col', style: { ...head, textAlign: numeric[index] ? 'right' : 'left' }, children: column })) }) }),
    jsx('tbody', { children: model.rows.map((row, rowIndex) => jsxs('tr', {
      key: rowIndex,
      'data-aero-row': 'table',
      'data-tone': rowIndex === best ? 'ok' : undefined,
      style: { height: ROW_HEIGHT, ...(rowIndex === best ? { background: 'var(--portal-surface-row-hover, transparent)' } : {}) },
      children: row.map((cell, cellIndex) => jsx('td', {
        key: cellIndex,
        style: {
          // A table is data, so it keeps its own structure: the head line always, and a separator
          // between body rows only when there are more than three of them. Never a second line
          // directly under the head.
          // A table is data, so it keeps its own structure: a hairline under the head, and a
          // separator between body rows whenever there is more than one row.
          borderTop: rowIndex > 0 ? '1px solid var(--ui-stroke-secondary, var(--border))' : 0,
          padding: `9px ${cellIndex === columns - 1 ? 16 : 8}px 9px ${cellIndex === 0 ? 16 : 0}px`,
          height: ROW_HEIGHT,
          textAlign: numeric[cellIndex] ? 'right' : 'left',
          // A number stays on one line; a text cell wraps rather than losing its words to an ellipsis.
          whiteSpace: numeric[cellIndex] ? 'nowrap' : 'normal',
          overflowWrap: numeric[cellIndex] ? 'normal' : 'anywhere',
          fontVariantNumeric: 'tabular-nums',
          color: rowIndex === best || cellIndex === 0 ? 'var(--ui-text-primary, var(--foreground))' : 'var(--ui-text-tertiary, var(--muted-foreground))',
          fontWeight: rowIndex === best ? 600 : 400,
        },
        // A shape here would be a second meaning for the status markers, so the cheapest row says it in words.
        children: cellIndex === 0 && rowIndex === best
          ? jsxs('span', { style: { display: 'flex', alignItems: 'baseline', gap: 6, minWidth: 0 }, children: [
            jsx('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }, children: cell }),
            jsx('span', { style: { fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap', color: 'var(--ui-text-tertiary, var(--muted-foreground))' }, children: ' termurah' }),
          ] })
          : numeric[cellIndex] ? plainNumber(cell, model.columns[cellIndex]) : cell,
      })) })) }),
  ] }) })]
}

// The map's zoom and reset controls are icon controls, not text actions: the Button's secondary
// variant, a soft fill and no border. Module scope because MapView renders them and MapView is not
// the Card component, so a copy declared inside Card was out of reach here and threw the moment the
// static map opened.
const ICON_BUTTON = {
  font: 'inherit',
  fontSize: 14,
  minWidth: ROW_HEIGHT,
  minHeight: ROW_HEIGHT,
  padding: 0,
  border: 0,
  borderRadius: 4,
  background: 'var(--ui-bg-quaternary, var(--ui-stroke-secondary))',
  color: 'var(--ui-text-primary, var(--foreground))',
  cursor: 'pointer',
}

function MapView({ model, muted, button, setMapStatic }) {
  // null view = auto-fit (integer origin below); any drag/zoom stores a fractional origin. Not persisted.
  const [view, setView] = useState(null)
  const gridRef = useRef(null)
  const dragRef = useRef(null)
  const zoomRef = useRef(() => {})
  const wheelAccRef = useRef(0)
  const zoomLevelRef = useRef(0)
  // Unwrap longitudes around the first place so a set that crosses the antimeridian stays contiguous.
  const lon0 = model.places[0].lon
  const places = model.places.map(x => ({ ...x, ulon: lon0 + ((((x.lon - lon0 + 540) % 360) + 360) % 360 - 180) }))
  const lats = places.map(x => x.lat), lons = places.map(x => x.ulon)
  const latC = (Math.max(...lats) + Math.min(...lats)) / 2
  const lonC = (Math.max(...lons) + Math.min(...lons)) / 2
  const mercY = (lat, scale) => { const r = lat * Math.PI / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * scale }
  // Highest zoom whose 3x3 tile grid still contains every pin inside its clamp margins.
  let autoZoom = 0
  for (let z = 14; z >= 0; z--) {
    const sc = 2 ** z
    const cx0 = Math.floor((lonC + 180) / 360 * sc), cy0 = Math.floor(mercY(latC, sc))
    const fits = places.every(x => {
      const l = ((x.ulon + 180) / 360 * sc - (cx0 - 1)) / 3, t = (mercY(x.lat, sc) - (cy0 - 1)) / 3
      return l >= 0.02 && l <= 0.98 && t >= 0.06 && t <= 0.94
    })
    if (fits) { autoZoom = z; break }
  }
  // Keep oy inside the tile rows the ty clamp can show. Canonical ox in [0, sc) is the one window every
  // view shares (auto, drag, zoom): tiles take tx mod sc and pins use the world copy nearest the viewport
  // centre (below), so a whole-world canonical jump never moves a pin relative to its tile.
  const clampOy = (oy, z) => { const sc = 2 ** z; return Math.min(Math.max(oy, 0), Math.max(sc >= 3 ? sc - 3 : sc - 1, 0)) }
  const canonOx = (ox, z) => { const sc = 2 ** z; return ((ox % sc) + sc) % sc }
  const autoScale = 2 ** autoZoom
  const autoOx = canonOx(Math.floor((lonC + 180) / 360 * autoScale) - 1, autoZoom)
  const autoOy = clampOy(Math.floor(mercY(latC, autoScale)) - 1, autoZoom)
  const applyZoom = (dir) => setView(prev => {
    const cur = prev || { zoom: autoZoom, ox: autoOx, oy: autoOy }
    const nz = Math.min(18, Math.max(0, cur.zoom + dir))
    if (nz === cur.zoom) return prev
    const ratio = 2 ** (nz - cur.zoom)
    return { zoom: nz, ox: canonOx((cur.ox + 1.5) * ratio - 1.5, nz), oy: clampOy((cur.oy + 1.5) * ratio - 1.5, nz) }
  })
  useEffect(() => { zoomRef.current = applyZoom })
  // Native wheel: React synthetic wheel handlers may be passive, so preventDefault needs a real listener.
  useEffect(() => {
    const el = gridRef.current
    if (!el) return undefined
    // Accumulate trackpad deltas: one zoom step per 50 accumulated, and only then preventDefault —
    // at the 0/18 clamp the page keeps its scroll instead of the map trapping it.
    const onWheel = (e) => {
      wheelAccRef.current += e.deltaY
      if (Math.abs(wheelAccRef.current) < 50) return
      const dir = wheelAccRef.current < 0 ? 1 : -1
      wheelAccRef.current = 0
      const z = zoomLevelRef.current
      if ((dir > 0 && z >= 18) || (dir < 0 && z <= 0)) return
      e.preventDefault(); zoomRef.current(dir)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])
  const base = view || { zoom: autoZoom, ox: autoOx, oy: autoOy }
  const { zoom, ox, oy } = base
  useEffect(() => { zoomLevelRef.current = zoom })
  const scale = 2 ** zoom
  const toX = lon => (lon + 180) / 360 * scale
  const toY = lat => mercY(lat, scale)
  // Fractional origin: the tile layer is shifted left/up by the fractional part (below) and one extra
  // column/row renders when frac > 0, so floor-ed tiles line up with fractional pins everywhere.
  const fracX = ox - Math.floor(ox), fracY = oy - Math.floor(oy)
  const tileCols = fracX > 0 ? 4 : 3, tileRows = fracY > 0 ? 4 : 3
  const tiles = []
  for (let row = 0; row < tileRows; row++) for (let col = 0; col < tileCols; col++) {
    const tx = ((Math.floor(ox) + col) % scale + scale) % scale
    const ty = Math.min(Math.max(Math.floor(oy) + row, 0), scale - 1)
    tiles.push({ key: `${zoom}/${tx}/${ty}#${row * tileCols + col}`, src: `https://tile.openstreetmap.org/${zoom}/${tx}/${ty}.png` })
  }
  // No pin clamp: the grid's overflow hidden clips pins that leave the viewport. Each pin uses the
  // world copy nearest the viewport centre tile, matching the canonical ox window above. (At zoom 0-1,
  // where the viewport is wider than the world, a pin exactly antipodal to the centre is a copy tie.)
  const pins = places.map((pl, i) => {
    const pinX = toX(pl.ulon) + scale * Math.round((ox + 1.5 - toX(pl.ulon)) / scale)
    return { ...pl, i, left: (pinX - ox) / 3 * 100, top: (toY(pl.lat) - oy) / 3 * 100 }
  })
  const onPointerDown = (e) => {
    if (dragRef.current) return
    try { e.currentTarget.setPointerCapture?.(e.pointerId) } catch { /* Capture is best-effort. */ }
    dragRef.current = { pointerId: e.pointerId, x: e.clientX, y: e.clientY, ox, oy, zoom }
  }
  const onPointerMove = (e) => {
    const drag = dragRef.current
    if (!drag || e.pointerId !== drag.pointerId) return
    const rect = e.currentTarget.getBoundingClientRect?.()
    if (!rect?.width || !rect?.height) return
    setView({ zoom: drag.zoom, ox: canonOx(drag.ox - (e.clientX - drag.x) / rect.width * 3, drag.zoom), oy: clampOy(drag.oy - (e.clientY - drag.y) / rect.height * 3, drag.zoom) })
  }
  const endDrag = (e) => {
    if (!dragRef.current || e.pointerId !== dragRef.current.pointerId) return
    dragRef.current = null
    try { e.currentTarget.releasePointerCapture?.(e.pointerId) } catch { /* Capture is best-effort. */ }
  }
  return jsxs('div', { style: { marginTop: 8 }, children: [
    jsxs('div', { key: 'grid', ref: gridRef, onPointerDown, onPointerMove, onPointerUp: endDrag, onPointerCancel: endDrag, style: { position: 'relative', aspectRatio: '1 / 1', overflow: 'hidden', borderRadius: 8, border: '1px solid var(--ui-stroke-secondary, var(--border))', touchAction: 'none', cursor: 'grab' }, children: [
      jsx('div', { key: 'tiles', style: { position: 'absolute', left: `${-(fracX / 3 * 100)}%`, top: `${-(fracY / 3 * 100)}%`, width: `${tileCols / 3 * 100}%`, height: `${tileRows / 3 * 100}%`, display: 'grid', gridTemplateColumns: `repeat(${tileCols}, 1fr)`, pointerEvents: 'none' }, children: tiles.map(t => jsx('img', { key: t.key, src: t.src, alt: '', loading: 'lazy', draggable: false, style: { width: '100%', height: 'auto', aspectRatio: '1 / 1', margin: 0, display: 'block', userSelect: 'none' } })) }),
      ...pins.map(pl => jsxs('div', { key: 'pin' + pl.i, style: { position: 'absolute', left: pl.left + '%', top: pl.top + '%', transform: 'translate(-50%, -100%)', textAlign: 'center', pointerEvents: 'none' }, children: [
        jsx('div', { key: 'dot', style: { width: 10, height: 10, margin: '0 auto', borderRadius: '50%', background: 'var(--ui-text-primary, currentColor)', border: '2px solid var(--portal-surface-card-inline, var(--card))' } }),
        jsxs('div', { key: 'lbl', style: { ...muted, marginTop: 2, padding: '1px 4px', background: 'var(--portal-surface-card-inline, var(--card))', borderRadius: 4, display: 'inline-block', color: 'var(--ui-text-primary, var(--foreground))' }, children: pl.note ? pl.name + ' - ' + pl.note : pl.name }),
      ] })),
    ] }),
    jsxs('div', { key: 'controls', style: { display: 'flex', gap: 6, marginTop: 6 }, children: [
      jsx('button', { key: 'zin', type: 'button', 'aria-label': 'Perbesar', title: 'Perbesar', style: ICON_BUTTON, onClick: () => applyZoom(1), children: '+' }),
      jsx('button', { key: 'zout', type: 'button', 'aria-label': 'Perkecil', title: 'Perkecil', style: ICON_BUTTON, onClick: () => applyZoom(-1), children: '\u2212' }),
      jsx('button', { key: 'home', type: 'button', 'aria-label': 'Atur ulang tampilan', title: 'Atur ulang tampilan', style: ICON_BUTTON, onClick: () => setView(null), children: '\u2302' }),
    ] }),
    ...(setMapStatic ? [jsx('button', { key: 'gmap', type: 'button', style: { ...button, marginTop: 6 }, onClick: () => setMapStatic(false), children: 'Peta Google' })] : []),
    jsxs('div', { key: 'attr', style: { ...muted, marginTop: 4 }, children: ['Seret untuk menggeser; roda atau tombol +/\u2212 untuk zoom. © ', jsx('a', { key: 'osm', href: 'https://www.openstreetmap.org/copyright', target: '_blank', rel: 'noreferrer', children: 'OpenStreetMap contributors' })] }),
  ] })
}

// Google Maps keyless embed (legacy output=embed endpoint: no key, no billing, but undocumented by Google, so it
// can change without notice). One iframe per place. The URL is built here from validated numbers only; the model
// never supplies a URL. The interactive OSM MapView stays available through the "Peta statis" button as the fallback.
// Sandbox omits allow-same-origin (verified by map-browser.mjs: embed loads without it); allow-scripts alone does
// not let the embed strip its own sandbox. Coordinates go to Google when the embed renders; see docs/USAGE.md.
const MAP_EMBED_ZOOM = 15
// A coordinate is sent exactly as it was given. Rounding it here moved the pin without saying so.
function mapCoord(n) { return Number(n) }
function googleEmbedUrl(pl) { return `https://www.google.com/maps?q=${mapCoord(pl.lat)},${mapCoord(pl.lon)}&z=${MAP_EMBED_ZOOM}&output=embed` }
function googleOpenUrl(pl) { return `https://www.google.com/maps/search/?api=1&query=${mapCoord(pl.lat)},${mapCoord(pl.lon)}` }

function renderMap(p) {
  const { model, muted, button, mapStatic, setMapStatic } = p
  if (mapStatic) return [jsx(MapView, { key: 'static-map', model, muted, button, setMapStatic })]
  return [jsxs('div', { key: 'gmaps', style: { marginTop: 8, display: 'grid', gap: 10 }, children: [
    ...model.places.map((pl, i) => jsxs('div', { key: 'place' + i, children: [
      jsx('div', { key: 'name', style: { fontWeight: 600, marginBottom: 4 }, children: pl.note ? pl.name + ' - ' + pl.note : pl.name }),
      jsx('iframe', {
        key: 'frame', title: 'Google Maps: ' + pl.name, src: googleEmbedUrl(pl), loading: 'lazy', referrerPolicy: 'no-referrer',
        sandbox: 'allow-scripts allow-popups allow-popups-to-escape-sandbox',
        style: { width: '100%', height: 220, border: 0, borderRadius: 8, display: 'block' },
      }),
      jsx('a', { key: 'open', href: googleOpenUrl(pl), target: '_blank', rel: 'noreferrer noopener', style: { ...muted, display: 'inline-block', marginTop: 4 }, children: 'Buka di Google Maps' }),
    ] })),
    jsx('div', { key: 'tools', children: jsx('button', { type: 'button', style: button, onClick: () => setMapStatic(true), children: 'Peta statis' }) }),
    jsx('div', { key: 'note', style: muted, children: 'Peta Google disematkan; koordinat tempat dikirim ke Google saat peta tampil. Kalau tidak tampil, pakai tautan atau Peta statis.' }),
  ] })]
}

function Card({ attrs, streaming, sessionId, storage }) {
  const rawKind = typeof attrs.kind === 'string' ? attrs.kind.trim() : ''
  const version = typeof attrs.version === 'string' ? attrs.version.trim() : VERSION
  // An id longer than the cap is not truncated (two ids sharing a prefix would collide); it just disables persistence.
  const cardId = typeof attrs.id === 'string' && attrs.id.trim().length > 60 ? '' : text(attrs.id, 60)
  const owner = typeof sessionId === 'string' && sessionId.trim() ? sessionId : null
  const storageKey = owner && cardId ? JSON.stringify([ID, VERSION, owner, cardId]) : null
  const rows = items(attrs.steps || attrs.items, 8)
  const [done, setDone] = useState(() => restoreDone(storage, storageKey, rows))
  const persisted = useRef(null)
  if (persisted.current === null) persisted.current = new Set(done.map((i) => stepKeys(rows)[i]))
  const [error, setError] = useState('')
  const [values, setValues] = useState({})
  const choiceName = useId()
  const [selection, setSelection] = useState([])
  const [note, setNote] = useState('')
  const [sentSig, setSentSig] = useState('')
  const [stage, setStage] = useState(0)
  const [table, setTable] = useState(false)
  const [mapStatic, setMapStatic] = useState(false)
  const model = normalize(attrs)

  useEffect(() => {
    try {
      if (storageKey && !streaming && (!rawKind || rawKind === 'wizard') && version === VERSION) {
        const keys = stepKeys(rows)
        const now = new Set(done.map((i) => keys[i]).filter((row) => typeof row === 'string'))
        const before = persisted.current
        persisted.current = now
        // Apply only this instance's changes on top of what is stored now, so a second mounted instance of the
        // same owner/card is not overwritten with a stale snapshot (the storage API has no change subscription).
        const added = [...now].filter((k) => !before.has(k))
        const removed = [...before].filter((k) => !now.has(k))
        if (added.length || removed.length) {
          const saved = storage?.get?.(storageKey)
          const fresh = Array.isArray(saved) ? saved.filter((v) => typeof v === 'string') : []
          const merged = [...new Set([...fresh, ...added])].filter((k) => !removed.includes(k))
          storage?.set?.(storageKey, merged)
        }
      }
    } catch { /* Persistence is best-effort; local state remains usable. */ }
  }, [storage, storageKey, done, streaming, rawKind, version, rows.join('\u0000')])

  if (version !== VERSION || (rawKind && !KINDS.has(rawKind))) {
    return jsx('div', { role: 'status', children: 'Kartu ini belum bisa ditampilkan di sini.' })
  }
  if (streaming) {
    return jsx('div', { role: 'status', children: 'Menyiapkan kartu...' })
  }
  // No card at all when the data is not there. A box holding one sentence reads as a broken card;
  // the model's own text answer is the answer, and the card is only for content it can actually show.
  if (model?.error) return null
  // The same rule for the kinds that check their own lists while rendering: not enough to show means
  // no card, and the answer stays the model's text.
  const earlyKind = text(attrs.kind, 20)
  if (earlyKind === 'status' && !items(attrs.items, 8).length) return null
  if (earlyKind === 'wizard' && !items(attrs.steps || attrs.items, 8).length) return null
  if (earlyKind === 'form' && !items(attrs.fields, 6).length) return null
  if (earlyKind === 'trace' && !items(attrs.steps || attrs.items, 8).length) return null
  if (earlyKind === 'compare') {
    if (items(attrs.left, 6).length < 2 || items(attrs.right, 6).length < 2) return null
  }
  if (rawKind === 'form' && items(attrs.fields, 6).some(f => SECRET_FIELD.test(f))) {
    return jsx('div', { role: 'status', children: 'Isian kata sandi atau rahasia tidak didukung. Jangan kirim rahasia lewat chat.' })
  }
  const kind = rawKind || 'wizard'
  // No invented title: a card without one simply has none.
  const title = clip(attrs.title, TITLE_MAX)
  // The heading is the subject; a count is a caption under it, never the heading itself.
  const { subject, count } = titleParts(attrs.title, TITLE_MAX)
  // What the answer carried that the card has no room for. Every kind that keeps its card and drops
  // the rows past its cap reports the remainder in one line at the end, so a card never reads as the
  // whole answer when it is not.
  const overflow = (given, shown) => Math.max(0, rowCount(given) - Math.max(0, shown))
  const dropped = kind === 'wizard' || kind === 'trace'
    ? overflow(attrs.steps || attrs.items, rows.length)
    : kind === 'status'
      ? overflow(attrs.items, rows.length)
      : kind === 'form'
        ? overflow(attrs.fields, items(attrs.fields, 6).length)
        : kind === 'compare'
          ? overflow(attrs.left, items(attrs.left, 6).length) + overflow(attrs.right, items(attrs.right, 6).length)
          : kind === 'table'
            ? overflow(attrs.rows, model.rows.length)
            : kind === 'flow'
              ? overflow(attrs.nodes, model.nodes.length)
              : 0

  const shell = {
    maxWidth: 760,
    containerType: 'inline-size',
    padding: '12px 2px 10px',
    color: 'var(--foreground)',
    fontSize: 13,
    overflowWrap: 'anywhere',
  }
  const muted = { color: 'var(--ui-text-secondary, var(--muted-foreground))', fontSize: 12 }
  const line = { borderTop: '1px solid var(--ui-stroke-secondary, var(--border))', padding: '9px 0' }
  // An action is the app's Button, variant `textInk` at size `lg` (src/components/ui/button.tsx):
  // boxless words at the body size in full ink, no frame, no fill, no icon, underline only on hover.
  // This renderer is plain JS bundled outside the app, so it cannot import the component; these are
  // that variant's values, and this comment is the link. A pill or an outline here is a fork.
  const button = {
    font: 'inherit',
    fontSize: 14,
    fontWeight: 500,
    lineHeight: 1.5,
    minHeight: ROW_HEIGHT,
    padding: 0,
    border: 0,
    background: 'none',
    color: 'var(--ui-text-primary, var(--foreground))',
    cursor: 'pointer',
    textAlign: 'left',
  }
  // The choice card is the first kind on the new surface: its own ground, rounded corners and air.
  // Every colour here is a role the theme tokens resolve, so the light and the dark theme both get a
  // surface that reads against its stage, with no hex chosen for either one. Other kinds keep the
  // transparent shell until their own pass lands.
  // A card is the app's inline transcript widget, not a new surface: WIDGET_SHELL_CLASS in
  // src/components/chat/widget-shell.ts — one radius one rung above the composer, the mode-derived
  // widget fill, no border, no shadow. The surface reads on its fill alone, and every kind wears it,
  // so no card can drift into a frame of its own.
  const cardShell = {
    ...shell,
    maxWidth: 'min(86%, 44rem)',
    padding: '12px 14px',
    borderRadius: 24,
    border: 0,
    background: 'var(--ui-widget-surface-background, var(--card))',
    boxShadow: 'none',
    fontSize: 14,
  }
  const optionRow = {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    width: '100%',
    boxSizing: 'border-box',
    // Padding is horizontal only: a one-line option is exactly ROW_HEIGHT, and a label that wraps
    // grows past it instead of being clipped.
    minHeight: ANSWER_ROW_HEIGHT,
    // Flush: a row shares the card's one left edge with the words above and the action below it.
    padding: 0,
    borderRadius: ROW_RADIUS,
    border: 0,
    background: 'transparent',
    color: 'var(--ui-text-primary, var(--foreground))',
    font: 'inherit',
    fontSize: 14,
    textAlign: 'left',
    cursor: 'pointer',
  }

  const bar = (pct) => jsx('div', {
    style: { height: 3, marginTop: 8, borderRadius: 99, overflow: 'hidden', background: 'var(--ui-stroke-secondary, var(--border))' },
    children: jsx('div', { style: { width: `${pct}%`, height: '100%', borderRadius: 99, background: 'var(--ui-text-primary, currentColor)' } }),
  })
  // There is no filled primary in a card: the one action is the same text action as every other,
  // and the card earns attention with its content, not with a painted pill.
  const primary = { ...button }

  const children = []

  children.push(
    jsxs('div', {
      key: 'head',
      style: { display: 'flex', gap: 10, alignItems: 'baseline', flexWrap: 'wrap' },
      children: [
        subject ? jsx('div', { 'data-aero-title': '', style: { fontSize: 14, fontWeight: 600 }, children: subject }) : null,
        count ? jsx('div', { 'data-aero-count': '', style: { ...muted, fontSize: 12 }, children: count }) : null,
      ],
    })
  )

  if (kind === 'wizard') {
    const total = rows.length
    const finished = total > 0 && done.length >= total
    const index = Math.min(done.length, Math.max(total - 1, 0))
    const pct = total ? Math.round(((index + 1) / total) * 100) : 0
    const question = total ? rows[index] : ''
    children.push(jsxs('div', { key: 'wizard', style: { marginTop: 10 }, children: [
      // One metric for every card that is part of a sequence: the label names the position and the bar
      // measures that same position, so the two can never disagree. The line carries the step; a
      // count in words beside it is the same fact twice.
      bar(pct),
      jsx('div', { style: { marginTop: 12, fontSize: 14, fontWeight: 600, lineHeight: 1.5, color: 'var(--ui-text-primary, var(--foreground))' }, children: question }),
      jsx('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 14 }, children: [
        jsx('button', {
          key: 'next',
          type: 'button',
          style: { ...primary, opacity: !owner ? 0.4 : 1 },
          onClick: () => {
            if (finished) return
            if (send(owner, promptWithin(`Langkah ${index + 1} dari ${total}: `, question), setError, cardId) === true) {
              setDone((prev) => (prev.includes(index) ? prev : [...prev, index]))
              setStage(index + 1)
            }
          },
          children: finished ? 'Semua langkah beres' : index + 1 === total ? 'Selesai' : 'Lanjut',
        }),
        jsx('button', {
          key: 'help',
          type: 'button',
          style: { ...button, fontWeight: 600 },
          onClick: () => send(owner, promptWithin(`Bantu: ${title} - `, question), setError, cardId),
          children: 'Minta bantuan',
        }),
      ] }),
      done.length
        ? jsx('div', { key: 'done', style: { ...muted, marginTop: 12 }, children: `Sudah beres: ${done.map((i) => rows[i]).filter(Boolean).join(' \u00b7 ')}` })
        : null,
    ] }))
  } else if (kind === 'status') {
    const graded = rows.map((rawRow) => {
      // The state is the last colon-separated segment, so a label may keep a colon of its own
      // ("Harga: Rp8.299.000:siap") without losing its words.
      const at = rawRow.lastIndexOf(':')
      const label = at < 0 ? rawRow.trim() : rawRow.slice(0, at).trim()
      const state = (at < 0 ? '' : rawRow.slice(at + 1).trim()).toLowerCase()
      return { label: clip(label, ROW_MAX), state: clip(state, 24) || 'belum dicek', tone: toneOf(state) }
    })
    const trouble = graded.filter((row) => row.tone !== 'ok')
    const fine = graded.filter((row) => row.tone === 'ok')
    const open = trouble.length
    const head = !graded.length
      ? 'Belum ada yang dicek'
      : open === 0
        ? `Semua ${graded.length} beres`
        : `${open} dari ${graded.length} belum beres`
    const renderRow = (row, key) =>
      jsxs('div', {
        key,
        'data-aero-row': 'status',
        'data-tone': row.tone,
        // No rule between rows: the state on the right already says where one row ends.
        style: { display: 'flex', gap: 10, alignItems: 'center', minHeight: ROW_HEIGHT, padding: '9px 0' },
        children: [
          jsx('div', { style: { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: row.tone === 'fail' ? 'var(--ui-text-primary, var(--foreground))' : 'var(--ui-text-secondary, var(--muted-foreground))' }, children: row.label }),
          // The state is a word, not a dot: weight and ink separate ready, failed and unchecked.
          jsx('div', {
            'data-aero-state': row.tone,
            style: {
              ...muted,
              // Failed is the heaviest word, ready sits in the middle, not-yet-checked is the lightest.
              fontWeight: row.tone === 'fail' ? 600 : row.tone === 'ok' ? 500 : 400,
              color: row.tone === 'fail'
                ? 'var(--ui-text-primary, var(--foreground))'
                : row.tone === 'ok'
                  ? 'var(--ui-text-secondary, var(--muted-foreground))'
                  : 'var(--ui-text-tertiary, var(--muted-foreground))',
            },
            children: row.state,
          }),
        ],
      })
    children.push(jsx('div', {
      key: 'count',
      style: { marginTop: 10, fontSize: 20, fontWeight: 600, lineHeight: 1.25, letterSpacing: '-0.01em', fontVariantNumeric: 'tabular-nums', color: 'var(--ui-text-primary, var(--foreground))' },
      children: head,
    }))
    children.push(jsxs('div', { key: 'rows', style: { marginTop: 8 }, children: [
      // The rows that need attention keep the order they arrived in; the ones that are fine are
      // summarised behind one control that names what it opens.
      trouble.map((row, index) => renderRow(row, `t${index}`)),
      fine.length
        ? jsxs('button', {
          key: 'fine',
          type: 'button',
          'data-aero-row': 'status-more',
          'data-tone': 'ok',
          'aria-expanded': table,
          onClick: () => setTable((value) => !value),
          style: { ...line, display: 'flex', gap: 10, alignItems: 'center', width: '100%', minHeight: ROW_HEIGHT, height: ROW_HEIGHT, boxSizing: 'border-box', padding: '0', border: 0, borderTop: '1px solid var(--ui-stroke-secondary, var(--border))', background: 'transparent', font: 'inherit', fontSize: 13, color: 'var(--ui-text-tertiary, var(--muted-foreground))', cursor: 'pointer', textAlign: 'left' },
          children: [
            jsx('div', { style: { color: 'var(--ui-text-tertiary, var(--muted-foreground))', fontSize: 12, fontWeight: 500 }, children: table ? `sembunyikan ${fine.length} yang siap` : `lihat ${fine.length} yang siap` }),
          ],
        })
        : null,
      table ? fine.map((row, index) => renderRow(row, `o${index}`)) : null,
    ] }))
  } else if (kind === 'compare') {
    const left = items(attrs.left, 6)
    const right = items(attrs.right, 6)
    const pick = text(attrs.pick, 6) === 'right' ? 1 : 0
    const shortSide = left.length < 2 ? 0 : right.length < 2 ? 1 : -1
    if (shortSide === -1) {
      // One grid, so row i on the left sits on the same line as row i on the right. A side that ran out
      // of rows keeps its place and says so; it is never a blank that reads as zero.
      const depth = Math.max(left.length, right.length)
      // The label is written once, in the first column; the second column carries only its value.
      // A side that ran out of rows keeps its place and says so; it is never a blank that reads as zero.
      const split = (line) => {
        const at = line.indexOf(':')
        return at > 0 ? [line.slice(0, at).trim(), line.slice(at + 1).trim()] : [null, line]
      }
      const label = (index) => split(left[index] || right[index] || '')[0]
      const value = (col, index) => (col[index] ? split(col[index])[1] : 'tidak ada data')
      // A compare row is a 44px row: the padding that made it 58 was the cell's own, not the row's.
      const cellStyle = {
        height: ROW_HEIGHT,
        minHeight: ROW_HEIGHT,
        display: 'flex',
        alignItems: 'center',
        padding: 0,
        borderTop: '1px solid var(--ui-stroke-secondary, var(--border))',
      }
      children.push(
        jsxs('div', {
          key: 'cmp',
          style: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1fr)', columnGap: 12, marginTop: 10 },
          children: [
            jsx('div', { key: 'h0' }),
            jsx('div', { key: 'h1', style: { ...muted, paddingBottom: 6, fontWeight: 600, color: 'var(--ui-text-primary, var(--foreground))' }, children: 'A' }),
            jsx('div', { key: 'h2', style: { ...muted, paddingBottom: 6, fontWeight: pick === 1 ? 600 : 400, color: pick === 1 ? 'var(--ui-text-primary, var(--foreground))' : undefined }, children: 'B' }),
            // The pick stands on its own line under the side it belongs to, not glued to the letter.
            jsx('div', { key: 'p0' }),
            jsx('div', { key: 'p1', 'data-aero-pick': 'left', style: { ...muted, paddingBottom: 6, color: 'var(--ui-text-primary, var(--foreground))', fontWeight: 600 }, children: pick === 0 ? 'dipilih' : null }),
            jsx('div', { key: 'p2', 'data-aero-pick': 'right', style: { ...muted, paddingBottom: 6, color: 'var(--ui-text-primary, var(--foreground))', fontWeight: 600 }, children: pick === 1 ? 'dipilih' : null }),
            ...Array.from({ length: depth }, (_, index) => [
              jsx('div', { key: `l${index}`, 'data-aero-label-column': '', style: { ...cellStyle, color: 'var(--ui-text-tertiary, var(--muted-foreground))' }, children: label(index) }),
              jsx('div', { key: `a${index}`, 'data-aero-row': 'compare', 'data-side': 'left', 'data-row': String(index), style: { ...cellStyle, color: left[index] ? undefined : 'var(--ui-text-tertiary, var(--muted-foreground))' }, children: value(left, index) }),
              jsx('div', { key: `b${index}`, 'data-aero-row': 'compare', 'data-side': 'right', 'data-row': String(index), style: { ...cellStyle, color: right[index] ? undefined : 'var(--ui-text-tertiary, var(--muted-foreground))' }, children: value(right, index) }),
            ]).flat(),
          ],
        })
      )
    }
  } else if (kind === 'form') {
    const fields = items(attrs.fields, 6)
    // A shortened label says it was shortened.
    const submit = clip(text(attrs.submit, 400), 40) || 'Kirim'
    // A form with no fields asks nothing. Say that in words instead of leaving a lone button.
    fields.forEach((field, index) =>
      children.push(
        jsxs('label', {
        key: `f${index}`,
        style: { display: 'block', marginTop: 9, ...muted },
        children: [
          jsx('div', { children: field }),
          jsx('input', {
            'data-aero-row': 'form',
            type: 'text',
            maxLength: 160,
            autoComplete: 'off',
            value: values[index] || '',
            onChange: (event) =>
              setValues((prev) => ({ ...prev, [index]: event.target.value.slice(0, 160) })),
            style: {
              width: '100%',
              marginTop: 4,
              padding: '8px 10px',
              borderRadius: 6,
              border: '1px solid var(--ui-stroke-secondary, var(--border))',
              background: 'transparent',
              color: 'var(--foreground)',
              font: 'inherit',
              minHeight: ROW_HEIGHT,
              boxSizing: 'border-box',
            },
          }),
        ],
      })
      )
    )
    if (fields.length) children.push(
      jsx('button', {
        key: 'submit',
        type: 'button',
        style: { ...primary, marginTop: 10 },
        onClick: () =>
          send(
            owner,
            `${title}: ${fields.map((field, index) => `${field}=${values[index] || ''}`).join('; ')}`,
            setError, cardId
          ),
        children: submit,
      })
    )
  } else if (kind === 'trace') {
    if (rows.length) {
      children.push(
        jsx('details', { key: 'trace', style: { marginTop: 10, ...muted }, children: [
          // The caret sits on the words, not at the far edge: the label and its control read as one thing.
          jsxs('summary', { key: 'sum', style: { display: 'flex', alignItems: 'center', gap: 6, listStyle: 'none', cursor: 'pointer', width: 'fit-content' }, children: [
            jsx('span', { key: 'caret', 'aria-hidden': true, className: 'aero-trace-caret', style: { display: 'inline-block', transition: 'transform 150ms', fontSize: 11, lineHeight: 1 }, children: '\u25B8' }),
            jsx('span', { key: 'label', children: `Kenapa: ${rows.length} langkah` }),
          ] }),
          jsxs('div', {
            key: 'nodes',
            style: { borderLeft: '1px solid var(--ui-stroke-secondary, var(--border))', paddingLeft: 14, marginTop: 8 },
            children: rows.map((row, index) =>
              jsx('div', { key: `t${index}`, 'data-aero-row': 'trace', 'data-step': String(index), style: { minHeight: ROW_HEIGHT, marginBottom: 7, display: 'flex', alignItems: 'center' }, children: `${index + 1}. ${row}` })
            ),
          }),
        ] })
      )
    }
  }

  const learningProps = { model, owner, title, button, line, muted, optionRow, attrs, choiceName, selection, setSelection, note, setNote, setError, sentSig, setSentSig, stage, setStage, table, setTable, mapStatic, setMapStatic }
  if (kind === 'choice') children.push(...renderChoice(learningProps))
  else if (kind === 'flow') children.push(...renderFlow(learningProps))
  else if (kind === 'chart') children.push(...renderChart(learningProps))
  else if (kind === 'table') children.push(...renderTable(learningProps))
  else if (kind === 'map') children.push(...renderMap(learningProps))
  else if (kind === 'interview') children.push(jsx(InterviewView, { key: 'interview', model, title, owner, send, setError }))
  else if (kind === 'quiz') children.push(jsx(QuizView, { key: 'quiz', model, title }))

  if (dropped > 0) {
    children.push(jsx('p', {
      key: 'overflow',
      'data-aero-overflow': '',
      role: 'status',
      style: { ...muted, marginTop: 10 },
      children: `${dropped} lainnya tidak ditampilkan`,
    }))
  }
  if (!owner && (kind === 'wizard' || kind === 'form' || kind === 'choice' || kind === 'interview')) children.push(jsx('div', { key: 'owner', role: 'status', children: 'Chat pemilik kartu tidak tersedia. Pengiriman dinonaktifkan.' }))
  if (error) children.push(jsx('div', { key: 'err', role: 'alert', style: { ...muted, marginTop: 8 }, children: error }))

  return jsx('div', { 'data-aero-kind': kind, 'data-aero-width': WIDE_KINDS.has(kind) ? 'wide' : 'single', style: SURFACE_KINDS.has(kind) ? cardShell : shell, children })
}

export default {
  id: ID,
  name: 'Aero',
  register(ctx) {
    ctx.register({
      id: 'ui.directive',
      area: TRANSCRIPT_DIRECTIVE_AREA,
      data: {
        name: 'ui',
        render: ({ attrs, streaming, sessionId }) => {
          const safeAttrs = attrs && typeof attrs === 'object' ? attrs : {}
          // Remount when the owning chat or card content changes. Never write
          // the previous card's progress/form state under a new identity.
          const identity = JSON.stringify([sessionId, safeAttrs])
          return jsx(Card, { attrs: safeAttrs, streaming, sessionId, storage: ctx.storage || null }, identity)
        },
      },
    })
  },
    }
