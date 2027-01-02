/**
 * A choice card the reader can answer in place.
 *
 * Two shapes, and the difference is only how the selection is held:
 *
 *  - single: `$pick` holds one value, a row is selected when `$pick == value`,
 *    and pressing it writes the value with `@Set`.
 *  - multiple: `$picks` holds a list, a row is selected when `@Includes($picks,
 *    value)`, and pressing it writes `@Set($picks, @Toggle($picks, value))`.
 *
 * Sending is `@ToAssistant`, so the answer comes back into the same chat that
 * owns the card; the surface submits it through the owning session's composer.
 *
 * The sent state lives on the same card, never as a second bubble: the card
 * carries a status caption bound to a state string, empty until something sets
 * it. Whether one press can both send and set that string depends on the
 * renderer allowing more than one action per control, which is not established
 * yet — `submitAction` is kept separate for exactly that reason.
 */

export type ChoiceOption = { label: string; value: string }

export type ChoiceCardInput = {
  /** One line under the options, empty when the card has nothing to add. */
  hint?: string
  /** `single` keeps one answer; `multiple` keeps a list. */
  mode: 'multiple' | 'single'
  options: ChoiceOption[]
  submitLabel: string
  title: string
}

const quote = (text: string): string => JSON.stringify(text)

/** The words sent back when the reader submits, as a Lang expression. */
export function submitMessageExpression(mode: 'multiple' | 'single'): string {
  return mode === 'single' ? '"Pilihan: " + $pick' : '"Pilihan: " + $picks'
}

/** The press action for one option, in the mode's own selection model. */
export function optionAction(mode: 'multiple' | 'single', value: string): string {
  return mode === 'single' ? `@Set($pick, ${quote(value)})` : `@Set($picks, @Toggle($picks, ${quote(value)}))`
}

/** The selected test for one option, in the mode's own selection model. */
export function optionSelected(mode: 'multiple' | 'single', value: string): string {
  return mode === 'single' ? `$pick == ${quote(value)}` : `@Includes($picks, ${quote(value)})`
}

export function choiceCardProgram(input: ChoiceCardInput): string | null {
  const options = input.options.filter(option => option.value.trim() && option.label.trim())

  if (!input.title.trim() || options.length === 0) {
    return null
  }

  const state = input.mode === 'single' ? '$pick = ""' : '$picks = []'
  const rows = options.map((option, index) => {
    const name = `opt${index}`

    // The Row sits inside a Col: a Pressable whose direct child is Row loses its
    // selected wash, ring and check badge in the library's stylesheet.
    return `${name} = Pressable([Col([Row([Text(${quote(option.label)})], 2)])], ${optionAction(
      input.mode,
      option.value
    )}, ${optionSelected(input.mode, option.value)}, 3, null, "md")`
  })

  const names = options.map((_, index) => `opt${index}`).join(', ')
  const hint = input.hint?.trim() ? `hint = Caption(${quote(input.hint.trim())})` : ''
  const body = hint ? `[title, hint, ${names}, send, status]` : `[title, ${names}, send, status]`

  return [
    state,
    '$status = ""',
    `title = Title(${quote(input.title.trim())}, "md")`,
    hint,
    ...rows,
    `send = Button(${quote(input.submitLabel.trim() || 'Kirim')}, @ToAssistant(${submitMessageExpression(input.mode)}))`,
    'status = Caption($status)',
    `root = Col(${body}, 3)`
  ]
    .filter(Boolean)
    .join('\n')
}
