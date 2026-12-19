/**
 * The OpenUI chat card as a Lang program.
 *
 * A model answers with `::ui{kind="..." ...}`; the app has always drawn those
 * cards with its own React components (`aero-baseline.mjs`). This module is the
 * other half of the switch: the same attributes, read into the card's data, then
 * written as the program `@openuidev/intelligent-ui-library` draws — the library
 * whose 18 gallery programs are already ported (`intelligent-ui-gallery-programs.ts`).
 *
 * Pure on purpose: nothing here imports an OpenUI package, so the flag-off path,
 * the unit tests and a build without the packages installed never pull the
 * renderer into the graph.
 *
 * Two rules shape the output:
 *
 *  - The card's words are the model's words. A title is capped the way the
 *    baseline caps it (80 characters), rows keep their order and their count
 *    caps (8 steps, 6 options, 5 columns), and no field is invented: a card
 *    without a title gets no heading.
 *  - A card this module cannot draw faithfully returns null. The caller then
 *    draws the baseline card, so a translation gap never costs the reader the
 *    answer.
 *
 * Strings are JSON-escaped, the escaping the Lang parser undoes, so a label that
 * carries a quote, a backslash, a newline, a brace, an `@` or a `|` survives the
 * round trip instead of ending the statement.
 */

/** The caps the baseline applies, kept identical so both renderers read one card the same way. */
export const CARD_TITLE_MAX = 80
export const CARD_ROWS_MAX = 8
export const CARD_OPTIONS_MAX = 6
export const CARD_OPTIONS_MIN = 2
export const CARD_COLUMNS_MAX = 5

/** Every kind the `::ui` directive documents (directive-contract.json).
 *
 * `map` is deliberately absent: the library this renderer draws with
 * (`@openuidev/intelligent-ui-library` 0.0.6) ships no `Map` or `MapMarker`
 * component, so a `map` program could never become a card. Leaving the kind out
 * here keeps the grammar equal to what the renderer can draw, and a `map`
 * directive that a model still sends falls back to its own text (`unavailable`)
 * instead of waiting on a card that never arrives. Aero draws its own map card
 * from its own contract; that is untouched.
 */
export const CARD_KINDS = [
  'wizard',
  'choice',
  'status',
  'table',
  'compare',
  'form',
  'trace',
  'flow',
  'chart',
  'interview',
  'quiz'
] as const

export type CardKind = (typeof CARD_KINDS)[number]

export const isCardKind = (value: string): value is CardKind => (CARD_KINDS as readonly string[]).includes(value)

/** A Lang string literal: JSON escaping, minus the two line separators JSON leaves raw. */
export function literal(value: string): string {
  return JSON.stringify(value)
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
}

/** The card's title, trimmed and capped; empty when the model sent none. */
export function cardTitle(attrs: Readonly<Record<string, string>>): string {
  const raw = typeof attrs.title === 'string' ? attrs.title.trim() : ''

  return raw.slice(0, CARD_TITLE_MAX)
}

/** A `a|b|c` attribute as rows: trimmed, blanks dropped, capped. */
export function rowsOf(value: unknown, max: number, min = 0): string[] {
  if (typeof value !== 'string') {
    return []
  }

  const rows = value
    .split('|')
    .map(row => row.trim())
    .filter(Boolean)
    .slice(0, max)

  return rows.length >= min ? rows : []
}

/** `label:state` pairs, split at the first colon so a label may hold one. */
export function pairsOf(value: unknown, max: number): Array<{ label: string; state: string }> {
  return rowsOf(value, max).map(row => {
    const at = row.indexOf(':')

    return at < 0 ? { label: row, state: '' } : { label: row.slice(0, at).trim(), state: row.slice(at + 1).trim() }
  })
}

/** The icon and colour a state word reads as. The word itself always stays on screen. */
export function statusLook(state: string): { icon: string; color: string } {
  const word = state.toLowerCase()

  if (/^(siap|ok|done|selesai|berhasil|success|passed|hijau)/.test(word)) {
    return { icon: 'check-circle', color: 'success' }
  }
  if (/^(gagal|error|failed|blocked|merah|ditolak)/.test(word)) {
    return { icon: 'x-circle', color: 'danger' }
  }
  if (/^(belum|pending|todo|nunggu|menunggu|dicek)/.test(word)) {
    return { icon: 'circle-dashed', color: 'warning' }
  }

  return { icon: 'circle', color: 'muted' }
}

