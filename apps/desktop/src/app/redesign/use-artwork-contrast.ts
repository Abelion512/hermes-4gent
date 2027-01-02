/**
 * Reads the artwork behind a surface, decides the smallest adaptation, and writes it onto that
 * surface as custom properties. The surface's own CSS reads them (portal-status-bar.css); nothing
 * here touches a theme token, the artwork plate or any other component.
 *
 * Every input comes from the live computed style, so a theme switch, a skin or a new artwork needs
 * no code here: the sampler re-reads the same numbers the CSS paints with. Where the platform cannot
 * sample (no canvas, no image, a test), the properties are cleared and the surface keeps exactly the
 * colours it has today.
 */

import { type RefObject, useEffect } from 'react'

import { artworkRect, sampleBox, samplePixels } from './status-bar-artwork'
import {
  type ContrastPlan,
  DIMMEST_BRIGHTNESS,
  over,
  parseColour,
  planContrast,
  type Rgb
} from './status-bar-contrast'

const COLUMNS = 16
const ROWS = 4

/** Figma's frame, the numbers portal-artwork.css lays the art out against. */
const FRAME_WIDTH = 1280
const FRAME_HEIGHT = 880

/** The artwork is a CSS background layer, so its numbers are read off the root's computed style. */
interface ArtworkReading {
  geometry: { x: number; y: number; w: number; h: number }
  unit: number
  docked: number
  shift: number
  url: string
  ground: Rgb
}

interface SurfaceReading extends ArtworkReading {
  rect: DOMRect
}

function numberVar(style: CSSStyleDeclaration, name: string, fallback: number | null = null): number | null {
  const value = parseFloat(style.getPropertyValue(name))

  return Number.isFinite(value) ? value : fallback
}

/** Resolves a token to the colour the browser would paint, by letting it compute one on a probe. */
function colourToken(element: HTMLElement, token: string): { colour: Rgb; alpha: number } | null {
  const probe = document.createElement('span')
  probe.setAttribute('aria-hidden', 'true')
  probe.style.cssText = `position:absolute;visibility:hidden;pointer-events:none;width:0;height:0;background-color:var(${token})`

  try {
    element.appendChild(probe)
    const parsed = parseColour(getComputedStyle(probe).backgroundColor)

    return parsed ? { colour: parsed, alpha: parsed.a } : null
  } finally {
    probe.remove()
  }
}

/** The bar's resting opacity: at 0.95 the artwork still shows through the chip and the ink. */
function restOpacity(surface: Element): number {
  const value = parseFloat(getComputedStyle(surface).getPropertyValue('--portal-status-bar-rest-opacity'))

  if (!Number.isFinite(value) || value <= 0) {
    return 1
  }

  return Math.min(value, 1)
}

