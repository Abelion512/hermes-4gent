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

function readArtwork(root: HTMLElement): ArtworkReading | null {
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
    ground: ground.colour
  }
}

/** What the bar is read against: the art, then the veil, then the chip's own fill over it. */
function backdropsFor(surface: Element, art: ArtworkReading, image: HTMLImageElement): Rgb[] | null {
  const rect = surface.getBoundingClientRect()
  const viewport = { width: window.innerWidth, height: window.innerHeight }
  const painted = artworkRect(art.geometry, viewport, art.unit, art.docked, art.shift)
  const box = sampleBox(rect, painted, { width: image.naturalWidth, height: image.naturalHeight })

  if (!box) {
    return []
  }

  const pixels = samplePixels(image, box, COLUMNS, ROWS)
  const chip = colourToken(surface as HTMLElement, '--portal-status-chip-fill')

  if (!pixels) {
    return null
  }

  return pixels.map(pixel => {
    const veiled = art.veil ? over({ ...art.veil, a: art.veilAlpha }, over({ ...pixel, a: 1 }, art.ground)) : pixel

    return chip ? over({ ...chip.colour, a: chip.alpha }, veiled) : veiled
  })
}

export function applyPlan(surface: HTMLElement, plan: ContrastPlan): void {
  surface.style.setProperty('--status-bar-ink', `rgb(${plan.ink.r} ${plan.ink.g} ${plan.ink.b})`)
  surface.style.setProperty('--status-bar-scrim', plan.scrim ? `rgb(${plan.scrim.r} ${plan.scrim.g} ${plan.scrim.b})` : 'transparent')
  surface.style.setProperty('--status-bar-scrim-alpha', String(plan.alpha))
  surface.dataset.statusBarContrast = plan.kind
  surface.dataset.statusBarContrastRatio = plan.worst.toFixed(2)
}

function clearPlan(surface: HTMLElement): void {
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
      const art = readArtwork(root)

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

        const backdrops = backdropsFor(surface, art, load)
        const ink = colourToken(surface, '--portal-text-primary')
        const scrims = [colourToken(surface, '--portal-surface-canvas'), { colour: { r: 255, g: 255, b: 255 }, alpha: 1 }, { colour: { r: 17, g: 17, b: 17 }, alpha: 1 }]

        if (!backdrops || backdrops.length === 0 || !ink) {
          clearPlan(surface)

          return
        }

        applyPlan(
          surface,
          planContrast({
            backdrops,
            ink: ink.colour,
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
