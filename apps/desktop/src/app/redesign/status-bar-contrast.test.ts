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
    expect(dimmedContrast(WHITE_INK, BRIGHT_ART[0], 0.2)).toBeLessThan(contrastRatio(WHITE_INK, BRIGHT_ART[0]))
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
      backdrops: [
        { r: 0, g: 0, b: 0 },
        { r: 255, g: 255, b: 255 }
      ],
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

const clamp = (value: number, low: number, high: number): number => (value < low ? low : value > high ? high : value)

const evaluated = (
  request: {
    backdrops: readonly { r: number; g: number; b: number }[]
    fill?: { r: number; g: number; b: number; a: number }
    brightness?: number
  },
  ink: { r: number; g: number; b: number },
  scrim: { r: number; g: number; b: number } | null,
  alpha: number,
  opacity: number
): number => {
  const brightness = Number.isFinite(request.brightness) ? clamp(request.brightness as number, 0, 1) : 1
  const surface = clamp(opacity, 0, 1)
  const blend = (colour: { r: number; g: number; b: number }, art: { r: number; g: number; b: number }) => ({
    r: colour.r * surface + art.r * (1 - surface),
    g: colour.g * surface + art.g * (1 - surface),
    b: colour.b * surface + art.b * (1 - surface)
  })

  return Math.min(
    ...request.backdrops.map(art => {
      const base = scrim ? over({ ...scrim, a: alpha }, art) : art
      const painted = request.fill ? over(request.fill, base) : base

      return dimmedContrast(blend(ink, art), blend(painted, art), brightness)
    })
  )
}

