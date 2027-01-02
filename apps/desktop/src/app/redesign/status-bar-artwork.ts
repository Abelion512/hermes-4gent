/**
 * Where the launch artwork is painted, and what it shows behind a surface.
 *
 * portal-artwork.css paints the art as a background layer: one image, positioned and scaled from
 * `--artwork-x/y/w/h` and `--artwork-unit`, with the frame's centre on the window's (1280×880
 * Figma frame, one frame pixel to one window pixel there). This module repeats that geometry in
 * numbers so the status bar can ask what is behind it, and reads the pixels through a canvas.
 */

import type { Rgb } from './status-bar-contrast'

export interface ArtworkGeometry {
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
}

export interface Size {
  readonly width: number
  readonly height: number
}

export interface Rect {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
}

/** Figma's frame, in the CSS's own numbers: the art is laid out against it, centred on the window. */
const FRAME_HALF_WIDTH = 635
const FRAME_HALF_HEIGHT = 435

export function artworkRect(art: ArtworkGeometry, viewport: Size, unit: number, docked: number, shift: number): Rect {
  return {
    left: viewport.width / 2 + (art.x + shift * docked - FRAME_HALF_WIDTH) * unit,
    top: viewport.height / 2 + (art.y - FRAME_HALF_HEIGHT) * unit,
    width: art.w * unit,
    height: art.h * unit
  }
}

/** The part of the image a surface covers, in image pixels, or null when the surface misses the art. */
export function sampleBox(surface: Rect, art: Rect, image: Size): Rect | null {
  const left = Math.max(surface.left, art.left)
  const top = Math.max(surface.top, art.top)
  const right = Math.min(surface.left + surface.width, art.left + art.width)
  const bottom = Math.min(surface.top + surface.height, art.top + art.height)

  if (right <= left || bottom <= top || art.width <= 0 || art.height <= 0) {
    return null
  }

  const scaleX = image.width / art.width
  const scaleY = image.height / art.height

  return {
    left: (left - art.left) * scaleX,
    top: (top - art.top) * scaleY,
    width: (right - left) * scaleX,
    height: (bottom - top) * scaleY
  }
}

/**
 * The image's colours under `box`, as a small grid: a bar is read against a band, not a pixel, and a
 * band's worst corner is what decides the contrast. Returns null where no 2D context is available
 * (a test, a locked-down renderer), and the caller then leaves the bar alone.
 */
export function samplePixels(
  image: CanvasImageSource,
  source: Rect,
  columns: number,
  rows: number
): Rgb[] | null {
  if (typeof document === 'undefined' || source.width <= 0 || source.height <= 0) {
    return null
  }

  const canvas = document.createElement('canvas')
  canvas.width = columns
  canvas.height = rows

  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) {
    return null
  }

  context.drawImage(image, source.left, source.top, source.width, source.height, 0, 0, columns, rows)

  const { data } = context.getImageData(0, 0, columns, rows)
  const pixels: Rgb[] = []

  for (let index = 0; index < data.length; index += 4) {
    pixels.push({ r: data[index], g: data[index + 1], b: data[index + 2] })
  }

  return pixels
}