/* ── the card's data, read off the directive ─────────────────────────────── */

export type WizardCard = { kind: 'wizard'; title: string; steps: string[] }
export type ChoiceCard = { kind: 'choice'; title: string; options: string[]; multiple: boolean }
export type StatusCard = { kind: 'status'; title: string; items: Array<{ label: string; state: string }> }
export type TableCard = {
  kind: 'table'
  title: string
  columns: string[]
  /** Columns the model sent beyond the card's width; named in a caption instead of vanishing. */
  droppedColumns: string[]
  rows: string[][]
}
export type CompareCard = {
  kind: 'compare'
  title: string
  leftTitle: string
  rightTitle: string
  left: string[]
  right: string[]
  pick: 'left' | 'right' | ''
}
export type FormCard = { kind: 'form'; title: string; fields: string[]; submit: string }
export type TraceCard = { kind: 'trace'; title: string; steps: string[] }
export type FlowCard = { kind: 'flow'; title: string; nodes: string[]; details: string[] }
export type ChartCard = {
  kind: 'chart'
  title: string
  labels: string[]
  values: number[]
  /** A second series on the same labels ("ATH" vs "Bottom"); empty when the model sent one. */
  values2: number[]
  series2: string
  unit: string
  source: string
}
export type InterviewCard = {
  kind: 'interview'
  title: string
  groups: Array<{ question: string; options: Array<{ label: string; description: string }> }>
  submit: string
}
export type QuizCard = {
  kind: 'quiz'
  title: string
  questions: Array<{ question: string; options: string[]; answer: number; explain: string }>
}

export type OpenUiCard =
  | WizardCard
  | ChoiceCard
  | StatusCard
  | TableCard
  | CompareCard
  | FormCard
  | TraceCard
  | FlowCard
  | ChartCard
  | InterviewCard
  | QuizCard

/**
 * `a;b;c` cells. A row keeps its cells; a short row is padded by the caller, never by dropping it.
 *
 * A model that separates cells with `|` — the grammar's separator between rows — wrote cells, not
 * one long value, so a row with no `;` but a `|` is read as cells too. `|` inside a row has no other
 * meaning: `rowsOf` already split the rows.
 */
const cellsOf = (row: string): string[] =>
  (row.includes(';') || !row.includes('|') ? row.split(';') : row.split('|')).map(cell => cell.trim())

/** `label::explanation`, the interview's option form. */
const optionOf = (raw: string): { label: string; description: string } => {
  const at = raw.indexOf('::')

  return at < 0 ? { label: raw, description: '' } : { label: raw.slice(0, at).trim(), description: raw.slice(at + 2).trim() }
}

/** The letter a quiz answer names: `A` = the first option. -1 when it names none. */
const letterIndex = (value: unknown, count: number): number => {
  if (typeof value !== 'string') {
    return -1
  }
  const letter = value.trim().toUpperCase()
  const index = 'ABCDE'.indexOf(letter)

  return index >= 0 && index < count ? index : -1
}

/**
 * Each kind's reader. One function per kind keeps every one of them small enough
 * to read on its own, and the dispatcher below is a table lookup rather than a
 * branch per kind.
 *
 * A reader returns null when the card cannot be that kind: a required field is
 * missing, or it holds too little (a wizard needs two steps, a choice two
 * options, a table a column). The caller then draws the baseline card.
 */
type Reader = (attrs: Readonly<Record<string, string>>, title: string) => OpenUiCard | null

const readWizard: Reader = (attrs, title) => {
  const steps = rowsOf(attrs.steps, CARD_ROWS_MAX, 2)

  return steps.length ? { kind: 'wizard', steps, title } : null
}

