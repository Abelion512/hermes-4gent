import { persistentAtom } from '@/lib/persisted'

/** How strongly the artwork paints behind the shell: 1 is the design's own strength. */
export const ARTWORK_OPACITY_DEFAULT = 1

/** The range the Appearance slider offers: faint enough to read chat over, never fully off. */
export const ARTWORK_OPACITY_MIN = 0.15

const clamp = (value: number) =>
  Number.isFinite(value) ? Math.min(1, Math.max(ARTWORK_OPACITY_MIN, value)) : ARTWORK_OPACITY_DEFAULT

/**
 * The artwork's strength, as a fraction. One preference for every theme: the artwork is a backdrop
 * a reader tunes for legibility, not part of a palette. Turning the artwork off is the existing
 * toggle's job, so this never reaches 0.
 */
export const $artworkOpacity = persistentAtom<number>('hermes.desktop.artworkOpacity.v1', ARTWORK_OPACITY_DEFAULT, {
  decode: raw => clamp(Number.parseFloat(raw)),
  encode: value => String(clamp(value))
})

/** The one way the UI writes it: a value outside the range lands on the nearest end. */
export function setArtworkOpacity(value: number) {
  $artworkOpacity.set(clamp(value))
}