function readArtwork(root: HTMLElement, surface: Element): SurfaceReading | null {
  const style = getComputedStyle(root)
  const image = style.getPropertyValue('--artwork-image')
  const match = /url\((["']?)(.*?)\1\)/.exec(image)
  const url = match?.[2]?.trim()

  if (!url) {
    return null
  }

  // The CSS says `max(100vw / 1280, 100vh / 880)`; a computed custom property keeps that expression
  // as text, so the same number is taken from the window it is computed against.
  const unit = Math.max(window.innerWidth / FRAME_WIDTH, window.innerHeight / FRAME_HEIGHT)
  const x = numberVar(style, '--artwork-x')
  const y = numberVar(style, '--artwork-y')
  const w = numberVar(style, '--artwork-w')
  const h = numberVar(style, '--artwork-h')

  if (
    !Number.isFinite(unit) ||
    unit <= 0 ||
    x === null ||
    y === null ||
    w === null ||
    h === null ||
    w <= 0 ||
    h <= 0
  ) {
    return null
  }

  const ground = colourToken(root, '--portal-surface-canvas')

  if (!ground || ground.alpha <= 0) {
    return null
  }

  return {
    geometry: { x, y, w, h },
    unit,
    docked: numberVar(style, '--artwork-docked', 0) ?? 0,
    shift: numberVar(style, '--artwork-shift', 0) ?? 0,
    url,
    ground: ground.colour,
    rect: surface.getBoundingClientRect()
  }
}

/** The artwork behind the surface, as the screen paints it under the surface's box. */
function artworkBackdrops(art: SurfaceReading, image: HTMLImageElement): Rgb[] | null {
  const rect = art.rect
  const viewport = { width: window.innerWidth, height: window.innerHeight }
  const painted = artworkRect(art.geometry, viewport, art.unit, art.docked, art.shift)
  const box = sampleBox(rect, painted, { width: image.naturalWidth, height: image.naturalHeight })

  if (!box) {
    return []
  }

  const pixels = samplePixels(image, box, COLUMNS, ROWS)

  if (!pixels) {
    return null
  }

  // The bar is fixed to the window, above the stage painter that lays the veil over the art inside
  // the workspace: what reaches the bar is the picture itself, on the shell's ground. Leaving the
  // veil out can only under-read the backdrop, which adapts the bar harder than needed, never less.
  return pixels.map(pixel => over({ ...pixel, a: 1 }, art.ground))
}

export function applyPlan(surface: HTMLElement, plan: ContrastPlan): void {
  surface.style.setProperty('--status-bar-ink', `rgb(${plan.ink.r} ${plan.ink.g} ${plan.ink.b})`)
  surface.style.setProperty('--status-bar-scrim', plan.scrim ? `rgb(${plan.scrim.r} ${plan.scrim.g} ${plan.scrim.b})` : 'transparent')
  surface.style.setProperty('--status-bar-scrim-alpha', String(plan.alpha))

  // The resting opacity is the bar's own (it wakes on hover); pinning it is the last step, taken only
  // when the bar cannot reach the floor while the art still shows through it. Once it is opaque the
  // hover wake has nothing left to add, so the inline value is safe.
  if (plan.opacity >= 1) {
    surface.style.opacity = '1'
  } else {
    surface.style.removeProperty('opacity')
  }

  surface.dataset.statusBarContrast = plan.kind
  surface.dataset.statusBarContrastRatio = Number.isFinite(plan.worst) ? plan.worst.toFixed(2) : '0.00'
}

function clearPlan(surface: HTMLElement): void {
  surface.style.removeProperty('opacity')
  surface.style.removeProperty('--status-bar-ink')
  surface.style.removeProperty('--status-bar-scrim')
  surface.style.removeProperty('--status-bar-scrim-alpha')
  delete surface.dataset.statusBarContrast
  delete surface.dataset.statusBarContrastRatio
}

/** Root attributes that can change the artwork, the theme or the bar's position on the window. */
const OBSERVED_ROOT_ATTRIBUTES = [
  'class',
  'style',
  'data-artwork-dark',
  'data-artwork-light',
  'data-custom-skin',
  'data-portal-accent',
  'data-butterbar',
  'data-developer-rail',
  'data-sessions-docked'
]

const WHITE_SCRIM = { colour: { r: 255, g: 255, b: 255 }, alpha: 1 }
// Black is the far end: at the bar's 0.95 opacity, a near-black scrim cannot reach the floor over
// dark art, and the plan has to be able to say it tried the extreme.
const BLACK_SCRIM = { colour: { r: 0, g: 0, b: 0 }, alpha: 1 }

/**
 * Keeps one surface adapted to the artwork behind it: on mount, when the artwork or theme changes,
 * and when the window resizes (the art is laid out in window coordinates).
 */
export function useArtworkContrast(ref: RefObject<HTMLElement | null>, enabled = true): void {
  useEffect(() => {
    if (!enabled || !ref.current) {
      return
    }

    const surface = ref.current

    let cancelled = false
    let frame = 0
    let image: HTMLImageElement | null = null
    let imageUrl: string | null = null
    let imageReady = false
    let imageFailed = false

    const raf = (callback: () => void): number =>
      typeof requestAnimationFrame === 'function' ? requestAnimationFrame(callback) : window.setTimeout(callback, 16)
    const cancelRaf = (handle: number): void => {
      if (typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(handle)
      } else {
        window.clearTimeout(handle)
      }
    }

    function schedule(): void {
      if (cancelled || frame) {
        return
      }

      frame = raf(() => {
        frame = 0

        if (!cancelled) {
          run()
        }
      })
    }

    function loadImage(url: string): HTMLImageElement {
      let resolved = url

      try {
        resolved = new URL(url, document.baseURI).href
      } catch {
        // A non-URL token (a test stub): compared as written.
      }

      if (image && imageUrl === resolved) {
        return image
      }

      imageUrl = resolved
      imageReady = false
      imageFailed = false
      const next = new Image()
      image = next

      next.addEventListener(
        'load',
        () => {
          if (cancelled || image !== next) {
            return
          }

          imageReady = next.naturalWidth > 0 && next.naturalHeight > 0
          imageFailed = !imageReady
          schedule()
        },
        { once: true }
      )
      next.addEventListener(
        'error',
        () => {
          if (cancelled || image !== next) {
            return
          }

          imageFailed = true
          schedule()
        },
        { once: true }
      )
      next.src = resolved

      return next
    }

    function run(): void {
      const root = document.documentElement
      const art = readArtwork(root, surface)

      if (!art) {
        clearPlan(surface)

        return
      }

      const source = loadImage(art.url)

      if (!imageReady) {
        if (source.complete && source.naturalWidth > 0 && source.naturalHeight > 0) {
          imageReady = true
        } else {
          if (source.complete && source.naturalWidth === 0 && source.naturalHeight === 0) {
            imageFailed = true
          }

          // While the new artwork loads, never leave the previous artwork's plan painted: the CSS
          // defaults are the honest answer until there is a sample to plan from.
          clearPlan(surface)

          return
        }
      }

      if (imageFailed) {
        clearPlan(surface)

        return
      }

      const backdrops = artworkBackdrops(art, source)
      const ink = colourToken(surface, '--portal-text-primary')
      const fill = colourToken(surface, '--portal-status-chip-fill')
      const scrims = [colourToken(surface, '--portal-surface-canvas'), WHITE_SCRIM, BLACK_SCRIM]

      if (!backdrops || backdrops.length === 0 || !ink || ink.alpha <= 0) {
        clearPlan(surface)

        return
      }

      applyPlan(
        surface,
        planContrast({
          backdrops,
          ink: ink.colour,
          fill: fill ? { ...fill.colour, a: fill.alpha } : undefined,
          opacity: restOpacity(surface),
          scrims: scrims.flatMap(candidate => (candidate && candidate.alpha > 0 ? [candidate.colour] : [])),
          // The floor is the dimmest display, so one plan holds at every brightness above it.
          brightness: DIMMEST_BRIGHTNESS
        })
      )
    }

    run()

    const observer = new MutationObserver(schedule)
    observer.observe(document.documentElement, { attributes: true, attributeFilter: OBSERVED_ROOT_ATTRIBUTES })
    window.addEventListener('resize', schedule)

    return () => {
      cancelled = true
      if (frame) {
        cancelRaf(frame)
      }
      observer.disconnect()
      window.removeEventListener('resize', schedule)
      clearPlan(surface)
    }
  }, [ref, enabled])
}