const readChoice: Reader = (attrs, title) => {
  const options = rowsOf(attrs.options, CARD_OPTIONS_MAX, CARD_OPTIONS_MIN)

  // The same label twice is not a choice: the reader cannot tell the rows apart.
  return options.length && new Set(options).size === options.length
    ? { kind: 'choice', multiple: attrs.multiple === 'true', options, title }
    : null
}

const readStatus: Reader = (attrs, title) => {
  const items = pairsOf(attrs.items, CARD_ROWS_MAX).filter(item => item.label)

  return items.length ? { items, kind: 'status', title } : null
}

const readTable: Reader = (attrs, title) => {
  const allColumns = rowsOf(attrs.columns, CARD_COLUMNS_MAX * 2, 1)
  const columns = allColumns.slice(0, CARD_COLUMNS_MAX)
  const rows = rowsOf(attrs.rows, CARD_ROWS_MAX).map(cellsOf).filter(cells => cells.length > 0)

  return columns.length && rows.length
    ? { columns, droppedColumns: allColumns.slice(CARD_COLUMNS_MAX), kind: 'table', rows, title }
    : null
}

const readCompare: Reader = (attrs, title) => {
  const left = rowsOf(attrs.left, 6)
  const right = rowsOf(attrs.right, 6)
  const pick = attrs.pick === 'left' || attrs.pick === 'right' ? attrs.pick : ''
  const sideTitle = (value: unknown) => (typeof value === 'string' ? value.trim().slice(0, CARD_TITLE_MAX) : '')

  return left.length || right.length
    ? {
        kind: 'compare',
        left,
        leftTitle: sideTitle(attrs.leftTitle),
        pick,
        right,
        rightTitle: sideTitle(attrs.rightTitle),
        title
      }
    : null
}

const readForm: Reader = (attrs, title) => {
  const fields = rowsOf(attrs.fields, CARD_OPTIONS_MAX, 1)

  return fields.length ? { fields, kind: 'form', submit: (attrs.submit ?? '').trim() || 'Kirim', title } : null
}

const readTrace: Reader = (attrs, title) => {
  const steps = rowsOf(attrs.steps, CARD_ROWS_MAX, 1)

  return steps.length ? { kind: 'trace', steps, title } : null
}

const readFlow: Reader = (attrs, title) => {
  const nodes = rowsOf(attrs.nodes, 6, 2)
  const details = rowsOf(attrs.details, 6)

  return nodes.length ? { details, kind: 'flow', nodes, title } : null
}

const readChart: Reader = (attrs, title) => {
  const labels = rowsOf(attrs.labels, 6, 1)
  const numbers = (raw: unknown) =>
    rowsOf(raw, 6, 1)
      .map(value => Number(value.replace(/\./g, '').replace(',', '.')))
      .filter(value => Number.isFinite(value))
  const values = numbers(attrs.values)
  const values2 = numbers(attrs.values2)

  // A bar without a label, or a label without a bar, is not a chart: it would be
  // drawn as something the model never said. A second series counts only when it
  // lines up with the same labels.
  if (!labels.length || values.length !== labels.length) {
    return null
  }

  return {
    kind: 'chart',
    labels,
    series2: values2.length === labels.length ? (attrs.series2 ?? '').trim().slice(0, CARD_TITLE_MAX) : '',
    source: (attrs.source ?? '').trim(),
    title,
    unit: (attrs.unit ?? '').trim(),
    values,
    values2: values2.length === labels.length ? values2 : []
  }
}

const readInterview: Reader = (attrs, title) => {
  const questions = rowsOf(attrs.groups, 4, 1)
  const groups = questions.flatMap((question, index) => {
    const options = rowsOf(attrs[`g${index + 1}_options`], CARD_OPTIONS_MAX, CARD_OPTIONS_MIN).map(optionOf)

    return options.length ? [{ options, question }] : []
  })

  return groups.length && groups.length === questions.length
    ? { groups, kind: 'interview', submit: (attrs.submit ?? '').trim() || 'Kirim jawaban', title }
    : null
}