const mulberry32 = (seed: number): (() => number) => {
  let state = seed >>> 0

  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let value = Math.imul(state ^ (state >>> 15), 1 | state)
    value = value + Math.imul(value ^ (value >>> 7), 61 | value)

    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

const randomRgb = (rand: () => number) => ({
  r: Math.floor(rand() * 256),
  g: Math.floor(rand() * 256),
  b: Math.floor(rand() * 256)
})

const randomBackdrops = (rand: () => number, count: number) => Array.from({ length: count }, () => randomRgb(rand))

describe('stress: parsing never guesses or throws', () => {
  it('reads the additional colour forms the theme tokens can compute to', () => {
    expect(parseColour('#abc')).toEqual({ r: 0xaa, g: 0xbb, b: 0xcc, a: 1 })
    expect(parseColour('#abcd')).toEqual({ r: 0xaa, g: 0xbb, b: 0xcc, a: 0xdd / 255 })
    expect(parseColour('RGB(10 20 30 / 50%)')).toEqual({ r: 10, g: 20, b: 30, a: 0.5 })
    expect(parseColour('rgb(100% 0% 50%)')).toEqual({ r: 255, g: 0, b: 127.5, a: 1 })
    expect(parseColour('rgba(300, -20, 10, 2)')).toEqual({ r: 255, g: 0, b: 10, a: 1 })
    expect(parseColour('transparent')).toEqual({ r: 0, g: 0, b: 0, a: 0 })
    expect(parseColour('color(srgb 100% 0% 50% / 25%)')).toEqual({
      r: 255,
      g: 0,
      b: 127.5,
      a: 0.25
    })
    expect(parseColour('hsl(0 100% 50%)')).toEqual({ r: 255, g: 0, b: 0, a: 1 })
    expect(parseColour('hsl(120deg 100% 50% / 0.5)')).toEqual({ r: 0, g: 255, b: 0, a: 0.5 })

    const red = parseColour('oklch(0.627955 0.257683 29.2339)')

    expect(red).not.toBeNull()
    expect(red?.r).toBeCloseTo(255, 0)
    expect(red?.g).toBeCloseTo(0, 0)
    expect(red?.b).toBeCloseTo(0, 0)

    const turn = parseColour('oklch(50% 25% 0.5turn)')
    const degrees = parseColour('oklch(0.5 0.1 180deg)')
    const lab = parseColour('oklab(0.5 -0.1 0)')

    expect(turn).not.toBeNull()
    expect(turn?.r).toBeCloseTo(degrees?.r ?? Number.NaN, 4)
    expect(turn?.b).toBeCloseTo(degrees?.b ?? Number.NaN, 4)
    expect(lab).not.toBeNull()
  })

  it('reads malformed values as null instead of a colour', () => {
    for (const value of [
      '',
      ' ',
      'rgb(',
      'rgb(1, 2)',
      'rgb(1, 2, 3, 4, 5)',
      'rgba(1, 2, 3, nope)',
      'hsl(a, b, c)',
      'hsl(10 20)',
      'oklch(1 2)',
      'oklch(1 2 fx)',
      'color(srgb 1 2)',
      'color(display-p3 1 0 0)',
      '#12',
      '#gggggg',
      'red',
      'linear-gradient(transparent, black)'
    ]) {
      expect(parseColour(value)).toBeNull()
    }
  })

  it('survives a fuzz of malformed colour strings', () => {
    const rand = mulberry32(0x51a7e5)
    const alphabet = '0123456789abcdefrgbaoklchHSL%.,/() -+#degrtun '
    const seeds = [
      'rgb(23 23 26)',
      'color(srgb 0.1 0.2 0.3 / 0.5)',
      'oklch(0.5 0.1 120deg / 50%)',
      'hsl(120 50% 50%)',
      '#0d0d0e'
    ]

    for (let index = 0; index < 2000; index += 1) {
      const seed = seeds[index % seeds.length]
      const cut = Math.floor(rand() * (seed.length + 1))
      const noise = alphabet[Math.floor(rand() * alphabet.length)]
      const value =
        rand() < 0.5
          ? seed.slice(0, cut) + noise + seed.slice(cut)
          : seed.replace(/./g, () => alphabet[Math.floor(rand() * alphabet.length)])

      let parsed: ReturnType<typeof parseColour>

      try {
        parsed = parseColour(value)
      } catch (error) {
        throw new Error(`parseColour threw on ${JSON.stringify(value)}`, { cause: error })
      }

      if (parsed) {
        for (const channel of [parsed.r, parsed.g, parsed.b]) {
          expect(Number.isFinite(channel)).toBe(true)
          expect(channel).toBeGreaterThanOrEqual(0)
          expect(channel).toBeLessThanOrEqual(255)
        }
        expect(Number.isFinite(parsed.a)).toBe(true)
        expect(parsed.a).toBeGreaterThanOrEqual(0)
        expect(parsed.a).toBeLessThanOrEqual(1)
      }
    }
  })
})

describe('stress: colour maths invariants', () => {
  it('holds for a thousand random colour pairs', () => {
    const rand = mulberry32(0xc0ffee)

    for (let index = 0; index < 1000; index += 1) {
      const a = randomRgb(rand)
      const b = randomRgb(rand)
      const first = relativeLuminance(a)
      const second = relativeLuminance(b)
      const ratio = contrastRatio(a, b)

      expect(Number.isFinite(first)).toBe(true)
      expect(first).toBeGreaterThanOrEqual(0)
      expect(first).toBeLessThanOrEqual(1)
      expect(ratio).toBeCloseTo(contrastRatio(b, a), 9)
      expect(ratio).toBeGreaterThanOrEqual(1)
      expect(ratio).toBeLessThanOrEqual(21 + 1e-9)
      expect(ratio).toBeCloseTo((Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05), 9)

      // Lower brightness can only pull the ratio toward 1:1, never away from it.
      const dim = dimmedContrast(a, b, 0.2)
      const full = dimmedContrast(a, b, 1)

      expect(dim).toBeLessThanOrEqual(full + 1e-9)
      expect(dim).toBeGreaterThanOrEqual(1)
      expect(dimmedContrast(a, b, 0)).toBeCloseTo(1, 12)
      expect(Number.isFinite(dimmedContrast(a, b, Number.NaN))).toBe(true)
      expect(dimmedContrast(a, b, 5)).toBeCloseTo(full, 12)

      const alpha = rand()
      const blended = over({ ...a, a: alpha }, b)

      expect(blended.r).toBeGreaterThanOrEqual(0)
      expect(blended.r).toBeLessThanOrEqual(255)
      expect(over({ ...a, a: 0 }, b)).toEqual(b)
      expect(over({ ...a, a: 1 }, b)).toEqual(a)
    }
  })

  it('clamps non-finite channels instead of poisoning the luminance', () => {
    expect(relativeLuminance({ r: Number.NaN, g: Infinity, b: -50 })).toBeCloseTo(0, 12)
    expect(Number.isFinite(contrastRatio({ r: Number.NaN, g: 0, b: 0 }, { r: 255, g: 255, b: 255 }))).toBe(true)
  })
})

describe('stress: the plan keeps its promises over random inputs', () => {
  it('never lies about the ratio it will show, and never mutates the request', () => {
    const rand = mulberry32(0x7e57ab1e)

    for (let index = 0; index < 150; index += 1) {
      const request = {
        backdrops: randomBackdrops(rand, 1 + Math.floor(rand() * 12)),
        ink: randomRgb(rand),
        fill: rand() < 0.7 ? { ...randomRgb(rand), a: rand() } : undefined,
        opacity: rand() < 0.5 ? 1 : 0.5 + rand() * 0.5,
        scrims: Array.from({ length: Math.floor(rand() * 4) }, () => randomRgb(rand)),
        brightness: rand() < 0.5 ? 0.2 : 0.2 + rand() * 0.8,
        target: CONTRAST_TARGET
      }
      const snapshot = JSON.stringify(request)
      const plan = planContrast(request)

      expect(JSON.stringify(request)).toBe(snapshot)
      expect(plan.opacity).toBeGreaterThanOrEqual(0)
      expect(plan.opacity).toBeLessThanOrEqual(1)
      expect(plan.alpha).toBeGreaterThanOrEqual(0)
      expect(plan.alpha).toBeLessThanOrEqual(1)
      expect(Number.isFinite(plan.cost)).toBe(true)
      expect(plan.cost).toBeGreaterThanOrEqual(0)
      expect(plan.cost).toBeLessThanOrEqual(2)
      expect(Number.isFinite(plan.worst)).toBe(true)
      expect(plan.worst).toBeGreaterThanOrEqual(1)
      expect(plan.worst).toBeLessThanOrEqual(21 + 1e-9)
      expect(plan.worst).toBeCloseTo(evaluated(request, plan.ink, plan.scrim, plan.alpha, plan.opacity), 6)

      if (plan.met) {
        expect(plan.worst).toBeGreaterThanOrEqual(CONTRAST_TARGET - 1e-9)
      } else {
        expect(plan.alpha).toBe(0)
        expect(plan.scrim).toBeNull()
      }

      expect(plan.kind === 'scrim' ? plan.scrim !== null : plan.scrim === null).toBe(true)
      expect(planContrast(request)).toEqual(plan)
    }
  })

  it('is deterministic across duplicate backdrops and duplicate scrims', () => {
    const request = {
      backdrops: [
        { r: 12, g: 14, b: 20 },
        { r: 200, g: 205, b: 210 },
        { r: 12, g: 14, b: 20 }
      ],
      ink: { r: 240, g: 240, b: 245 },
      fill: { r: 255, g: 255, b: 255, a: 0.6 },
      scrims: [
        { r: 13, g: 13, b: 14 },
        { r: 13, g: 13, b: 14 },
        { r: 247, g: 249, b: 253 }
      ],
      opacity: 0.95,
      brightness: 0.2
    }
    const plan = planContrast(request)

    expect(plan.worst).toBeCloseTo(evaluated(request, plan.ink, plan.scrim, plan.alpha, plan.opacity), 6)
    expect(
      planContrast({ ...request, backdrops: [request.backdrops[0], request.backdrops[1], request.backdrops[0]] })
    ).toEqual(plan)
  })

  it('handles a 64-sample artwork with several scrims', () => {
    const rand = mulberry32(0x64)
    const backdrops = randomBackdrops(rand, 64)
    const request = {
      backdrops,
      ink: { r: 244, g: 244, b: 245 },
      fill: { r: 30, g: 32, b: 36, a: 0.55 },
      opacity: 0.95,
      scrims: [
        { r: 13, g: 13, b: 14 },
        { r: 247, g: 249, b: 253 },
        { r: 255, g: 255, b: 255 },
        { r: 0, g: 0, b: 0 }
      ],
      brightness: 0.2
    }
    const plan = planContrast(request)

    expect(Number.isFinite(plan.worst)).toBe(true)
    expect(plan.worst).toBeCloseTo(evaluated(request, plan.ink, plan.scrim, plan.alpha, plan.opacity), 6)

    if (plan.met) {
      expect(plan.worst).toBeGreaterThanOrEqual(CONTRAST_TARGET - 1e-9)
    }
  })

  it('normalises malformed numbers instead of returning NaN', () => {
    const base = { backdrops: BRIGHT_ART, ink: WHITE_INK, scrims: [{ r: 13, g: 13, b: 14 }] }

    for (const opacity of [Number.NaN, Infinity, -1, 2]) {
      const plan = planContrast({ ...base, opacity, brightness: 0.2 })

      expect(Number.isFinite(plan.worst)).toBe(true)
      expect(plan.opacity).toBeGreaterThanOrEqual(0)
      expect(plan.opacity).toBeLessThanOrEqual(1)
    }

    for (const brightness of [Number.NaN, Infinity, -1, 2]) {
      const plan = planContrast({ ...base, brightness })

      expect(Number.isFinite(plan.worst)).toBe(true)
      expect(plan.met === true || plan.met === false).toBe(true)
    }

    expect(planContrast({ ...base, target: Number.NaN })).toEqual(planContrast({ ...base, target: CONTRAST_TARGET }))
  })

  it('says nothing was sampled when there is no artwork behind the bar', () => {
    const plan = planContrast({ backdrops: [], ink: WHITE_INK, scrims: [{ r: 0, g: 0, b: 0 }] })

    expect(plan.kind).toBe('none')
    expect(plan.met).toBe(false)
    expect(plan.worst).toBe(0)
    expect(plan.alpha).toBe(0)
    expect(plan.cost).toBe(0)
  })
})

describe('stress: scrimAlpha returns the smallest opacity that clears the floor', () => {
  it('returns zero when the request already reads', () => {
    expect(
      scrimAlpha(
        { backdrops: DARK_ART, ink: WHITE_INK, scrims: [], brightness: 1 },
        { r: 13, g: 13, b: 14 },
        CONTRAST_TARGET
      )
    ).toBe(0)
  })

  it('is minimal and honest over random requests', () => {
    const rand = mulberry32(0x5c1a)

    for (let index = 0; index < 80; index += 1) {
      const request = {
        backdrops: randomBackdrops(rand, 1 + Math.floor(rand() * 6)),
        ink: randomRgb(rand),
        fill: rand() < 0.5 ? { ...randomRgb(rand), a: rand() } : undefined,
        opacity: rand() < 0.5 ? 1 : 0.85 + rand() * 0.15,
        scrims: [],
        brightness: rand() < 0.5 ? 0.2 : 1
      }
      const scrim = randomRgb(rand)
      const alpha = scrimAlpha(request, scrim, CONTRAST_TARGET)

      if (alpha === null) {
        expect(evaluated(request, request.ink, scrim, 1, request.opacity)).toBeLessThan(CONTRAST_TARGET)
        continue
      }

      expect(alpha).toBeGreaterThanOrEqual(0)
      expect(alpha).toBeLessThanOrEqual(1)
      expect(Math.round(alpha * 200) / 200).toBeCloseTo(alpha, 12)
      expect(evaluated(request, request.ink, scrim, alpha, request.opacity)).toBeGreaterThanOrEqual(
        CONTRAST_TARGET - 1e-9
      )

      if (alpha > 0) {
        expect(evaluated(request, request.ink, scrim, alpha - 0.005, request.opacity)).toBeLessThan(CONTRAST_TARGET)
      }
    }
  })
})
