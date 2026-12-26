/**
 * The Aero chat card as an OpenUI Lang program.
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
export const CARD_TITLE_MAX = 200
/** A title that had to be cut says so, the same marker the baseline card uses. */
const CLIP_MARK = '\u2026'
export const CARD_ROWS_MAX = 8
export const CARD_OPTIONS_MAX = 6
export const CARD_OPTIONS_MIN = 2
export const CARD_COLUMNS_MAX = 5

/** Every kind the `::ui` directive documents (directive-contract.json). */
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
  'map',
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

/**
 * The card's title, trimmed and capped; empty when the model sent none. The cap is the baseline's
 * 200 characters, not a smaller one of this path's own: the reader's card keeps those words, and a
 * heading cut at 80 used to lose the end of a real title with nothing on screen to show for it.
 */
export function cardTitle(attrs: Readonly<Record<string, string>>): string {
  const raw = typeof attrs.title === 'string' ? attrs.title.trim() : ''

  return raw.length <= CARD_TITLE_MAX ? raw : `${raw.slice(0, CARD_TITLE_MAX - 1).trimEnd()}${CLIP_MARK}`
}

/** How many rows the attribute carried, before the card's own cap. */
const countRows = (value: unknown): number =>
  typeof value === 'string' ? value.split('|').map(row => row.trim()).filter(Boolean).length : 0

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
  /** The columns past the card's width. Named in a caption, never dropped in silence. */
  droppedColumns: string[]
  rows: string[][]
}
export type CompareCard = { kind: 'compare'; title: string; left: string[]; right: string[]; pick: 'left' | 'right' | '' }
export type FormCard = { kind: 'form'; title: string; fields: string[]; submit: string }
export type TraceCard = { kind: 'trace'; title: string; steps: string[] }
export type FlowCard = { kind: 'flow'; title: string; nodes: string[]; details: string[] }
export type ChartCard = { kind: 'chart'; title: string; labels: string[]; values: number[]; unit: string; source: string }
export type MapCard = { kind: 'map'; title: string; places: Array<{ label: string; lat: number; lng: number }> }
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

export type OpenUiCard = (
  | WizardCard
  | ChoiceCard
  | StatusCard
  | TableCard
  | CompareCard
  | FormCard
  | TraceCard
  | FlowCard
  | ChartCard
  | MapCard
  | InterviewCard
  | QuizCard
) & {
  /**
   * Rows the answer carried that the card has no room for. The cap stays; the count is what lets the
   * program say so, so a card never reads as the whole answer when it is not.
   */
  dropped?: number
}

/** `a;b;c` cells. A row keeps its cells; a short row is padded by the caller, never by dropping it. */
const cellsOf = (row: string): string[] => row.split(';').map(cell => cell.trim())

/**
 * A table whose `rows` never uses `;` but does use `|`: the model treated the directive's own row
 * separator as the cell separator, and reading it row-by-row draws one value per line. When the
 * tokens divide evenly into the declared width, the grid the model meant is rebuilt; otherwise the
 * attribute is left to the normal reader.
 */
const gridOf = (value: unknown, width: number): string[][] | null => {
  if (typeof value !== 'string' || value.includes(';') || !value.includes('|') || width < 2) {
    return null
  }

  const tokens = value
    .split('|')
    .map(token => token.trim())
    .filter(Boolean)

  if (tokens.length < width * 2 || tokens.length % width !== 0) {
    return null
  }

  const rows: string[][] = []

  for (let at = 0; at < tokens.length; at += width) {
    rows.push(tokens.slice(at, at + width))
  }

  return rows.slice(0, CARD_ROWS_MAX)
}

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
 * twelve-branch switch.
 *
 * A reader returns null when the card cannot be that kind: a required field is
 * missing, or it holds too little (a wizard needs two steps, a choice two
 * options, a table a column). The caller then draws the baseline card.
 */
type Reader = (attrs: Readonly<Record<string, string>>, title: string) => OpenUiCard | null