const readQuiz: Reader = (attrs, title) => {
  const questions = rowsOf(attrs.questions, 5, 1)
  const parsed = questions.flatMap((question, index) => {
    const options = rowsOf(attrs[`q${index + 1}_options`], CARD_OPTIONS_MAX, CARD_OPTIONS_MIN)
    const answer = letterIndex(attrs[`q${index + 1}_answer`], options.length)
    const explain = (attrs[`q${index + 1}_explain`] ?? '').trim()

    return options.length ? [{ answer, explain, options, question }] : []
  })

  return parsed.length && parsed.length === questions.length ? { kind: 'quiz', questions: parsed, title } : null
}

const READERS: Record<CardKind, Reader> = {
  chart: readChart,
  choice: readChoice,
  compare: readCompare,
  flow: readFlow,
  form: readForm,
  interview: readInterview,
  quiz: readQuiz,
  status: readStatus,
  table: readTable,
  trace: readTrace,
  wizard: readWizard
}

/** Read the directive's attributes into the card's data; null means "draw the baseline card". */
export function openUiCardFromAttrs(kind: string, attrs: Readonly<Record<string, string>>): OpenUiCard | null {
  return isCardKind(kind) ? READERS[kind](attrs, cardTitle(attrs)) : null
}

/* ── the program ─────────────────────────────────────────────────────────── */

/** One statement per line; the parser reads a program as its statements. */
const program = (lines: string[]): string => `${lines.join('\n')}\n`

/** The heading every card opens with, when the model named one. */
const heading = (title: string): string[] =>
  title ? ['head = Col([Title(' + literal(title) + ', "md")], 1)'] : []

/** The card's first children: the heading when there is one. */
const rootChildren = (title: string, rest: string[]): string =>
  `root = Card([${[...(title ? ['head'] : []), ...rest].join(', ')}], null, 3, 4)`

/** An array of plain objects, the shape the Lang reads back as data rows. */
const dataRows = (name: string, rows: Array<Record<string, string | number>>): string =>
  `${name} = [${rows.map(row => `{${Object.entries(row).map(([key, value]) => `${key}: ${JSON.stringify(value)}`).join(', ')}}`).join(', ')}]`

/** `label: value` lines for a message the reader sends back, as one Lang expression. */
const messageOf = (pairs: Array<[string, string]>): string =>
  pairs
    .map(([label, value]) => `${literal(`${label}: `)} + ${value}`)
    .join(' + "\\n" + ')

function wizardLang(card: WizardCard): string {
  return program([
    rootChildren(card.title, ['bar', 'list']),
    '$done = []',
    ...heading(card.title),
    'bar = Text(@Count($done) + " dari " + @Count(steps) + " langkah selesai", "xs", "muted")',
    'list = Col(@Each(steps, "s", Pressable([Row([Icon(@Includes($done, s.n) ? "check-circle" : "circle", "sm", @Includes($done, s.n) ? "success" : "muted"), Text(s.t, "sm", null, null, false, @Includes($done, s.n)), Spacer(), Caption(s.n + "")], 2)], @Set($done, @Toggle($done, s.n)), @Includes($done, s.n), 2)), 1)',
    dataRows('steps', card.steps.map((step, index) => ({ n: index + 1, t: step })))
  ])
}

function choiceLang(card: ChoiceCard): string {
  const select = card.multiple ? '@Set($picked, @Toggle($picked, c.label))' : '@Set($picked, [c.label])'

  return program([
    rootChildren(card.title || 'Pilih', ['opts', 'submit']),
    '$picked = []',
    'head = Col([Title(' +
      literal(card.title || 'Pilih') +
      ', "md"), Caption(@Count($picked) == 0 ? ' +
      literal(card.multiple ? 'Boleh pilih lebih dari satu' : 'Pilih satu opsi') +
      ' : "Terpilih: " + @Join($picked, ", "))], 1)',
    `opts = Col(@Each(choices, "c", Pressable([Row([Icon(@Includes($picked, c.label) ? "check-circle" : "circle", "sm", @Includes($picked, c.label) ? "success" : "muted"), Text(c.label, "sm", null, "semibold")], 2)], ${select}, @Includes($picked, c.label), 2)), 1)`,
    'submit = Button("Kirim pilihan", @ToAssistant(@Join($picked, ", ")), "solid", null, "sm", null, @Count($picked) == 0)',
    dataRows('choices', card.options.map(option => ({ label: option })))
  ])
}

