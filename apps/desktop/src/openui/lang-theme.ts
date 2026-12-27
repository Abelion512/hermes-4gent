/**
 * The look of an OpenUI program inside Hermes.
 *
 * Colour, spacing, type and shadow all come from the published theme tokens of
 * `@openuidev/react-components`, set through its `ThemeProvider`. No component
 * is re-implemented and no global CSS is added: the library ships a token for
 * every part it draws, so the theme is a data change, not a fork.
 *
 * The look is monochrome, in the spirit of Apple's HIG: one near-black accent,
 * neutral badges that differ by shade rather than hue, a 2px-based spacing
 * scale, tighter headings, softer shadows and calmer corners.
 */
import { createTheme, swatch, withAlpha } from '@openuidev/react-components'

const FONT = '"Inter", sans-serif'

/** One shade of the neutral ramp the library ships (25 = white, 1000 = near black). Its keys are the
 *  library's own literals, so the parameter takes the type `swatch` itself declares. */
const n = (shade: Parameters<typeof swatch>[1]): string => swatch('neutral', shade)

/** A heading/body shorthand in the library's own `font:` format. */
const text = (weight: number, size: number, lineHeight: number, family = FONT): string =>
  `${weight} ${size}px/${lineHeight} ${family}`

/** Chart palettes: one ramp, so a chart reads as part of the same page. */
const chartPalettes = {
  defaultChartPalette: [n(900), n(700), n(500), n(300), n(200), n(100)],
  barChartPalette: [n(900), n(700), n(500), n(300), n(200), n(100)],
  lineChartPalette: [n(900), n(700), n(500), n(300), n(200), n(100)],
  areaChartPalette: [n(900), n(700), n(500), n(300), n(200), n(100)],
  pieChartPalette: [n(900), n(700), n(500), n(300), n(200), n(100)],
  radarChartPalette: [n(900), n(700), n(500), n(300), n(200), n(100)],
  radialChartPalette: [n(900), n(700), n(500), n(300), n(200), n(100)],
  horizontalBarChartPalette: [n(900), n(700), n(500), n(300), n(200), n(100)]
}

/** Light: black is the accent, everything else is the neutral ramp. */
export const langLightTheme = createTheme({
  ...chartPalettes,
  // Accent: near-black instead of the package's blue.
  borderAccent: n(1000),
  borderAccentEmphasis: n(900),
  borderAccentSelected: n(1000),
  borderDefault: n(200),
  borderInteractive: n(300),
  borderInteractiveEmphasis: n(400),
  borderInteractiveSelected: n(1000),
  interactiveAccentDefault: n(1000),
  interactiveAccentDisabled: n(300),
  interactiveAccentHover: n(800),
  interactiveAccentPressed: n(925),
  // Text that sits *on* the accent, plus the accent as text.
  textAccentPrimary: n(25),
  textAccentSecondary: withAlpha(n(25), 0.5),
  textAccentTertiary: withAlpha(n(25), 0.2),
  textBrand: n(1000),
  // Surfaces: `sunk` is what a filled or selected block sits on, so it has to
  // read against the page, not whisper at 2% of black.
  sunkLight: withAlpha(n(1000), 0.03),
  sunk: withAlpha(n(1000), 0.06),
  sunkDeep: withAlpha(n(1000), 0.1),
  // Badges: same ramp, told apart by weight, not colour.
  alertBackground: n(50),
  borderAlert: n(200),
  borderAlertEmphasis: n(300),
  borderInfo: n(200),
  borderInfoEmphasis: n(300),
  borderSuccess: n(200),
  borderSuccessEmphasis: n(300),
  infoBackground: n(100),
  pinkBackground: n(100),
  purpleBackground: n(100),
  successBackground: n(200),
  textAlertPrimary: n(700),
  textInfoPrimary: n(800),
  textPinkPrimary: n(800),
  textPurplePrimary: n(800),
  textSuccessPrimary: n(900),
  // Spacing: the reference app's tiers on one 4px scale (4/8/12/16/24), so
  // nested blocks breathe the same way they do there.
  space2xl: '24px',
  space2xs: '4px',
  space3xl: '24px',
  space3xs: '4px',
  spaceL: '16px',
  spaceM: '12px',
  spaceML: '16px',
  spaceS: '8px',
  spaceSM: '12px',
  spaceXl: '16px',
  spaceXs: '8px',
  // Corners: the reference app's ladder (6/10/12/14/20).
  radius2xl: '20px',
  radius2xs: '6px',
  radius3xl: '20px',
  radius3xs: '4px',
  radiusL: '12px',
  radiusM: '10px',
  radiusS: '8px',
  radiusXl: '14px',
  radiusXs: '6px',
  // Type: clearer hierarchy, tighter but still airy.
  fontBody: FONT,
  fontHeading: FONT,
  fontLabel: FONT,
  fontNumbers: FONT,
  letterSpacingNormal: '-0.01em',
  letterSpacingTight: '-0.02em',
  lineHeightBody: '1.55',
  lineHeightHeading: '1.2',
  lineHeightHeadingLarge: '1.12',
  textBodyDefault: text(400, 15, 1.55),
  textBodyDefaultHeavy: text(500, 15, 1.55),
  textBodyDefaultHeavyLetterSpacing: '-0.01em',
  textBodyDefaultLetterSpacing: '-0.01em',
  textBodyLg: text(400, 16, 1.5),
  textBodyLgHeavy: text(500, 16, 1.5),
  textBodyLgHeavyLetterSpacing: '-0.01em',
  textBodyLgLetterSpacing: '-0.01em',
  textBodySm: text(400, 13, 1.5),
  textBodySmHeavy: text(500, 13, 1.5),
  textBodySmHeavyLetterSpacing: '-0.005em',
  textBodySmLetterSpacing: '-0.005em',
  textBodyXs: text(400, 12, 1.45),
  textBodyXsHeavy: text(500, 12, 1.45),
  textBodyXsHeavyLetterSpacing: '0',
  textBodyXsLetterSpacing: '0',
  textHeadingLg: text(600, 26, 1.15),
  textHeadingLgLetterSpacing: '-0.022em',
  textHeadingMd: text(600, 21, 1.2),
  textHeadingMdLetterSpacing: '-0.02em',
  textHeadingSm: text(600, 18, 1.25),
  textHeadingSmLetterSpacing: '-0.015em',
  textHeadingXl: text(600, 30, 1.1),
  textHeadingXlLetterSpacing: '-0.025em',
  textHeadingXs: text(600, 16, 1.3),
  textHeadingXsLetterSpacing: '-0.012em',
  textLabelDefault: text(500, 13, 1.3),
  textLabelDefaultLetterSpacing: '-0.005em',
  textLabelSm: text(500, 12, 1.3),
  textLabelSmLetterSpacing: '0',
  textNumbersDefault: text(500, 15, 1.3),
  textNumbersDefaultLetterSpacing: '-0.01em',
  // Shadows: barely there.
  shadow2xl: '0 12px 28px -8px oklch(0 0 0 / 0.10)',
  shadow3xl: '0 20px 40px -12px oklch(0 0 0 / 0.12)',
  shadowL: '0 6px 14px -6px oklch(0 0 0 / 0.07)',
  shadowM: '0 2px 6px -2px oklch(0 0 0 / 0.06)',
  shadowS: '0 1px 2px -1px oklch(0 0 0 / 0.05)',
  shadowXl: '0 10px 22px -8px oklch(0 0 0 / 0.09)'
})

