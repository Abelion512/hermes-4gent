/**
 * The choice data a directive's attributes carry, read the same way for both
 * directive names.
 *
 * Pure on purpose: nothing here imports an OpenUI package, so the flag-off path
 * and this module's tests never pull a renderer into the graph. The program
 * itself is written by `intelligentUiLangForChoice` (`intelligent-ui-surface.tsx`),
 * in the library's own vocabulary; this module only decides whether the
 * attributes describe a choice at all.
 */

/** A choice needs two options to be a choice; the card draws at most six. */
export const OPENUI_CHOICE_MIN = 2
export const OPENUI_CHOICE_MAX = 6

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
 * label twice. The caller shows the words as prose instead of a card, preserving
 * an incomplete `::openui` as readable text.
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