function statusLang(card: StatusCard): string {
  return program([
    rootChildren(card.title, ['rows']),
    ...heading(card.title),
    'rows = Col(@Each(items, "i", Row([Icon(i.icon, "sm", i.color), Text(i.label, "sm"), Spacer(), Caption(i.state)], 2)), 1)',
    dataRows(
      'items',
      card.items.map(item => ({ ...statusLook(item.state), label: item.label, state: item.state }))
    )
  ])
}

function tableLang(card: TableCard): string {
  const rows = card.rows.map(cells => `[${card.columns.map((_, index) => JSON.stringify(cells[index] ?? '')).join(', ')}]`)
  const dropped = card.droppedColumns
  // The card cannot draw a sixth column at a readable width, so it says what it left out instead of
  // dropping it in silence.
  const note = dropped.length
    ? `note = Caption(${literal(`Kolom lain tidak ditampilkan: ${dropped.join(', ')}`)})`
    : 'note = null'

  return program([
    rootChildren(card.title, ['table', 'note']),
    ...heading(card.title),
    `table = Table([${card.columns.map(column => JSON.stringify(column)).join(', ')}], [${rows.join(', ')}])`,
    note
  ])
}

/**
 * A value that explains itself: a currency, a unit, or words of its own. The owner's rule for a
 * compare row — "everyone already knows it is a price without being told 'price'" — so a label in
 * front of one of these is dropped and the value stands alone ("Rp8.450.000", "16GB", "2 tahun").
 * A bare number keeps its label, because "1" alone says nothing.
 */
function selfDescribingValue(value: string): boolean {
  const text = value.trim()

  if (!text) {
    return false
  }

  if (/^(rp|idr|usd|sgd|myr|\$|€|¥|£)/i.test(text)) {
    return true
  }

  if (/\d\s*(%|gb|tb|mb|ghz|mhz|mp|fps|w|kwh|tahun|bulan|minggu|hari|jam|menit|kg|gr|mm|cm|inch|in)\b/i.test(text)) {
    return true
  }

  // More than one word: the row already says what it is.
  return /\s/.test(text)
}

/**
 * A label that only names the kind of value ("Harga", "RAM", "Garansi"): one or two words, no
 * preposition. "Kirim dari Surabaya" is three words and carries a condition, so it stays.
 */
function genericLabel(label: string): boolean {
  const words = label.trim().split(/\s+/)
  const relational = /\b(dari|untuk|di|ke|per|dengan|tanpa|from|for|in|on|at|with|without|via)\b/i

  return words.length <= 2 && !relational.test(label)
}

/**
 * One compare row as it should read: the model's "Label: value" keeps its label only when the label
 * says something the value does not ("Kirim dari Surabaya: 2 hari" keeps it; "Harga: Rp8.299.000"
 * does not). Splits on the first colon, western or full-width.
 */
export function compareRowText(row: string): string {
  const text = row.trim()
  const match = /^([^:：]{1,32})[:：]\s*(.+)$/.exec(text)

  if (!match) {
    return text
  }

  const [, label, value] = match
  const drop = selfDescribingValue(value) && genericLabel(label)

  return drop ? value.trim() : `${label.trim()}: ${value.trim()}`
}

/**
 * What names a side: the model's own `leftTitle`/`rightTitle`. A side with no name gets no title —
 * an empty heading reads as "the model did not name it", while a guess from the first row ("Budget:")
 * would read as a name and be wrong.
 */
function compareSideTitle(card: CompareCard, name: 'left' | 'right'): string {
  return name === 'left' ? card.leftTitle : card.rightTitle
}

