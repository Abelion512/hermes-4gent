/**
 * Appearance → UI mode.
 *
 * `default` answers in plain text. `visual` answers with an OpenUI Lang
 * program, drawn by the official renderer with the Intelligent UI library.
 *
 * Both modes share one transcript: the mode only decides how a message is
 * drawn, so switching it never rewrites history. Persisted like every other
 * appearance toggle, so it survives a reload and the next launch.
 */
import { atom } from 'nanostores'

import { persistString, storedString } from '@/lib/storage'

const KEY = 'hermes.desktop.ui-mode.v1'

export type UiMode = 'default' | 'visual'

function readStored(): UiMode {
  return typeof window !== 'undefined' && storedString(KEY) === 'visual' ? 'visual' : 'default'
}

export const $uiMode = atom<UiMode>(readStored())

export function setUiMode(mode: UiMode): void {
  $uiMode.set(mode)
}

/** For code outside React (the composer note): the mode as it stands now. */
export function uiModeIsVisual(): boolean {
  return $uiMode.get() === 'visual'
}

if (typeof window !== 'undefined') {
  $uiMode.listen(mode => persistString(KEY, mode))
}
