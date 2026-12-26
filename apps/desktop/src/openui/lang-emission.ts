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

/** What the model is told, once per turn, in `visual` mode: the generated
 *  prompt, unchanged. Its own rules already say the whole answer is the
 *  program, with any prose written as `Markdown`/`Text` inside it. */
export const OPENUI_LANG_EMISSION_NOTE = `\n\n${langSystemPrompt}`

export function openUiLangEmissionDraft(draft: ComposerDraft): ComposerDraft {
  if (!uiModeIsVisual() || !draft.text.trim() || draft.text.trimStart().startsWith('/')) {
    return draft
  }

  return { ...draft, text: draft.text + OPENUI_LANG_EMISSION_NOTE, userText: draft.userText ?? draft.text }
}

export const openUiLangEmissionContribution: Contribution = {
  id: 'composer.openui-lang-emission',
  area: COMPOSER_AREAS.middleware,
  source: 'core',
  when: uiModeIsVisual,
  data: { handler: openUiLangEmissionDraft } satisfies ComposerMiddleware
}
