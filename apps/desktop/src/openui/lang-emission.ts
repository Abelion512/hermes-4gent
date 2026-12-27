/**
 * The OpenUI Lang emission note.
 *
 * While Appearance is set to `visual`, the model is told once per turn how to
 * answer: with an OpenUI Lang program built from the published Intelligent UI
 * library. The text it receives is the prompt the official generator produced
 * from that library (`lang-system-prompt.ts`, written by
 * `scripts/gen-openui-prompt.mjs`), not a prompt written by hand here.
 *
 * The note rides the composer middleware chain, so the transcript keeps the
 * words the user typed and only the model sees the instruction.
 */
import { COMPOSER_AREAS, type ComposerDraft, type ComposerMiddleware } from '@/app/chat/composer/contrib'
import type { Contribution } from '@/contrib/types'
import { uiModeIsVisual } from '@/store/ui-mode'

import { langSystemPrompt } from './lang-system-prompt'

/** The app's own platform guidance teaches a widget or chart living in the chat
 *  as an HTML file behind a `::preview` directive, and that recipe is concrete
 *  enough that a model follows it over a prompt which only says to answer in
 *  openui-lang. The mode decides, so the note says which one wins. It rides a
 *  visual send only; a default send never sees it. */
export const OPENUI_LANG_PLATFORM_WIDGET_OVERRIDE =
  'Ignore the app guidance that builds a widget or chart living in the chat as an HTML file behind a `::preview` ' +
  'directive: in this mode it does not apply. Do not write an HTML file, do not open anything in the preview pane, ' +
  'and do not emit `::preview`. A widget, a chart or an interactive card is an openui-lang program like every ' +
  'other answer, drawn with the components below.\n\n'

/** What the model is told, once per turn, in `visual` mode: the platform
 *  override above, then the generated prompt, unchanged. Its own rules already
 *  say the whole answer is the program, with any prose written as
 *  `Markdown`/`Text` inside it. */
export const OPENUI_LANG_EMISSION_NOTE = `\n\n${OPENUI_LANG_PLATFORM_WIDGET_OVERRIDE}${langSystemPrompt}`

/** The mirror note a `default` send carries instead: that renderer draws plain
 *  text and has no surface for a program, so the model is told plainly not to
 *  write one. A send carries exactly one of the two notes. */
export const OPENUI_LANG_SUPPRESSION_NOTE =
  '\n\nAnswer in plain Markdown text. Do not answer with an openui-lang program: no `root =` line, no ' +
  'openui-lang statements, and no ```openui fence. This conversation is in default mode, whose renderer ' +
  'draws plain text only, so a program would arrive as an empty answer.'

export function openUiLangEmissionDraft(draft: ComposerDraft): ComposerDraft {
  if (!draft.text.trim() || draft.text.trimStart().startsWith('/')) {
    return draft
  }

  const note = uiModeIsVisual() ? OPENUI_LANG_EMISSION_NOTE : OPENUI_LANG_SUPPRESSION_NOTE

  return { ...draft, text: draft.text + note, userText: draft.userText ?? draft.text }
}

export const openUiLangEmissionContribution: Contribution = {
  id: 'composer.openui-lang-emission',
  area: COMPOSER_AREAS.middleware,
  source: 'core',
  when: () => true,
  data: { handler: openUiLangEmissionDraft } satisfies ComposerMiddleware
}
