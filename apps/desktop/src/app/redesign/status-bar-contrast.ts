/**
 * The status bar's contrast maths, and the plan it follows over the artwork behind it.
 *
 * The bar sits over the launch artwork, and the art decides what the bar is read against: a dark
 * picture under a dark chip leaves the readout at 11px below 4.5:1 (portal-status-bar.css says the
 * same where the chips take primary ink). Sampling the theme alone cannot see that — the theme is
 * the same on every artwork — so the bar samples the picture under it and adapts to what it finds.
 *
 * Two adaptations, and the smaller change wins:
 *
 *   * a local scrim behind the bar, at the smallest opacity that clears the target;
 *   * a switch of the bar's own ink, to the theme's light or dark ink.
 *
 * Everything here is pure: the caller passes the colours it sampled and the colours the theme
 * resolved to, and gets back the plan. The DOM work lives in use-artwork-contrast.ts.
 */

export interface Rgb {
  readonly r: number
  readonly g: number
  readonly b: number
}

export interface Rgba extends Rgb {
  readonly a: number
}

/** WCAG 2.2 AA for body text, and the floor the bar holds at every artwork, mode and brightness. */
export const CONTRAST_TARGET = 4.5

/** How much a candidate adaptation is allowed to move a pixel before it counts as a bigger change. */
const RGB_SPAN = 441.673

export const WHITE: Rgb = { r: 255, g: 255, b: 255 }
export const NEAR_BLACK: Rgb = { r: 17, g: 17, b: 17 }

const clamp = (value: number, low: number, high: number): number =>
  value < low ? low : value > high ? high : value

/** The sRGB transfer function's inverse, per WCAG 2.2 relative luminance. */
export function channelToLinear(channel: number): number {
  const c = clamp(channel, 0, 255) / 255

  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

export function relativeLuminance(colour: Rgb): number {
  return (
    0.2126 * channelToLinear(colour.r) +
    0.7152 * channelToLinear(colour.g) +
    0.0722 * channelToLinear(colour.b)
  )
}

export function contrastRatio(a: Rgb, b: Rgb): number {
  const first = relativeLuminance(a)
  const second = relativeLuminance(b)
  const lighter = Math.max(first, second)
  const darker = Math.min(first, second)

  return (lighter + 0.05) / (darker + 0.05)
}

/** Source-over compositing, the same rule the browser applies to a translucent chip over the art. */
export function over(top: Rgba, bottom: Rgb): Rgb {
  const alpha = clamp(top.a, 0, 1)

  return {
    r: top.r * alpha + bottom.r * (1 - alpha),
    g: top.g * alpha + bottom.g * (1 - alpha),
    b: top.b * alpha + bottom.b * (1 - alpha)
  }
}

/** sRGB channels from an `oklch()` value: the form Chrome reports a colour-mixed token in. */
function oklchToSrgb(l: number, c: number, hDeg: number): Rgb {
  const h = (hDeg * Math.PI) / 180
  const a = c * Math.cos(h)
  const b = c * Math.sin(h)

  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3

  const linear = [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_
  ]

  const encoded = linear.map(channel => {
    const value = channel <= 0.0031308 ? 12.92 * channel : 1.055 * channel ** (1 / 2.4) - 0.055

    return clamp(value, 0, 1) * 255
  })

  return { r: encoded[0], g: encoded[1], b: encoded[2] }
}

/**
 * The colours `getComputedStyle` hands over, in every form these tokens resolve to: `rgb()`/`rgba()`,
 * `#rrggbb`, `color(srgb r g b / a)` (what a colour-mixed token computes to) and `oklch()`. Anything
 * else — a gradient, a `currentColor`, a token the browser could not resolve — reads as null, and the
 * caller then leaves the bar alone instead of guessing.
 */
export function parseColour(value: string): Rgba | null {
  const text = value.trim().toLowerCase()

  const hex = /^#([0-9a-f]{6})([0-9a-f]{2})?$/.exec(text)
  if (hex) {
    const digits = hex[1]

    return {
      r: parseInt(digits.slice(0, 2), 16),
      g: parseInt(digits.slice(2, 4), 16),
      b: parseInt(digits.slice(4, 6), 16),
      a: hex[2] ? parseInt(hex[2], 16) / 255 : 1
    }
  }

  const rgb = /^rgba?\(([^)]+)\)$/.exec(text)
  if (rgb) {
    const parts = rgb[1]
      .split(/[\s,/]+/)
      .filter(part => part.length > 0)
      .map(part => (part.endsWith('%') ? (parseFloat(part) / 100) * 255 : parseFloat(part)))

    if (parts.length < 3 || parts.some(Number.isNaN)) {
      return null
    }

    const alpha = parts.length > 3 ? parts[3] : 1

    return { r: parts[0], g: parts[1], b: parts[2], a: alpha > 1 ? alpha / 255 : alpha }
  }

  const srgb = /^color\(\s*srgb\s+([^)]+)\)$/.exec(text)
  if (srgb) {
    const parts = srgb[1]
      .split(/[\s/]+/)
      .filter(part => part.length > 0)
      .map(part => (part.endsWith('%') ? parseFloat(part) / 100 : parseFloat(part)))

    if (parts.length < 3 || parts.slice(0, 3).some(Number.isNaN)) {
      return null
    }

    return {
      r: clamp(parts[0], 0, 1) * 255,
      g: clamp(parts[1], 0, 1) * 255,
      b: clamp(parts[2], 0, 1) * 255,
      a: parts.length > 3 && !Number.isNaN(parts[3]) ? clamp(parts[3], 0, 1) : 1
    }
  }

  const oklch = /^oklch\(([^)]+)\)$/.exec(text)
  if (oklch) {
    const parts = oklch[1]
      .split(/[\s/]+/)
      .filter(part => part.length > 0)
      .map(part => (part.endsWith('%') ? parseFloat(part) / 100 : parseFloat(part)))

    if (parts.length < 3 || parts.slice(0, 3).some(Number.isNaN)) {
      return null
    }

    return {
      ...oklchToSrgb(parts[0], parts[1], parts[2]),
      a: parts.length > 3 && !Number.isNaN(parts[3]) ? clamp(parts[3], 0, 1) : 1
    }
  }

  return null
}

