import { describe, expect, it } from 'vitest'

import {
  CONTRAST_TARGET,
  contrastRatio,
  dimmedContrast,
  over,
  parseColour,
  planContrast,
  relativeLuminance,
  scrimAlpha
} from './status-bar-contrast'

const WHITE_INK = { r: 244, g: 244, b: 245 }
const DARK_ART = [
  { r: 20, g: 22, b: 26 },
  { r: 34, g: 36, b: 40 }
]
const BRIGHT_ART = [{ r: 200, g: 205, b: 210 }]
const INK_BLACK = { r: 17, g: 17, b: 17 }

describe('the contrast maths the bar plans with', () => {
  it('reads white on black as the 21:1 WCAG bounds', () => {
    expect(contrastRatio({ r: 255, g: 255, b: 255 }, { r: 0, g: 0, b: 0 })).toBeCloseTo(21, 6)
    expect(relativeLuminance({ r: 255, g: 255, b: 255 })).toBeCloseTo(1, 6)
    expect(relativeLuminance({ r: 0, g: 0, b: 0 })).toBeCloseTo(0, 6)
  })

  it('is symmetric and reads a colour against itself as 1:1', () => {
    const a = { r: 13, g: 13, b: 14 }
    const b = { r: 244, g: 244, b: 245 }

    expect(contrastRatio(a, b)).toBeCloseTo(contrastRatio(b, a), 9)
    expect(contrastRatio(a, a)).toBeCloseTo(1, 9)
  })

  it('pulls a dimmed pair toward 1:1, which is why the plan is computed at 20% brightness', () => {
    // A display at 20% emits a fifth of the light; WCAG's +0.05 floor does not scale with it.
    expect(dimmedContrast({ r: 255, g: 255, b: 255 }, { r: 0, g: 0, b: 0 }, 0.2)).toBeCloseTo(5, 6)
    expect(dimmedContrast(WHITE_INK, BRIGHT_ART[0], 0.2)).toBeLessThan(
      contrastRatio(WHITE_INK, BRIGHT_ART[0])
    )
  })

  it('composites a translucent chip over the art the way the browser does', () => {
    expect(over({ r: 255, g: 255, b: 255, a: 0.5 }, { r: 0, g: 0, b: 0 })).toEqual({
      r: 127.5,
      g: 127.5,
      b: 127.5
    })
  })

  it('reads the colours getComputedStyle hands over', () => {
    expect(parseColour('rgb(23 23 26)')).toEqual({ r: 23, g: 23, b: 26, a: 1 })
    expect(parseColour('rgba(1, 2, 3, 0.4)')).toEqual({ r: 1, g: 2, b: 3, a: 0.4 })
    expect(parseColour('#0d0d0e')).toEqual({ r: 13, g: 13, b: 14, a: 1 })
    expect(parseColour('color-mix(in srgb, white 5%, black)')).toBeNull()
  })

  it('reads the forms a colour-mixed token actually computes to', () => {
    // Chrome reports a `color-mix()` result as `color(srgb …)`, and an oklch token as `oklch(…)`:
    // both were dead ends that left the bar unadapted.
    const mixed = parseColour('color(srgb 0.95 0.95 0.96)')

    expect(mixed).not.toBeNull()
    expect(mixed?.r).toBeCloseTo(242.25, 4)
    expect(mixed?.g).toBeCloseTo(242.25, 4)
    expect(mixed?.b).toBeCloseTo(244.8, 4)
    expect(mixed?.a).toBe(1)

    const translucent = parseColour('color(srgb 0.1 0.1 0.12 / 0.6)')

    expect(translucent?.r).toBeCloseTo(25.5, 4)
    expect(translucent?.b).toBeCloseTo(30.6, 4)
    expect(translucent?.a).toBe(0.6)

    const dark = parseColour('oklch(0.269 0 0)')

    expect(dark).not.toBeNull()
    expect(relativeLuminance(dark as { r: number; g: number; b: number })).toBeLessThan(0.02)
  })
})

