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
  const c = clamp(Number.isFinite(channel) ? channel : 0, 0, 255) / 255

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
  const alpha = clamp(Number.isFinite(top.a) ? top.a : 0, 0, 1)
  const topR = Number.isFinite(top.r) ? top.r : 0
  const topG = Number.isFinite(top.g) ? top.g : 0
  const topB = Number.isFinite(top.b) ? top.b : 0

  return {
    r: topR * alpha + bottom.r * (1 - alpha),
    g: topG * alpha + bottom.g * (1 - alpha),
    b: topB * alpha + bottom.b * (1 - alpha)
  }
}

interface Component {
  readonly value: number
  readonly percent: boolean
}

function component(raw: string): Component | null {
  if (raw === 'none') {
    return { value: 0, percent: false }
  }

  const match = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(%)?$/.exec(raw)
  if (!match) {
    return null
  }

  const value = Number(match[1])

  return Number.isFinite(value) ? { value, percent: match[2] !== undefined } : null
}

function channel255(raw: string): number | null {
  const parsed = component(raw)

  if (!parsed) {
    return null
  }

  return clamp(parsed.percent ? (parsed.value / 100) * 255 : parsed.value, 0, 255)
}

function alphaOf(raw: string | undefined): number | null {
  if (raw === undefined) {
    return 1
  }

  const parsed = component(raw)

  if (!parsed) {
    return null
  }

  return clamp(parsed.percent ? parsed.value / 100 : parsed.value, 0, 1)
}

function hueDegrees(raw: string): number | null {
  if (raw === 'none') {
    return 0
  }

  const match = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(deg|rad|grad|turn)?$/.exec(raw)
  if (!match) {
    return null
  }

  const value = Number(match[1])

  if (!Number.isFinite(value)) {
    return null
  }

  switch (match[2]) {
    case 'rad':
      return (value * 180) / Math.PI
    case 'grad':
      return value * 0.9
    case 'turn':
      return value * 360
    default:
      return value
  }
}

function tokensOf(body: string): string[] {
  return body.split(/[\s,/]+/).filter(part => part.length > 0)
}

