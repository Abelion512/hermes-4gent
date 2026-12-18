import { persistentAtom } from '@/lib/persisted'

/** How the transcript draws an answer's `::ui` cards. */
export type CardMode = 'default' | 'openui'

/**
 * `openui` draws the answer's cards; `default` leaves the directive as the text
 * the model wrote, which is exactly what a build without the core renderer
 * shows. One preference for every chat surface: the mode is about what a reader
 * wants to see, not about a particular conversation.
 *
 * A stored value outside the two reads as `openui`, so a hand-edited or stale
 * key can never leave the chat drawing nothing.
 */
export const $cardMode = persistentAtom<CardMode>('hermes.desktop.cardMode.v1', 'openui', {
  decode: raw => (raw === 'default' ? 'default' : 'openui'),
  encode: value => value
})