describe('the plan the bar follows', () => {
  it('leaves the bar alone when it already reads', () => {
    const plan = planContrast({ backdrops: DARK_ART, ink: WHITE_INK, scrims: [], brightness: 1 })

    expect(plan.kind).toBe('none')
    expect(plan.alpha).toBe(0)
    expect(plan.cost).toBe(0)
    expect(plan.worst).toBeGreaterThanOrEqual(CONTRAST_TARGET)
  })

  it('keeps the 4.5:1 floor on dark art at 20% brightness', () => {
    const plan = planContrast({
      backdrops: DARK_ART,
      ink: WHITE_INK,
      scrims: [{ r: 13, g: 13, b: 14 }],
      brightness: 0.2
    })

    expect(plan.met).toBe(true)
    expect(plan.worst).toBeGreaterThanOrEqual(CONTRAST_TARGET)
    expect(plan.kind).toBe('ink')
    expect(plan.ink).toEqual({ r: 255, g: 255, b: 255 })
  })

  it('scrims a bright artwork instead of washing the readout out', () => {
    const plan = planContrast({
      backdrops: BRIGHT_ART,
      ink: WHITE_INK,
      scrims: [{ r: 13, g: 13, b: 14 }],
      brightness: 0.2
    })

    expect(plan.kind).toBe('scrim')
    expect(plan.alpha).toBeCloseTo(0.97, 2)
    expect(plan.met).toBe(true)
    expect(plan.worst).toBeGreaterThanOrEqual(CONTRAST_TARGET)
  })

  it('counts the art that shows through a bar that is not fully opaque', () => {
    // The light-mode bar: near-black ink on a white 60% chip over a dark artwork at 20%. The chip is
    // 60% white, not a white card, so even a fully opaque bar leaves the art under its own alpha in
    // the pixel and the plan has to paint a scrim. At the bar's resting 0.95 the art also comes
    // through the surface itself, and the plan pays for that on top.
    const request = {
      backdrops: [{ r: 6, g: 10, b: 40 }],
      ink: INK_BLACK,
      fill: { r: 255, g: 255, b: 255, a: 0.6 },
      scrims: [{ r: 247, g: 249, b: 253 }],
      brightness: 0.2
    }

    const opaque = planContrast({ ...request, opacity: 1 })
    const translucent = planContrast({ ...request, opacity: 0.95 })

    expect(opaque.kind).toBe('scrim')
    expect(opaque.met).toBe(true)
    expect(translucent.met).toBe(true)
    expect(translucent.worst).toBeGreaterThanOrEqual(CONTRAST_TARGET)
    // The resting opacity is not free: the plan has to spend more to reach the same floor.
    expect(translucent.cost).toBeGreaterThan(opaque.cost)
  })

  it('paints the surface opaque when staying translucent caps the ratio', () => {
    // The bar rests at 0.95, so 5% of the art sits in every pixel it paints, ink included. Over a
    // dark artwork in light mode that cap keeps the ratio under 4.5:1 whatever the scrim does; the
    // plan's last step is to stop being translucent, and it takes it only when it has to.
    const plan = planContrast({
      backdrops: [{ r: 6, g: 10, b: 40 }],
      ink: INK_BLACK,
      fill: { r: 255, g: 255, b: 255, a: 0.6 },
      scrims: [{ r: 247, g: 249, b: 253 }],
      opacity: 0.95,
      brightness: 0.2
    })

    expect(plan.opacity).toBe(1)
    expect(plan.met).toBe(true)
    expect(plan.worst).toBeGreaterThanOrEqual(CONTRAST_TARGET)
  })

  it('says so when nothing can clear the floor, rather than pretending', () => {
    const plan = planContrast({
      backdrops: [{ r: 0, g: 0, b: 0 }, { r: 255, g: 255, b: 255 }],
      ink: WHITE_INK,
      scrims: [],
      brightness: 1
    })

    expect(plan.met).toBe(false)
    expect(plan.ink).toEqual(INK_BLACK)
  })

  it('solves the smallest scrim opacity, and gives up when none reaches the target', () => {
    const request = { backdrops: BRIGHT_ART, ink: WHITE_INK, scrims: [], brightness: 0.2 }

    expect(scrimAlpha(request, { r: 13, g: 13, b: 14 }, CONTRAST_TARGET)).toBeCloseTo(0.97, 2)
    expect(scrimAlpha(request, { r: 255, g: 255, b: 255 }, CONTRAST_TARGET)).toBeNull()
  })
})