function oklabToSrgb(l: number, a: number, b: number): Rgb {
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

/** sRGB channels from an `oklch()` value: the form Chrome reports a colour-mixed token in. */
function oklchToSrgb(l: number, c: number, hDeg: number): Rgb {
  const h = (hDeg * Math.PI) / 180

  return oklabToSrgb(l, c * Math.cos(h), c * Math.sin(h))
}

function hslToSrgb(hDeg: number, s: number, l: number): Rgb {
  const h = ((((hDeg % 360) + 360) % 360) / 360)
  const saturation = clamp(s, 0, 1)
  const lightness = clamp(l, 0, 1)

  if (saturation === 0) {
    return { r: lightness * 255, g: lightness * 255, b: lightness * 255 }
  }

  const q = lightness < 0.5 ? lightness * (1 + saturation) : lightness + saturation - lightness * saturation
  const p = 2 * lightness - q
  const channel = (offset: number): number => {
    let t = h + offset

    if (t < 0) {
      t += 1
    }
    if (t > 1) {
      t -= 1
    }
    if (t < 1 / 6) {
      return p + (q - p) * 6 * t
    }
    if (t < 1 / 2) {
      return q
    }
    if (t < 2 / 3) {
      return p + (q - p) * (2 / 3 - t) * 6
    }

    return p
  }

  return { r: channel(1 / 3) * 255, g: channel(0) * 255, b: channel(-1 / 3) * 255 }
}

/** One colour form: the whole-string pattern and the parser for the captured body. */
interface ColourForm {
  readonly pattern: RegExp
  readonly parse: (body: string) => Rgba | null
}

function splitColourParts(body: string, min: number, max: number): string[] | null {
  const parts = tokensOf(body)

  return parts.length < min || parts.length > max ? null : parts
}

function parseHex(digits: string): Rgba | null {
  const full = digits.length <= 4 ? [...digits].map(digit => digit + digit).join('') : digits

  return {
    r: parseInt(full.slice(0, 2), 16),
    g: parseInt(full.slice(2, 4), 16),
    b: parseInt(full.slice(4, 6), 16),
    a: full.length === 8 ? parseInt(full.slice(6, 8), 16) / 255 : 1
  }
}

function parseRgbBody(body: string): Rgba | null {
  const parts = splitColourParts(body, 3, 4)

  if (!parts) {
    return null
  }

  const r = channel255(parts[0])
  const g = channel255(parts[1])
  const b = channel255(parts[2])
  const a = alphaOf(parts[3])

  return r === null || g === null || b === null || a === null ? null : { r, g, b, a }
}

function srgbChannel(raw: string): number | null {
  const parsed = component(raw)

  return parsed ? clamp(parsed.percent ? parsed.value / 100 : parsed.value, 0, 1) * 255 : null
}

function parseSrgbBody(body: string): Rgba | null {
  const parts = splitColourParts(body, 3, 4)

  if (!parts) {
    return null
  }

  const r = srgbChannel(parts[0])
  const g = srgbChannel(parts[1])
  const b = srgbChannel(parts[2])
  const a = alphaOf(parts[3])

  return r === null || g === null || b === null || a === null ? null : { r, g, b, a }
}

function parseHslBody(body: string): Rgba | null {
  const parts = splitColourParts(body, 3, 4)

  if (!parts) {
    return null
  }

  const hue = hueDegrees(parts[0])
  const saturation = component(parts[1])
  const lightness = component(parts[2])
  const a = alphaOf(parts[3])

  if (hue === null || !saturation || !lightness || a === null) {
    return null
  }

  return { ...hslToSrgb(hue, saturation.value / 100, lightness.value / 100), a }
}

function parseOklchBody(body: string): Rgba | null {
  const parts = splitColourParts(body, 3, 4)

  if (!parts) {
    return null
  }

  const lightness = component(parts[0])
  const chroma = component(parts[1])
  const hue = hueDegrees(parts[2])
  const a = alphaOf(parts[3])

  if (!lightness || !chroma || hue === null || a === null) {
    return null
  }

  const l = lightness.percent ? lightness.value / 100 : lightness.value
  const c = Math.max(0, chroma.percent ? (chroma.value / 100) * 0.4 : chroma.value)

  return { ...oklchToSrgb(clamp(l, 0, 1), c, hue), a }
}

function parseOklabBody(body: string): Rgba | null {
  const parts = splitColourParts(body, 3, 4)

  if (!parts) {
    return null
  }

  const lightness = component(parts[0])
  const axisA = component(parts[1])
  const axisB = component(parts[2])
  const a = alphaOf(parts[3])

  if (!lightness || !axisA || !axisB || a === null) {
    return null
  }

  const l = clamp(lightness.percent ? lightness.value / 100 : lightness.value, 0, 1)
  const av = axisA.percent ? (axisA.value / 100) * 0.4 : axisA.value
  const bv = axisB.percent ? (axisB.value / 100) * 0.4 : axisB.value

  return { ...oklabToSrgb(l, av, bv), a }
}

/** Every colour form the computed-style tokens take, in the order they are tried. */
const COLOUR_FORMS: readonly ColourForm[] = [
  { pattern: /^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/, parse: parseHex },
  { pattern: /^rgba?\(([^)]+)\)$/, parse: parseRgbBody },
  { pattern: /^color\(\s*srgb\s+([^)]+)\)$/, parse: parseSrgbBody },
  { pattern: /^hsla?\(([^)]+)\)$/, parse: parseHslBody },
  { pattern: /^oklch\(([^)]+)\)$/, parse: parseOklchBody },
  { pattern: /^oklab\(([^)]+)\)$/, parse: parseOklabBody }
]

/**
 * The colours `getComputedStyle` hands over, in every form these tokens resolve to: `rgb()`/`rgba()`,
 * `#rgb`/`#rgba`/`#rrggbb`/`#rrggbbaa`, `hsl()`/`hsla()`, `color(srgb r g b / a)` (what a
 * colour-mixed token computes to), `oklch()` and `oklab()`. Anything else — a gradient, a
 * `currentColor`, a token the browser could not resolve — reads as null, and the caller then leaves
 * the bar alone instead of guessing.
 */
