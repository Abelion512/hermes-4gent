/**
 * The Intelligent UI emission note.
 *
 * A plain send reaches the model as the user's own words: `prompt.submit`
 * carries `text`, plus `api_text` when the composer's middleware chain added
 * context meant for the agent alone. The model is never told the surface
 * exists, so it answers in prose and no card is drawn even with the door open.
 *
 * This module adds that one instruction, and only on a page opened with
 * `?openui=1`. It rides the composer middleware chain, so the transcript keeps
 * the words the user typed and the model receives the instruction after them.
 */
import { COMPOSER_AREAS, type ComposerDraft, type ComposerMiddleware } from '@/app/chat/composer/contrib'
import type { Contribution } from '@/contrib/types'

import { openuiEnabled } from './openui-surface'

/** What the model is told, once per turn, while the surface is on. */
export const OPENUI_EMISSION_NOTE =
  '\n\n[Intelligent UI] The Intelligent UI surface is on for this page. When your answer is a choice the reader picks from (two to six options), answer with a card on its own line instead of prose:\n' +
  '::intelligentui{title="..." options="Satu|Dua|Tiga"}\n' +
  'Use it only when the options are the answer; otherwise answer normally.'

/**
 * The draft with the note appended for the model. `userText` stays the words the
 * user typed, so the chat shows and stores those and the note rides `api_text`
 * alone. A command (a leading `/`) is left exactly as it is: its own parser owns
 * that text, and an appended note would land inside it.
 */
export function openUiEmissionDraft(draft: ComposerDraft): ComposerDraft {
  if (!openuiEnabled() || !draft.text.trim() || draft.text.trimStart().startsWith('/')) {
    return draft
  }

  return { ...draft, text: draft.text + OPENUI_EMISSION_NOTE, userText: draft.userText ?? draft.text }
}

/** The core's middleware contribution: registered with the OpenUI directives, so the note exists
 *  only where the door is open, and it composes with every other note in the chain. */
export const openUiEmissionContribution: Contribution = {
  id: 'composer.openui-emission',
  area: COMPOSER_AREAS.middleware,
  source: 'core',
  when: openuiEnabled,
  data: { handler: openUiEmissionDraft } satisfies ComposerMiddleware
}