function compareLang(card: CompareCard): string {
  const side = (name: 'left' | 'right', rows: string[]): string[] => {
    const title = compareSideTitle(card, name)
    const badge = card.pick === name ? 'Badge("Dipilih", "success")' : 'null'
    // No name, no heading: an empty row would draw a blank line, a guessed one would read as a name.
    const head = title ? `Row([Title(${literal(title)}, "sm"), Spacer(), ${badge}], 2), ` : ''
    const items = rows.map(row => JSON.stringify(compareRowText(row))).join(', ')

    return [`${name} = Card([Col([${head}List([${items}], "none")], 2)], "soft", 2, 3)`]
  }

  return program([
    rootChildren(card.title, ['sides']),
    ...heading(card.title),
    'sides = Grid([left, right], 2, 200, 3)',
    ...side('left', card.left),
    ...side('right', card.right)
  ])
}

function formLang(card: FormCard): string {
  const names = card.fields.map((_, index) => `$f${index}`)
  const inputs = card.fields.map(
    (field, index) =>
      `f${index} = Input($f${index}, ${literal(field)}, "text", ${literal(field)})`
  )
  const message = messageOf(card.fields.map((field, index) => [field, names[index]]))
  const empty = names.map(name => `${name} == ""`).join(' && ')

  return program([
    rootChildren(card.title, ['form']),
    ...names.map(name => `${name} = ""`),
    ...heading(card.title),
    `form = Col([${[...card.fields.map((_, index) => `f${index}`), 'submit'].join(', ')}], 2)`,
    ...inputs,
    `submit = Button(${literal(card.submit)}, @ToAssistant(${message}), "solid", null, "sm", null, ${empty})`
  ])
}

function traceLang(card: TraceCard): string {
  return program([
    rootChildren(card.title, ['toggle', 'body']),
    '$open = true',
    ...heading(card.title),
    'toggle = Button($open == false ? "Lihat langkah" : "Sembunyikan langkah", @Set($open, $open == false ? true : false), "ghost", null, "sm")',
    `body = $open == false ? null : List([${card.steps.map(step => JSON.stringify(step)).join(', ')}], "number")`
  ])
}

/**
 * The process, in order, with each stage's own explanation beside it. The
 * baseline reveals an explanation when a stage is clicked; this card shows them
 * all, because the explanation is the content a reader came for and a card whose
 * body is hidden until a click photographs as a row of chips.
 */
function flowLang(card: FlowCard): string {
  const nodes = card.nodes.map((node, index) => ({ detail: card.details[index] ?? '', label: node }))

  return program([
    rootChildren(card.title, ['list']),
    ...heading(card.title),
    // A numbered timeline is the library's own shape for an ordered process with a
    // line under each stage, so the numbers and the stages cannot drift apart.
    'list = List(@Each(nodes, "n", ListItem(n.label, n.detail)), "number", true)',
    dataRows('nodes', nodes)
  ])
}

function chartLang(card: ChartCard): string {
  const second = card.values2.length > 0 ? card.series2 || 'Nilai 2' : ''
  const unit = card.unit ? ` (${card.unit})` : ''
  const values = card.labels.map((label, index) => ({
    label,
    Nilai: card.values[index],
    ...(second ? { [second]: card.values2[index] } : {})
  }))
  const series = second ? `["Nilai", ${literal(second)}]` : '["Nilai"]'
  const withUnit = (value: number) => `${value}${card.unit ? ` ${card.unit}` : ''}`
  const headers = [literal('Kategori'), literal(`Nilai${unit}`), ...(second ? [literal(`${second}${unit}`)] : [])]
  // Read the numbers from the card, not back out of the row object: a computed second-series key
  // is a `string` at runtime, and indexing by it would leave the cell untyped.
  const rows = card.labels
    .map((label, index) => {
      const cells = [JSON.stringify(label), JSON.stringify(withUnit(card.values[index]))]

      if (second) {
        cells.push(JSON.stringify(withUnit(card.values2[index])))
      }

      return `[${cells.join(', ')}]`
    })
    .join(', ')

  return program([
    rootChildren(card.title, ['chart', 'table', 'source']),
    ...heading(card.title),
    `chart = Chart("bar", data, "label", ${series}, null, false, 180)`,
    `table = Table([${headers.join(', ')}], [${rows}])`,
    card.source ? `source = Caption(${literal(`Sumber: ${card.source}`)})` : 'source = null',
    dataRows('data', values)
  ])
}