const readWizard: Reader = (attrs, title) => {
  const steps = rowsOf(attrs.steps, CARD_ROWS_MAX, 2)

  return steps.length ? { dropped: countRows(attrs.steps) - steps.length, kind: 'wizard', steps, title } : null
}

const readChoice: Reader = (attrs, title) => {
  const options = rowsOf(attrs.options, CARD_OPTIONS_MAX, CARD_OPTIONS_MIN)

  // The same label twice is not a choice: the reader cannot tell the rows apart.
  return options.length && new Set(options).size === options.length
    ? { dropped: countRows(attrs.options) - options.length, kind: 'choice', multiple: attrs.multiple === 'true', options, title }
    : null
}

const readStatus: Reader = (attrs, title) => {
  const items = pairsOf(attrs.items, CARD_ROWS_MAX).filter(item => item.label)

  return items.length ? { dropped: countRows(attrs.items) - items.length, items, kind: 'status', title } : null
}

const readTable: Reader = (attrs, title) => {
  // Read past the cap so the card can say which columns it cannot draw; the extra ones are only
  // ever named, never rendered.
  const allColumns = rowsOf(attrs.columns, CARD_COLUMNS_MAX * 2, 1)
  const columns = allColumns.slice(0, CARD_COLUMNS_MAX)
  const grid = gridOf(attrs.rows, columns.length)
  const rows = (grid ?? rowsOf(attrs.rows, CARD_ROWS_MAX).map(cellsOf)).filter(cells => cells.length > 0)
  // The rebuilt grid is already capped when it is read, so only the plain row list can say how many
  // rows it started with; the grid path reports what it shows rather than a guessed total.
  const given = grid ? rows.length : countRows(attrs.rows)

  return columns.length && rows.length
    ? { columns, dropped: given - rows.length, droppedColumns: allColumns.slice(CARD_COLUMNS_MAX), kind: 'table', rows, title }
    : null
}

const readCompare: Reader = (attrs, title) => {
  const left = rowsOf(attrs.left, 6)
  const right = rowsOf(attrs.right, 6)
  const pick = attrs.pick === 'left' || attrs.pick === 'right' ? attrs.pick : ''

  return left.length || right.length
    ? { dropped: countRows(attrs.left) - left.length + (countRows(attrs.right) - right.length), kind: 'compare', left, pick, right, title }
    : null
}

const readForm: Reader = (attrs, title) => {
  const fields = rowsOf(attrs.fields, CARD_OPTIONS_MAX, 1)

  return fields.length
    ? { dropped: countRows(attrs.fields) - fields.length, fields, kind: 'form', submit: (attrs.submit ?? '').trim() || 'Kirim', title }
    : null
}

const readTrace: Reader = (attrs, title) => {
  const steps = rowsOf(attrs.steps, CARD_ROWS_MAX, 1)

  return steps.length ? { dropped: countRows(attrs.steps) - steps.length, kind: 'trace', steps, title } : null
}

const readFlow: Reader = (attrs, title) => {
  const nodes = rowsOf(attrs.nodes, 6, 2)
  const details = rowsOf(attrs.details, 6)

  return nodes.length ? { details, dropped: countRows(attrs.nodes) - nodes.length, kind: 'flow', nodes, title } : null
}

const readChart: Reader = (attrs, title) => {
  const labels = rowsOf(attrs.labels, 6, 1)
  const values = rowsOf(attrs.values, 6, 1)
    .map(value => Number(value.replace(/\./g, '').replace(',', '.')))
    .filter(value => Number.isFinite(value))

  // A bar without a label, or a label without a bar, is not a chart: it would be
  // drawn as something the model never said.
  return labels.length && values.length === labels.length
    ? { dropped: countRows(attrs.labels) - labels.length, kind: 'chart', labels, source: (attrs.source ?? '').trim(), title, unit: (attrs.unit ?? '').trim(), values }
    : null
}