/** The dimmest display the bar has to stay readable on: 20% brightness (the brief's floor). */
export const DIMMEST_BRIGHTNESS = 0.2

/**
 * Contrast as a dimmed display shows it. A display at `brightness` emits that fraction of the light,
 * so both luminances scale by it; WCAG's fixed +0.05 floor is what then pulls the ratio toward 1:1.
 * That is why a bar that clears the target at full brightness can still fall under it at 20%, and
 * why the plan is computed on the dimmed pair: the same plan then holds at every brightness above it.
 */
export function dimmedContrast(a: Rgb, b: Rgb, brightness = DIMMEST_BRIGHTNESS): number {
  const factor = clamp(brightness, 0, 1)
  const first = relativeLuminance(a) * factor
  const second = relativeLuminance(b) * factor
  const lighter = Math.max(first, second)
  const darker = Math.min(first, second)

  return (lighter + 0.05) / (darker + 0.05)
}

export interface ContrastRequest {
  /** The artwork behind the bar, as painted (after its veil): what the bar sits on. */
  readonly backdrops: readonly Rgb[]
  /** The ink the bar draws with today. */
  readonly ink: Rgb
  /** The chip's own fill, painted over the backdrop. Omitted when the surface paints nothing. */
  readonly fill?: Rgba
  /** The surface's resting opacity: at 0.95 the art still shows through the whole bar. */
  readonly opacity?: number
  /** Scrim colours the surface may use: the app's own surfaces. */
  readonly scrims: readonly Rgb[]
  readonly target?: number
  /** The dimmest display the plan has to hold on; 1 plans for a full-brightness display only. */
  readonly brightness?: number
}

export interface ContrastPlan {
  /** Which adaptation the plan asks for. `none` leaves the bar exactly as it is. */
  readonly kind: 'none' | 'ink' | 'scrim'
  readonly ink: Rgb
  readonly scrim: Rgb | null
  readonly alpha: number
  /** The opacity the surface has to paint at for this plan: the smallest that clears the target. */
  readonly opacity: number
  /** The worst contrast ratio over the sampled backdrops after the plan. */
  readonly worst: number
  /** Whether the plan clears the target everywhere. False only when no option could. */
  readonly met: boolean
  /** How far the plan moves the bar's pixels, 0..1: what "the smaller change" is measured in. */
  readonly cost: number
}

/** What the surface paints at `scrim`/`alpha` over the art, before its own opacity. */
function painted(art: Rgb, fill: Rgba | undefined, scrim: Rgb | null, alpha: number): Rgb {
  const base = scrim ? over({ ...scrim, a: alpha }, art) : art

  return fill ? over(fill, base) : base
}

/**
 * A surface that is not fully opaque shows the art through everything it paints, ink included: at
 * 0.95 both the chip and its text are 5% art. Ignoring that read the bar as more contrasty than it
 * is, which is how a light-mode bar at 4.49:1 passed a model that called it 4.63:1.
 */
function shown(colour: Rgb, art: Rgb, opacity: number): Rgb {
  const alpha = clamp(opacity, 0, 1)

  return {
    r: colour.r * alpha + art.r * (1 - alpha),
    g: colour.g * alpha + art.g * (1 - alpha),
    b: colour.b * alpha + art.b * (1 - alpha)
  }
}

