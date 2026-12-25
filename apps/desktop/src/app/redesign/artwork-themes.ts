/**
 * Which themes may paint background artwork, and the measurement behind that answer.
 *
 * The artwork used to be Portal-only: both the Appearance row and "Make it yours" disabled the
 * picker whenever the active theme was not the default one, and the row's note told the reader to
 * switch to Portal. Nothing in the artwork layer needed that — `portal-artwork.css` keys on
 * `data-shell='portal'` and takes its ground and veil from the theme's own `--portal-skin-window`
 * / `--portal-surface-*`, so every theme in the redesign shell already paints it on its own canvas.
 *
 * What can genuinely block a theme is contrast: artwork behind text only holds its reading
 * threshold when the veil over it is strong enough for that theme's canvas. A theme that fails
 * that measurement belongs in `ARTWORK_BLOCKED_THEMES`, alone, with the reason next to it — never
 * the whole feature switched off for everyone.
 *
 * The numbers below are computed, not eyeballed. For every built-in palette: the conversation veil
 * is `--portal-surface-stage-veil-conversation` (`color.css`, non-Portal block) = the theme's own
 * background at 96% over the artwork, so the artwork contributes at most 4% of the pixels behind
 * text; the worst artwork ground is white (`--portal-artwork-ground-light`), which lightens that
 * composite the most. Text pairs are the ones the chat actually paints: `--portal-text-primary`
 * (`--ui-base`, the theme foreground) and `--portal-text-secondary` (the same colour at 70% over
 * the surface). Ratios are WCAG 2.1 relative luminance against the composited surface.
 *
 * Recompute with `node scripts/artwork-contrast.mjs` when a palette or a veil changes.
 */

export const ARTWORK_CONTRAST_MIN = 4.5

export interface ArtworkContrast {
  /** Built-in theme id (`themes/presets.ts`). */
  theme: string
  mode: 'light' | 'dark'
  /** `--portal-text-primary` against the conversation surface over artwork. */
  primary: number
  /** `--portal-text-secondary` (70%) against the same surface. */
  secondary: number
}

/**
 * Measured contrast per built-in theme, conversation surface, worst-case (white) artwork ground.
 * Sorted by theme id. `paper` is Paper Gray; `paper-warm` shares its dark palette. Classic is not in
 * the table: its palette is converted from the CLI skin's own colours, so it is measured once that
 * conversion is part of the script.
 */
export const ARTWORK_CONTRAST: readonly ArtworkContrast[] = [
  { theme: 'catppuccin', mode: 'light', primary: 7.1, secondary: 3.48 },
  { theme: 'catppuccin', mode: 'dark', primary: 10.15, secondary: 5.77 },
  { theme: 'nous-alt', mode: 'light', primary: 17.16, secondary: 6.48 },
  { theme: 'cyberpunk', mode: 'light', primary: 13.78, secondary: 7.11 },
  { theme: 'ember', mode: 'light', primary: 13.66, secondary: 7.16 },
  { theme: 'everforest', mode: 'light', primary: 5.19, secondary: 2.87 },
  { theme: 'everforest', mode: 'dark', primary: 6.53, secondary: 4.08 },
  { theme: 'github', mode: 'light', primary: 15.8, secondary: 5.86 },
  { theme: 'github', mode: 'dark', primary: 14.7, secondary: 7.74 },
  { theme: 'midnight', mode: 'light', primary: 13.3, secondary: 6.97 },
  { theme: 'mono', mode: 'light', primary: 14.81, secondary: 7.75 },
  { theme: 'noir', mode: 'light', primary: 17.04, secondary: 6.43 },
  { theme: 'noir', mode: 'dark', primary: 17.04, secondary: 8.68 },
  { theme: 'nous', mode: 'light', primary: 15.8, secondary: 5.86 },
  { theme: 'nous', mode: 'dark', primary: 14.7, secondary: 7.74 },
  { theme: 'paper', mode: 'light', primary: 8.49, secondary: 4.47 },
  { theme: 'paper', mode: 'dark', primary: 14.41, secondary: 7.69 },
  { theme: 'slate', mode: 'light', primary: 11.25, secondary: 6.13 },
  { theme: 'solarized', mode: 'light', primary: 15.33, secondary: 5.88 },
  { theme: 'solarized', mode: 'dark', primary: 4.24, secondary: 2.82 }
]

/**
 * Themes whose own canvas cannot carry the artwork veil: primary text drops under 4.5:1 once the
 * artwork is behind it.
 *
 * `solarized` dark is the only one. Its text is 4.75:1 on its own canvas and 4.24:1 over the 96%
 * veil, so the artwork is what costs it the threshold; its light palette measures 15.33:1 and is
 * only blocked because the gate is per theme, not per mode. Either a stronger scrim on that one
 * palette or a mode-aware gate lifts it — neither is in this change.
 *
 * Secondary text sits under 4.5:1 on several palettes before any artwork is painted (catppuccin
 * light 3.48, everforest light 2.87, everforest dark 4.08, paper light 4.47, solarized dark 2.82).
 * The artwork moves those by 0.4 at most, so it does not cause them: they are the palette's own
 * choice and are reported, not blocked.
 */
export const ARTWORK_BLOCKED_THEMES: ReadonlySet<string> = new Set<string>(['solarized'])


/** True when `themeName` may paint artwork: every theme today, minus the blocked ones. */
export const artworkAvailableOn = (themeName: string): boolean => !ARTWORK_BLOCKED_THEMES.has(themeName)