function interviewLang(card: InterviewCard): string {
  const names = card.groups.map((_, index) => `$g${index}`)
  const groups = card.groups.map(
    (group, index) =>
      `g${index} = RadioGroup($g${index}, [${group.options
        .map(option =>
          option.description
            ? `{value: ${JSON.stringify(option.label)}, label: ${JSON.stringify(option.label)}, description: ${JSON.stringify(option.description)}}`
            : `{value: ${JSON.stringify(option.label)}, label: ${JSON.stringify(option.label)}}`
        )
        .join(', ')}], ${literal(group.question)}, "pills")`
  )
  const message = messageOf(card.groups.map((group, index) => [group.question, names[index]]))
  const empty = names.map(name => `${name} == ""`).join(' || ')

  return program([
    rootChildren(card.title, ['form']),
    ...names.map(name => `${name} = ""`),
    ...heading(card.title),
    `form = Col([${[...card.groups.map((_, index) => `g${index}`), 'submit'].join(', ')}], 3)`,
    ...groups,
    `submit = Button(${literal(card.submit)}, @ToAssistant(${message}), "solid", null, "sm", null, ${empty})`
  ])
}

function quizLang(card: QuizCard): string {
  const letters = (count: number) => 'ABCDE'.slice(0, count).split('')

  const questions = card.questions.map((question, index) => {
    const options = letters(question.options.length).map((letter, at) => ({
      label: question.options[at],
      value: letter
    }))
    const picked = letters(question.options.length)
      .map(letter => `$q${index} == ${JSON.stringify(letter)}`)
      .join(' || ')
    const verdict =
      question.answer < 0
        ? ''
        : `($q${index} == ${JSON.stringify(letters(question.options.length)[question.answer])} ? "**Benar.**" : "**Belum tepat.**")`
    const explain = question.explain ? ` + " " + ${JSON.stringify(question.explain)}` : ''

    return {
      radio: `q${index} = RadioGroup($q${index}, [${options
        .map(option => `{value: ${JSON.stringify(option.value)}, label: ${JSON.stringify(option.label)}}`)
        .join(', ')}], ${literal(question.question)}, "list")`,
      result:
        question.answer < 0
          ? `r${index} = null`
          : `r${index} = ${picked} ? Text(${verdict}${explain}, "sm", $q${index} == ${JSON.stringify(letters(question.options.length)[question.answer])} ? "success" : "warning") : null`
    }
  })

  return program([
    rootChildren(
      card.title,
      card.questions.flatMap((_, index) => [`q${index}`, `r${index}`])
    ),
    ...card.questions.map((_, index) => `$q${index} = ""`),
    ...heading(card.title),
    ...questions.flatMap(entry => [entry.radio, entry.result])
  ])
}

/** The program the library draws for this card. Null when the kind has no program yet. */
export function openUiLangForCard(card: OpenUiCard): string | null {
  switch (card.kind) {
    case 'wizard':
      return wizardLang(card)
    case 'choice':
      return choiceLang(card)
    case 'status':
      return statusLang(card)
    case 'table':
      return tableLang(card)
    case 'compare':
      return compareLang(card)
    case 'form':
      return formLang(card)
    case 'trace':
      return traceLang(card)
    case 'flow':
      return flowLang(card)
    case 'chart':
      return chartLang(card)
    case 'interview':
      return interviewLang(card)
    case 'quiz':
      return quizLang(card)
  }
}

/**
 * The whole step the renderer needs: the card, its program, and the kind the DOM
 * marks itself with. Null means "draw the baseline card instead".
 */
export function openUiProgramFor(attrs: Readonly<Record<string, string>>): { kind: CardKind; lang: string } | null {
  const kind = typeof attrs.kind === 'string' && attrs.kind.trim() ? attrs.kind.trim() : 'wizard'
  const card = openUiCardFromAttrs(kind, attrs)

  if (!card) {
    return null
  }

  const lang = openUiLangForCard(card)

  return lang ? { kind: card.kind, lang } : null
}