/** Dark: the same rules, with white as the accent and a light chart ramp. */
const darkChartPalettes = {
  defaultChartPalette: [n(25), n(200), n(300), n(400), n(500), n(600)],
  barChartPalette: [n(25), n(200), n(300), n(400), n(500), n(600)],
  lineChartPalette: [n(25), n(200), n(300), n(400), n(500), n(600)],
  areaChartPalette: [n(25), n(200), n(300), n(400), n(500), n(600)],
  pieChartPalette: [n(25), n(200), n(300), n(400), n(500), n(600)],
  radarChartPalette: [n(25), n(200), n(300), n(400), n(500), n(600)],
  radialChartPalette: [n(25), n(200), n(300), n(400), n(500), n(600)],
  horizontalBarChartPalette: [n(25), n(200), n(300), n(400), n(500), n(600)]
}

export const langDarkTheme = createTheme({
  ...darkChartPalettes,
  borderAccent: n(25),
  borderAccentEmphasis: n(100),
  borderAccentSelected: n(25),
  borderDefault: withAlpha(n(25), 0.12),
  borderInteractive: withAlpha(n(25), 0.2),
  borderInteractiveEmphasis: withAlpha(n(25), 0.3),
  borderInteractiveSelected: n(25),
  interactiveAccentDefault: n(25),
  interactiveAccentDisabled: n(800),
  interactiveAccentHover: n(200),
  interactiveAccentPressed: n(100),
  textAccentPrimary: n(1000),
  textAccentSecondary: withAlpha(n(1000), 0.5),
  textAccentTertiary: withAlpha(n(1000), 0.2),
  textBrand: n(25),
  sunkLight: withAlpha(n(25), 0.06),
  sunk: withAlpha(n(25), 0.1),
  sunkDeep: withAlpha(n(25), 0.16),
  alertBackground: withAlpha(n(25), 0.06),
  borderAlert: withAlpha(n(25), 0.12),
  borderAlertEmphasis: withAlpha(n(25), 0.2),
  borderInfo: withAlpha(n(25), 0.12),
  borderInfoEmphasis: withAlpha(n(25), 0.2),
  borderSuccess: withAlpha(n(25), 0.12),
  borderSuccessEmphasis: withAlpha(n(25), 0.2),
  infoBackground: withAlpha(n(25), 0.08),
  pinkBackground: withAlpha(n(25), 0.08),
  purpleBackground: withAlpha(n(25), 0.08),
  successBackground: withAlpha(n(25), 0.12),
  textAlertPrimary: n(200),
  textInfoPrimary: n(100),
  textPinkPrimary: n(100),
  textPurplePrimary: n(100),
  textSuccessPrimary: n(25)
})