const readMap: Reader = (attrs, title) => {
  const places = rowsOf(attrs.places, 5, 1).flatMap(row => {
    const [label, lat, lng] = row.split(';').map(part => part.trim())
    const point = { label: label ?? '', lat: Number(lat), lng: Number(lng) }

    return point.label && Number.isFinite(point.lat) && Number.isFinite(point.lng) ? [point] : []
  })

  return places.length ? { dropped: countRows(attrs.places) - places.length, kind: 'map', places, title } : null
}

const readInterview: Reader = (attrs, title) => {
  const questions = rowsOf(attrs.groups, 4, 1)
  const groups = questions.flatMap((question, index) => {
    const options = rowsOf(attrs[`g${index + 1}_options`], CARD_OPTIONS_MAX, CARD_OPTIONS_MIN).map(optionOf)

    return options.length ? [{ options, question }] : []
  })

  return groups.length && groups.length === questions.length
    ? { dropped: countRows(attrs.groups) - groups.length, groups, kind: 'interview', submit: (attrs.submit ?? '').trim() || 'Kirim jawaban', title }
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

  return parsed.length && parsed.length === questions.length
    ? { dropped: countRows(attrs.questions) - parsed.length, kind: 'quiz', questions: parsed, title }
    : null
}

const READERS: Record<CardKind, Reader> = {
  chart: readChart,
  choice: readChoice,
  compare: readCompare,
  flow: readFlow,
  form: readForm,
  interview: readInterview,
  map: readMap,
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

/** The card's first children: the heading when there is one, and the note when it left rows out. */
const rootChildren = (title: string, rest: string[], dropped = 0): string =>
  `root = Card([${[...(title ? ['head'] : []), ...rest, ...(dropped > 0 ? ['more'] : [])].join(', ')}], null, 3, 4)`

/**
 * The one line a card pays for leaving rows out. The same words as the baseline card's, so a reader
 * who has met one card knows what the other means.
 */
const overflowNote = (dropped: number): string[] =>
  dropped > 0 ? [`more = Caption(${literal(`${dropped} lainnya tidak ditampilkan`)})`] : []

/** An array of plain objects, the shape the Lang reads back as data rows. */
const dataRows = (name: string, rows: Array<Record<string, string | number>>): string =>
  `${name} = [${rows.map(row => `{${Object.entries(row).map(([key, value]) => `${key}: ${JSON.stringify(value)}`).join(', ')}}`).join(', ')}]`

/** `label: value` lines for a message the reader sends back, as one Lang expression. */
const messageOf = (pairs: Array<[string, string]>): string =>
  pairs
    .map(([label, value]) => `${literal(`${label}: `)} + ${value}`)
    .join(' + "\\n" + ')

function wizardLang(card: WizardCard, dropped = 0): string {
  return program([
    rootChildren(card.title, ['bar', 'list'], dropped),
    '$done = []',
    ...heading(card.title),
    'bar = Text(@Count($done) + " dari " + @Count(steps) + " langkah selesai", "xs", "muted")',
    'list = Col(@Each(steps, "s", Pressable([Row([Icon(@Includes($done, s.n) ? "check-circle" : "circle", "sm", @Includes($done, s.n) ? "success" : "muted"), Text(s.t, "sm", null, null, false, @Includes($done, s.n)), Spacer(), Caption(s.n + "")], 2)], @Set($done, @Toggle($done, s.n)), @Includes($done, s.n), 2)), 1)',
    dataRows('steps', card.steps.map((step, index) => ({ n: index + 1, t: step }))),
    ...overflowNote(dropped)
  ])
}

function choiceLang(card: ChoiceCard, dropped = 0): string {
  const select = card.multiple ? '@Set($picked, @Toggle($picked, c.label))' : '@Set($picked, [c.label])'

  return program([
    rootChildren(card.title || 'Pilih', ['opts', 'submit'], dropped),
    '$picked = []',
    'head = Col([Title(' +
      literal(card.title || 'Pilih') +
      ', "md"), Caption(@Count($picked) == 0 ? ' +
      literal(card.multiple ? 'Boleh pilih lebih dari satu' : 'Pilih satu opsi') +
      ' : "Terpilih: " + @Join($picked, ", "))], 1)',
    `opts = Col(@Each(choices, "c", Pressable([Row([Icon(@Includes($picked, c.label) ? "check-circle" : "circle", "sm", @Includes($picked, c.label) ? "success" : "muted"), Text(c.label, "sm", null, "semibold")], 2)], ${select}, @Includes($picked, c.label), 2)), 1)`,
    'submit = Button("Kirim pilihan", @ToAssistant(@Join($picked, ", ")), "solid", null, "sm", null, @Count($picked) == 0)',
    dataRows('choices', card.options.map(option => ({ label: option }))),
    ...overflowNote(dropped)
  ])
}

function statusLang(card: StatusCard, dropped = 0): string {
  return program([
    rootChildren(card.title, ['rows'], dropped),
    ...heading(card.title),
    'rows = Col(@Each(items, "i", Row([Icon(i.icon, "sm", i.color), Text(i.label, "sm"), Spacer(), Caption(i.state)], 2)), 1)',
    dataRows(
      'items',
      card.items.map(item => ({ ...statusLook(item.state), label: item.label, state: item.state }))
    ),
    ...overflowNote(dropped)
  ])
}

function tableLang(card: TableCard, dropped = 0): string {
  const rows = card.rows.map(cells => `[${card.columns.map((_, index) => JSON.stringify(cells[index] ?? '')).join(', ')}]`)
  // Only a card that really lost a column pays for a caption.
  const note = card.droppedColumns.length
    ? `Caption(${JSON.stringify(`Kolom lain tidak ditampilkan: ${card.droppedColumns.join(', ')}`)})`
    : 'null'

  return program([
    rootChildren(card.title, ['table', 'note'], dropped),
    ...heading(card.title),
    `table = Table([${card.columns.map(column => JSON.stringify(column)).join(', ')}], [${rows.join(', ')}])`,
    `note = ${note}`,
    ...overflowNote(dropped)
  ])
}

function compareLang(card: CompareCard, dropped = 0): string {
  const side = (name: 'left' | 'right', label: string, rows: string[]): string[] => [
    `${name} = Card([Col([Row([Title(${literal(label)}, "sm"), Spacer(), ${card.pick === name ? 'Badge("Dipilih", "success")' : 'null'}], 2), List([${rows.map(row => JSON.stringify(row)).join(', ')}], "none")], 2)], "soft", 2, 3)`
  ]

  return program([
    rootChildren(card.title, ['sides'], dropped),
    ...heading(card.title),
    'sides = Grid([left, right], 2, 200, 3)',
    ...side('left', 'Kiri', card.left),
    ...side('right', 'Kanan', card.right),
    ...overflowNote(dropped)
  ])
}

function formLang(card: FormCard, dropped = 0): string {
  const names = card.fields.map((_, index) => `$f${index}`)
  const inputs = card.fields.map(
    (field, index) =>
      `f${index} = Input($f${index}, ${literal(field)}, "text", ${literal(field)})`
  )
  const message = messageOf(card.fields.map((field, index) => [field, names[index]]))
  const empty = names.map(name => `${name} == ""`).join(' && ')

  return program([
    rootChildren(card.title, ['form'], dropped),
    ...names.map(name => `${name} = ""`),
    ...heading(card.title),
    `form = Col([${[...card.fields.map((_, index) => `f${index}`), 'submit'].join(', ')}], 2)`,
    ...inputs,
    `submit = Button(${literal(card.submit)}, @ToAssistant(${message}), "solid", null, "sm", null, ${empty})`,
    ...overflowNote(dropped)
  ])
}

function traceLang(card: TraceCard, dropped = 0): string {
  return program([
    rootChildren(card.title, ['toggle', 'body'], dropped),
    '$open = true',
    ...heading(card.title),
    'toggle = Button($open == false ? "Lihat langkah" : "Sembunyikan langkah", @Set($open, $open == false ? true : false), "ghost", null, "sm")',
    `body = $open == false ? null : List([${card.steps.map(step => JSON.stringify(step)).join(', ')}], "number")`,
    ...overflowNote(dropped)
  ])
}

/**
 * The process, in order, with each stage's own explanation beside it. The
 * baseline reveals an explanation when a stage is clicked; this card shows them
 * all, because the explanation is the content a reader came for and a card whose
 * body is hidden until a click photographs as a row of chips.
 */
function flowLang(card: FlowCard, dropped = 0): string {
  const nodes = card.nodes.map((node, index) => ({ detail: card.details[index] ?? '', label: node }))

  return program([
    rootChildren(card.title, ['list'], dropped),
    ...heading(card.title),
    // A numbered timeline is the library's own shape for an ordered process with a
    // line under each stage, so the numbers and the stages cannot drift apart.
    'list = List(@Each(nodes, "n", ListItem(n.label, n.detail)), "number", true)',
    dataRows('nodes', nodes),
    ...overflowNote(dropped)
  ])
}

function chartLang(card: ChartCard, dropped = 0): string {
  const values = card.labels.map((label, index) => ({ label, Nilai: card.values[index] }))
  const unit = card.unit ? ` (${card.unit})` : ''

  return program([
    rootChildren(card.title, ['chart', 'table', 'source'], dropped),
    ...heading(card.title),
    'chart = Chart("bar", data, "label", ["Nilai"], null, false, 180)',
    `table = Table([${literal('Kategori')}, ${literal(`Nilai${unit}`)}], [${values
      .map(row => `[${JSON.stringify(row.label)}, ${JSON.stringify(`${row.Nilai}${card.unit ? ` ${card.unit}` : ''}`)}]`)
      .join(', ')}])`,
    card.source ? `source = Caption(${literal(`Sumber: ${card.source}`)})` : 'source = null',
    dataRows('data', values),
    ...overflowNote(dropped)
  ])
}

function mapLang(card: MapCard, dropped = 0): string {
  return program([
    rootChildren(card.title, ['map'], dropped),
    ...heading(card.title),
    `map = Map([${card.places.map((_, index) => `m${index}`).join(', ')}], false, null, 320)`,
    ...card.places.map(
      (place, index) =>
        `m${index} = MapMarker(${literal(place.label)}, ${place.lat}, ${place.lng}, null)`
    ),
    ...overflowNote(dropped)
  ])
}

function interviewLang(card: InterviewCard, dropped = 0): string {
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
    rootChildren(card.title, ['form'], dropped),
    ...names.map(name => `${name} = ""`),
    ...heading(card.title),
    `form = Col([${[...card.groups.map((_, index) => `g${index}`), 'submit'].join(', ')}], 3)`,
    ...groups,
    `submit = Button(${literal(card.submit)}, @ToAssistant(${message}), "solid", null, "sm", null, ${empty})`,
    ...overflowNote(dropped)
  ])
}

function quizLang(card: QuizCard, dropped = 0): string {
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
      card.questions.flatMap((_, index) => [`q${index}`, `r${index}`]),
      dropped
    ),
    ...card.questions.map((_, index) => `$q${index} = ""`),
    ...heading(card.title),
    ...questions.flatMap(entry => [entry.radio, entry.result]),
    ...overflowNote(dropped)
  ])
}

/** The program the library draws for this card. Null when the kind has no program yet. */
export function openUiLangForCard(card: OpenUiCard): string | null {
  const dropped = card.dropped ?? 0

  switch (card.kind) {
    case 'wizard':
      return wizardLang(card, dropped)
    case 'choice':
      return choiceLang(card, dropped)
    case 'status':
      return statusLang(card, dropped)
    case 'table':
      return tableLang(card, dropped)
    case 'compare':
      return compareLang(card, dropped)
    case 'form':
      return formLang(card, dropped)
    case 'trace':
      return traceLang(card, dropped)
    case 'flow':
      return flowLang(card, dropped)
    case 'chart':
      return chartLang(card, dropped)
    case 'map':
      return mapLang(card, dropped)
    case 'interview':
      return interviewLang(card, dropped)
    case 'quiz':
      return quizLang(card, dropped)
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