export function parseColour(value: string): Rgba | null {
  const text = value.trim().toLowerCase()

  if (text === 'transparent') {
    return { r: 0, g: 0, b: 0, a: 0 }
  }

  for (const form of COLOUR_FORMS) {
    const match = form.pattern.exec(text)

    if (match) {
      return form.parse(match[1])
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
  const factor = clamp(Number.isFinite(brightness) ? brightness : DIMMEST_BRIGHTNESS, 0, 1)
  const first = relativeLuminance(a) * factor
  const second = relativeLuminance(b) * factor
  const lighter = Math.max(first, second)
  const darker = Math.min(first, second)

  return (lighter + 0.05) / (darker + 0.05)
}

const normaliseOpacity = (value: number | undefined, fallback: number): number =>
  Number.isFinite(value) ? clamp(value as number, 0, 1) : fallback

const sameRgb = (a: Rgb, b: Rgb): boolean => a.r === b.r && a.g === b.g && a.b === b.b

const rgbKey = (colour: Rgb): string => `${colour.r},${colour.g},${colour.b}`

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
  /** Whether the plan clears the target everywhere. False when nothing was sampled or no option could. */
  readonly met: boolean
  /** How far the plan moves the bar's pixels: what "the smaller change" is measured in. */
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
  const brightness = Number.isFinite(request.brightness) ? clamp(request.brightness as number, 0, 1) : 1
  const opacity = normaliseOpacity(request.opacity, 1)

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
  const floor = Number.isFinite(target) ? target : CONTRAST_TARGET

  // The predicate is not monotone in alpha (a scrim can walk the backdrop into the ink), so the
  // search walks the range instead of bisecting: 1/200 steps is finer than an 8-bit display shows.
  // Step 0 is checked too: a request that already clears the floor needs no scrim at all.
  for (let step = 0; step <= 200; step += 1) {
    const alpha = step / 200

    if (worstRatio(request, request.ink, scrim, alpha) >= floor) {
      return alpha
    }
  }

  return null
}

/** The surface as painted at one opacity step, and what that costs against the resting bar. */
interface OpacityStep {
  readonly surface: ContrastRequest
  readonly opacity: number
  readonly before: readonly Rgb[]
  readonly opacityCost: number
}

function complementaryInks(ink: Rgb): Rgb[] {
  const inks: Rgb[] = [ink]

  for (const candidate of [WHITE, NEAR_BLACK]) {
    if (!inks.some(existing => sameRgb(existing, candidate))) {
      inks.push(candidate)
    }
  }

  return inks
}

function dedupeScrims(scrims: readonly Rgb[]): Rgb[] {
  const unique: Rgb[] = []
  const seen = new Set<string>()

  for (const scrim of scrims) {
    const key = rgbKey(scrim)

    if (!seen.has(key)) {
      seen.add(key)
      unique.push(scrim)
    }
  }

  return unique
}

function inkCandidate(
  request: ContrastRequest,
  step: OpacityStep,
  ink: Rgb,
  target: number
): ContrastPlan | null {
  const worst = worstRatio(step.surface, ink, null, 0)

  if (worst < target) {
    return null
  }

  const inkCost = meanDistance(
    request.backdrops.map(
      (art, index) =>
        [shown(request.ink, art, step.opacity), shown(ink, art, step.opacity)] as const
    )
  )

  return {
    kind: sameRgb(ink, request.ink) ? 'none' : 'ink',
    ink,
    scrim: null,
    alpha: 0,
    opacity: step.opacity,
    worst,
    met: true,
    cost: step.opacityCost + inkCost
  }
}

function scrimCandidate(
  request: ContrastRequest,
  step: OpacityStep,
  scrim: Rgb,
  target: number
): ContrastPlan | null {
  const alpha = scrimAlpha(step.surface, scrim, target)

  if (alpha === null) {
    return null
  }

  const scrimCost = meanDistance(
    request.backdrops.map(
      (art, index) =>
        [
          step.before[index],
          shown(painted(art, request.fill, scrim, alpha), art, step.opacity)
        ] as const
    )
  )

  return {
    kind: 'scrim',
    ink: request.ink,
    scrim,
    alpha,
    opacity: step.opacity,
    worst: worstRatio(step.surface, request.ink, scrim, alpha),
    met: true,
    cost: step.opacityCost + scrimCost
  }
}

function opacityStep(
  request: ContrastRequest,
  resting: number,
  opacity: number
): OpacityStep {
  const base = request.backdrops.map(art => painted(art, request.fill, null, 0))
  const opacityCost = meanDistance(
    request.backdrops.map(
      (art, index) => [shown(base[index], art, resting), shown(base[index], art, opacity)] as const
    )
  )
  const before = request.backdrops.map((art, index) => shown(base[index], art, opacity))

  return { surface: { ...request, opacity }, opacity, before, opacityCost }
}

function unattainablePlan(
  request: ContrastRequest,
  backdrops: readonly Rgb[],
  resting: number
): ContrastPlan {
  const best = [WHITE, NEAR_BLACK]
    .map(ink => ({ ink, worst: worstRatio({ ...request, opacity: resting }, ink, null, 0) }))
    .sort((a, b) => b.worst - a.worst)[0]

  return {
    kind: 'ink',
    ink: best.ink,
    scrim: null,
    alpha: 0,
    opacity: resting,
    worst: best.worst,
    met: false,
    cost: meanDistance(
      backdrops.map(
        art => [shown(request.ink, art, resting), shown(best.ink, art, resting)] as const
      )
    )
  }
}

function cheapest(candidates: readonly ContrastPlan[]): ContrastPlan {
  let chosen = candidates[0]

  for (const candidate of candidates.slice(1)) {
    if (candidate.cost < chosen.cost) {
      chosen = candidate
    }
  }

  return chosen
}

function unchangedPlan(request: ContrastRequest, resting: number): ContrastPlan {
  const backdrops = request.backdrops

  return {
    kind: 'none',
    ink: request.ink,
    scrim: null,
    alpha: 0,
    opacity: resting,
    worst: backdrops.length === 0 ? 0 : worstRatio({ ...request, opacity: resting }, request.ink, null, 0),
    met: backdrops.length > 0,
    cost: 0
  }
}

/** The target the request asks for, falling back to the WCAG floor on a non-positive value. */
function targetOf(request: ContrastRequest): number {
  const raw = request.target ?? CONTRAST_TARGET

  return Number.isFinite(raw) && raw > 0 ? raw : CONTRAST_TARGET
}

/**
 * The smallest change that clears the target: no change at all when the bar already reads, the
 * ink switch when that moves fewer pixels, the scrim otherwise. A plan that cannot clear the target
 * says so (`met: false`) rather than pretending: the caller reports it, the bar does not lie.
 */
export function planContrast(request: ContrastRequest): ContrastPlan {
  const target = targetOf(request)
  const resting = normaliseOpacity(request.opacity, 1)
  const unchanged = unchangedPlan(request, resting)

  if (request.backdrops.length === 0 || unchanged.worst >= target) {
    return unchanged
  }

  const candidates: ContrastPlan[] = []
  const inks = complementaryInks(request.ink)
  const scrims = dedupeScrims(request.scrims)

  // A surface that stays translucent cannot reach the floor over some backdrops at all: at 0.95 the
  // art still holds 5% of every pixel the bar paints, which caps the ratio. Painting it opaque is the
  // one change that removes the cap, so it is offered as a step of its own, and only used when the
  // smaller steps fall short.
  for (const opacity of resting < 1 ? [resting, 1] : [resting]) {
    const step = opacityStep(request, resting, opacity)

    for (const ink of inks) {
      const candidate = inkCandidate(request, step, ink, target)

      if (candidate) {
        candidates.push(candidate)
      }
    }

    for (const scrim of scrims) {
      const candidate = scrimCandidate(request, step, scrim, target)

      if (candidate) {
        candidates.push(candidate)
      }
    }
  }

  return candidates.length === 0 ? unattainablePlan(request, request.backdrops, resting) : cheapest(candidates)
}
