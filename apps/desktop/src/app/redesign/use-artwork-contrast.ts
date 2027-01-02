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
  contrastRatio,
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
  veil: Rgb | null
  veilAlpha: number
  ground: Rgb
}

interface SurfaceReading extends ArtworkReading {
  rect: DOMRect
}

function numberVar(style: CSSStyleDeclaration, name: string): number {
  const value = parseFloat(style.getPropertyValue(name))

  return Number.isFinite(value) ? value : 0
}

/** Resolves a token to the colour the browser would paint, by letting it compute one on a probe. */
function colourToken(element: HTMLElement, token: string): { colour: Rgb; alpha: number } | null {
  const probe = document.createElement('span')
  probe.style.cssText = `position:absolute;opacity:0;pointer-events:none;background-color:var(${token})`
  element.appendChild(probe)

  const parsed = parseColour(getComputedStyle(probe).backgroundColor)
  probe.remove()

  return parsed ? { colour: parsed, alpha: parsed.a } : null
}

/** The bar's resting opacity: at 0.95 the artwork still shows through the chip and the ink. */
function restOpacity(surface: Element): number {
  const value = parseFloat(getComputedStyle(surface).getPropertyValue('--portal-status-bar-rest-opacity'))

  return Number.isFinite(value) && value > 0 ? value : 1
}

function readArtwork(root: HTMLElement, surface: Element): SurfaceReading | null {
  const style = getComputedStyle(root)
  const image = style.getPropertyValue('--artwork-image')
  const match = /url\((["']?)(.*?)\1\)/.exec(image)

  if (!match) {
    return null
  }

  // The CSS says `max(100vw / 1280, 100vh / 880)`; a computed custom property keeps that expression
  // as text, so the same number is taken from the window it is computed against.
  const unit = Math.max(window.innerWidth / FRAME_WIDTH, window.innerHeight / FRAME_HEIGHT)
  const geometry = {
    x: numberVar(style, '--artwork-x'),
    y: numberVar(style, '--artwork-y'),
    w: numberVar(style, '--artwork-w'),
    h: numberVar(style, '--artwork-h')
  }

  if (!Number.isFinite(unit) || unit <= 0 || geometry.w <= 0 || geometry.h <= 0) {
    return null
  }

  const veil = colourToken(root, '--artwork-veil')
  const ground = colourToken(root, '--portal-surface-canvas')

  if (!ground) {
    return null
  }

  return {
    geometry,
    unit,
    docked: numberVar(style, '--artwork-docked'),
    shift: numberVar(style, '--artwork-shift'),
    url: match[2],
    veil: veil?.colour ?? null,
    veilAlpha: veil?.alpha ?? 0,
    ground: ground.colour,
    rect: surface.getBoundingClientRect()
  }
}

/** The artwork behind the surface, as painted: the image pixel under its veil. */
function artworkBackdrops(art: ArtworkReading, image: HTMLImageElement): Rgb[] | null {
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
  surface.dataset.statusBarContrastRatio = plan.worst.toFixed(2)
}

function clearPlan(surface: HTMLElement): void {
  surface.style.removeProperty('opacity')
  surface.style.removeProperty('--status-bar-ink')
  surface.style.removeProperty('--status-bar-scrim')
  surface.style.removeProperty('--status-bar-scrim-alpha')
  delete surface.dataset.statusBarContrast
  delete surface.dataset.statusBarContrastRatio
}

/**
 * Keeps one surface adapted to the artwork behind it: on mount, when the artwork or theme changes,
 * and when the window resizes (the art is laid out in window coordinates).
 */
export function useArtworkContrast(ref: RefObject<HTMLElement | null>, enabled = true): void {
  useEffect(() => {
    const surface = ref.current

    if (!enabled || !surface) {
      return
    }

    let cancelled = false
    let image: HTMLImageElement | null = null

    const run = () => {
      const root = document.documentElement
      const art = readArtwork(root, surface)

      if (!art) {
        clearPlan(surface)

        return
      }

      const load = image?.src === art.url ? image : new Image()
      image = load

      const measure = () => {
        if (cancelled) {
          return
        }

        const backdrops = artworkBackdrops(art, load)
        const ink = colourToken(surface, '--portal-text-primary')
        const fill = colourToken(surface, '--portal-status-chip-fill')
        const scrims = [
          colourToken(surface, '--portal-surface-canvas'),
          { colour: { r: 255, g: 255, b: 255 }, alpha: 1 },
          // Black is the far end: at the bar's 0.95 opacity, a near-black scrim cannot reach the
          // floor over dark art, and the plan has to be able to say it tried the extreme.
          { colour: { r: 0, g: 0, b: 0 }, alpha: 1 }
        ]

        if (!backdrops || backdrops.length === 0 || !ink) {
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
            scrims: scrims.flatMap(candidate => (candidate ? [candidate.colour] : [])),
            // The floor is the dimmest display, so one plan holds at every brightness above it.
            brightness: DIMMEST_BRIGHTNESS
          })
        )
      }

      if (load.complete && load.naturalWidth > 0) {
        measure()
      } else {
        load.addEventListener('load', measure, { once: true })
        load.src = art.url
      }
    }

    run()

    const observer = new MutationObserver(run)
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-artwork-dark', 'data-artwork-light', 'data-custom-skin'] })
    window.addEventListener('resize', run)

    return () => {
      cancelled = true
      observer.disconnect()
      window.removeEventListener('resize', run)
    }
  }, [ref, enabled])
}

/** Exported for the test that pins the numbers the plan is chosen from. */
export const contrastOf = contrastRatio