const worstRatio = (request: ContrastRequest, ink: Rgb, scrim: Rgb | null, alpha: number): number => {
  const brightness = request.brightness ?? 1
  const opacity = request.opacity ?? 1

  return request.backdrops.reduce(
    (worst, art) =>
      Math.min(
        worst,
        dimmedContrast(
          shown(ink, art, opacity),
          shown(painted(art, request.fill, scrim, alpha), art, opacity),
          brightness
        )
      ),
    Infinity
  )
}

const meanDistance = (pairs: readonly (readonly [Rgb, Rgb])[]): number =>
  pairs.length === 0
    ? 0
    : pairs.reduce((total, [before, after]) => {
        const dr = before.r - after.r
        const dg = before.g - after.g
        const db = before.b - after.b

        return total + Math.sqrt(dr * dr + dg * dg + db * db) / RGB_SPAN
      }, 0) / pairs.length

/** The smallest opacity at which `scrim` over every backdrop clears the target for `ink`. */
export function scrimAlpha(request: ContrastRequest, scrim: Rgb, target: number): number | null {
  // The predicate is not monotone in alpha (a scrim can walk the backdrop into the ink), so the
  // search walks the range instead of bisecting: 1/200 steps is finer than an 8-bit display shows.
  for (let step = 1; step <= 200; step += 1) {
    const alpha = step / 200

    if (worstRatio(request, request.ink, scrim, alpha) >= target) {
      return alpha
    }
  }

  return null
}

/**
 * The smallest change that clears the target: no change at all when the bar already reads, the
 * ink switch when that moves fewer pixels, the scrim otherwise. A plan that cannot clear the target
 * says so (`met: false`) rather than pretending: the caller reports it, the bar does not lie.
 */
export function planContrast(request: ContrastRequest): ContrastPlan {
  const target = request.target ?? CONTRAST_TARGET
  const resting = request.opacity ?? 1
  const unchanged: ContrastPlan = {
    kind: 'none',
    ink: request.ink,
    scrim: null,
    alpha: 0,
    opacity: resting,
    worst: worstRatio(request, request.ink, null, 0),
    met: true,
    cost: 0
  }

  if (request.backdrops.length === 0 || unchanged.worst >= target) {
    return unchanged
  }

  const candidates: ContrastPlan[] = []

  // A surface that stays translucent cannot reach the floor over some backdrops at all: at 0.95 the
  // art still holds 5% of every pixel the bar paints, which caps the ratio. Painting it opaque is the
  // one change that removes the cap, so it is offered as a step of its own, and only used when the
  // smaller steps fall short.
  for (const opacity of resting < 1 ? [resting, 1] : [resting]) {
    const surface = { ...request, opacity }
    const before = request.backdrops.map(art =>
      shown(painted(art, request.fill, null, 0), art, opacity)
    )
    const opacityCost = meanDistance(
      request.backdrops.map(art => [shown(painted(art, request.fill, null, 0), art, resting), shown(painted(art, request.fill, null, 0), art, opacity)] as const)
    )

    for (const ink of [request.ink, WHITE, NEAR_BLACK]) {
      const worst = worstRatio(surface, ink, null, 0)

      if (worst >= target) {
        candidates.push({
          kind: ink === request.ink ? 'none' : 'ink',
          ink,
          scrim: null,
          alpha: 0,
          opacity,
          worst,
          met: true,
          cost:
            opacityCost +
            meanDistance(
              request.backdrops.map(art => [shown(request.ink, art, opacity), shown(ink, art, opacity)] as const)
            )
        })
      }
    }

    for (const scrim of request.scrims) {
      const alpha = scrimAlpha(surface, scrim, target)

      if (alpha === null) {
        continue
      }

      candidates.push({
        kind: 'scrim',
        ink: request.ink,
        scrim,
        alpha,
        opacity,
        worst: worstRatio(surface, request.ink, scrim, alpha),
        met: true,
        cost:
          opacityCost +
          meanDistance(
            request.backdrops.map(
              art =>
                [
                  before[request.backdrops.indexOf(art)],
                  shown(painted(art, request.fill, scrim, alpha), art, opacity)
                ] as const
            )
          )
      })
    }
  }

  if (candidates.length === 0) {
    // Nothing cleared the target: hand back the least-bad option and say it did not.
    const best = [WHITE, NEAR_BLACK]
      .map(ink => ({ ink, worst: worstRatio(request, ink, null, 0) }))
      .sort((a, b) => b.worst - a.worst)[0]

    return {
      kind: 'ink',
      ink: best.ink,
      scrim: null,
      alpha: 0,
      opacity: resting,
      worst: best.worst,
      met: false,
      cost: meanDistance(request.backdrops.map(art => [shown(request.ink, art, resting), shown(best.ink, art, resting)] as const))
    }
  }

  return candidates.sort((a, b) => a.cost - b.cost)[0]
}
