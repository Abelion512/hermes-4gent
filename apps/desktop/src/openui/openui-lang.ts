/**
 * The OpenUI Lang a choice card becomes on the `openui` path.
 *
 * Pure on purpose: nothing here imports an OpenUI package, so the flag-off path
 * and this module's tests never pull the renderer into the graph. The output
 * follows the shape the library's own prompt examples document for a choosable
 * set (`@openuidev/react-ui` 0.20.6, genui-lib prompt examples):
 *
 *   root = Card([header, cards])
 *   header = CardHeader("Mau kopi apa?")
 *   cards = OptionCards("choice", "single", [o1, o2])
 *   o1 = OptionCard("Espresso", "Espresso")
 *   o2 = OptionCard("Latte", "Latte")
 *
 * Strings are JSON-escaped. react-lang 1.3.0's parser reads `\"`, `\\`, `\n`
 * and `\t` back as the characters they came from, so a label that carries a
 * quote, a backslash, a newline, braces, an `@`, a `|` or an emoji survives the
 * round trip instead of ending the statement.
 */

/** A choice needs two options to be a choice; the Aero card draws at most six. */
export const OPENUI_CHOICE_MIN = 2
export const OPENUI_CHOICE_MAX = 6

/** The field name the selection is stored under inside the generated program. */
const FIELD = 'choice'

export type OpenUiChoice = {
  /** The card's question. Empty when the model sent none. */
  title: string
  /** Labels, in the order the model sent them. Never empty, never a blank entry. */
  options: readonly string[]
  multiple: boolean
}

/**
 * Read the `::openui` attributes into the choice the program is built from.
 * Null means "not a choice": fewer than two labels, more than six, or the same
 * label twice. The caller shows the words as prose instead of a card, the way
 * the Aero baseline refuses an incomplete `::ui choice`.
 */
export function openUiChoiceFromAttrs(attrs: Readonly<Record<string, string>>): OpenUiChoice | null {
  if (typeof attrs.options !== 'string') {
    return null
  }

  const options = attrs.options
    .split('|')
    .map(option => option.trim())
    .filter(Boolean)

  if (options.length < OPENUI_CHOICE_MIN || options.length > OPENUI_CHOICE_MAX) {
    return null
  }
  if (new Set(options).size !== options.length) {
    return null
  }

  return {
    title: typeof attrs.title === 'string' ? attrs.title.trim() : '',
    options,
    multiple: attrs.multiple === 'true'
  }
}

/**
 * A Lang string literal. JSON escaping is exactly what the parser undoes, and
 * the two line separators JSON leaves raw are escaped here so a label can never
 * be read as a statement break.
 */
function literal(value: string): string {
  return JSON.stringify(value)
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
}

/**
 * One `OptionCard` per option, in the order given, plus the `Card` and
 * `CardHeader` the chat library roots a response in. The selection is stored
 * under the field name the `OptionCards` group declares.
 */
export function openUiLangForChoice(choice: OpenUiChoice): string {
  const refs = choice.options.map((_, index) => `o${index + 1}`)
  const type = choice.multiple ? 'multiple' : 'single'
  const lines = [`root = Card([${choice.title ? 'header, ' : ''}cards])`]

  if (choice.title) {
    lines.push(`header = CardHeader(${literal(choice.title)})`)
  }

  lines.push(`cards = OptionCards(${literal(FIELD)}, ${literal(type)}, [${refs.join(', ')}])`)

  for (const [index, option] of choice.options.entries()) {
    lines.push(`o${index + 1} = OptionCard(${literal(option)}, ${literal(option)})`)
  }

  return `${lines.join('\n')}\n`
}
