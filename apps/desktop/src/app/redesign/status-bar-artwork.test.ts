import { describe, expect, it, vi } from 'vitest'

import { artworkRect, sampleBox, samplePixels } from './status-bar-artwork'

const mulberry32 = (seed: number): (() => number) => {
  let state = seed >>> 0

  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let value = Math.imul(state ^ (state >>> 15), 1 | state)
    value = value + Math.imul(value ^ (value >>> 7), 61 | value)

    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

describe('the artwork geometry the bar is sampled against', () => {
  it('matches the CSS frame math, including the docked shift', () => {
    const art = { x: 78.25, y: -121.76, w: 1113.51, h: 1113.51 }
    const viewport = { width: 1280, height: 880 }
    const rect = artworkRect(art, viewport, 1, 0, 0)

    expect(rect.left).toBeCloseTo(1280 / 2 + (78.25 - 635), 9)
    expect(rect.top).toBeCloseTo(880 / 2 + (-121.76 - 435), 9)
    expect(rect.width).toBeCloseTo(1113.51, 9)
    expect(rect.height).toBeCloseTo(1113.51, 9)

    const scaled = artworkRect({ x: 10.21, y: -60.02, w: 1296.33, h: 990.11 }, viewport, 1.5, 1, 151.73)

    expect(scaled.left).toBeCloseTo(viewport.width / 2 + (10.21 + 151.73 - 635) * 1.5, 9)
    expect(scaled.width).toBeCloseTo(1296.33 * 1.5, 9)

    const undocked = artworkRect({ x: 10.21, y: -60.02, w: 1296.33, h: 990.11 }, viewport, 1.5, 0, 151.73)

    expect(undocked.left).toBeCloseTo(viewport.width / 2 + (10.21 - 635) * 1.5, 9)
  })

  it('maps the covered part of the surface into image pixels', () => {
    const art = { left: 100, top: 50, width: 400, height: 200 }
    const surface = { left: 200, top: 100, width: 100, height: 50 }

    expect(sampleBox(surface, art, { width: 800, height: 400 })).toEqual({
      left: 200,
      top: 100,
      width: 200,
      height: 100
    })
    expect(sampleBox({ left: -100, top: -100, width: 1000, height: 1000 }, art, { width: 400, height: 200 })).toEqual({
      left: 0,
      top: 0,
      width: 400,
      height: 200
    })
  })

  it('returns null when the surface misses the art or the numbers are unusable', () => {
    const art = { left: 100, top: 50, width: 400, height: 200 }

    expect(sampleBox({ left: 0, top: 0, width: 100, height: 100 }, art, { width: 800, height: 400 })).toBeNull()
    expect(sampleBox({ left: 500, top: 50, width: 100, height: 100 }, art, { width: 800, height: 400 })).toBeNull()
    expect(sampleBox({ left: 100, top: 250, width: 100, height: 10 }, art, { width: 800, height: 400 })).toBeNull()
    expect(
      sampleBox({ left: 100, top: 50, width: 100, height: 10 }, { ...art, width: 0 }, { width: 800, height: 400 })
    ).toBeNull()
    expect(sampleBox({ left: 100, top: 50, width: 100, height: 10 }, art, { width: 0, height: 400 })).toBeNull()
    expect(
      sampleBox({ left: Number.NaN, top: 50, width: 100, height: 10 }, art, { width: 800, height: 400 })
    ).toBeNull()
    expect(sampleBox({ left: 100, top: 50, width: -10, height: 10 }, art, { width: 800, height: 400 })).toBeNull()
  })

  it('keeps every sampled box inside the image over 500 random shapes', () => {
    const rand = mulberry32(0x4a7)

    for (let index = 0; index < 500; index += 1) {
      const art = {
        left: rand() * 1200 - 200,
        top: rand() * 900 - 200,
        width: rand() * 1600,
        height: rand() * 1200
      }
      const surface = {
        left: rand() * 1600 - 200,
        top: rand() * 1200 - 200,
        width: rand() * 1400,
        height: rand() * 900
      }
      const image = { width: 1 + Math.floor(rand() * 4000), height: 1 + Math.floor(rand() * 3000) }
      const box = sampleBox(surface, art, image)

      if (!box) {
        continue
      }

      expect(Number.isFinite(box.left)).toBe(true)
      expect(Number.isFinite(box.top)).toBe(true)
      expect(Number.isFinite(box.width)).toBe(true)
      expect(Number.isFinite(box.height)).toBe(true)
      expect(box.left).toBeGreaterThanOrEqual(-1e-9)
      expect(box.top).toBeGreaterThanOrEqual(-1e-9)
      expect(box.width).toBeGreaterThan(0)
      expect(box.height).toBeGreaterThan(0)
      expect(box.left + box.width).toBeLessThanOrEqual(image.width + 1e-6)
      expect(box.top + box.height).toBeLessThanOrEqual(image.height + 1e-6)
    }
  })
})

describe('reading pixels through a canvas', () => {
  it('returns null when there is no document to draw into', () => {
    expect(samplePixels({} as CanvasImageSource, { left: 0, top: 0, width: 10, height: 10 }, 4, 2)).toBeNull()
  })

  it('reads the grid and rejects unusable inputs before touching a canvas', () => {
    const createElement = vi.fn()
    const drawImage = vi.fn()
    const getImageData = vi.fn(() => ({ data: new Uint8ClampedArray([1, 2, 3, 255, 4, 5, 6, 255]) }))

    createElement.mockReturnValue({
      width: 0,
      height: 0,
      getContext: () => ({ drawImage, getImageData })
    })
    vi.stubGlobal('document', { createElement } as unknown as Document)

    try {
      const source = { left: 1, top: 2, width: 3, height: 4 }
      const pixels = samplePixels({} as CanvasImageSource, source, 2, 1)

      expect(pixels).toEqual([
        { r: 1, g: 2, b: 3 },
        { r: 4, g: 5, b: 6 }
      ])
      expect(drawImage).toHaveBeenCalledWith({}, 1, 2, 3, 4, 0, 0, 2, 1)
      expect(getImageData).toHaveBeenCalledWith(0, 0, 2, 1)

      createElement.mockClear()
      expect(samplePixels({} as CanvasImageSource, source, 0, 1)).toBeNull()
      expect(samplePixels({} as CanvasImageSource, source, 2, Number.NaN)).toBeNull()
      expect(samplePixels({} as CanvasImageSource, source, 2, -1)).toBeNull()
      expect(samplePixels({} as CanvasImageSource, { ...source, width: 0 }, 2, 1)).toBeNull()
      expect(samplePixels({} as CanvasImageSource, { ...source, left: Number.NaN }, 2, 1)).toBeNull()
      expect(createElement).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('survives a missing context, a broken image and a short read', () => {
    const source = { left: 0, top: 0, width: 2, height: 2 }
    const image = {} as CanvasImageSource

    const variants: (() => unknown)[] = [
      () => ({ getContext: () => null }),
      () => ({
        getContext: () => ({
          drawImage: () => {
            throw new Error('broken image')
          },
          getImageData: () => ({ data: new Uint8ClampedArray(16) })
        })
      }),
      () => ({
        getContext: () => ({
          drawImage: () => undefined,
          getImageData: () => {
            throw new Error('tainted canvas')
          }
        })
      }),
      () => ({
        getContext: () => ({
          drawImage: () => undefined,
          getImageData: () => ({ data: new Uint8ClampedArray(3) })
        })
      })
    ]

    try {
      for (const variant of variants) {
        vi.stubGlobal('document', { createElement: variant } as unknown as Document)
        expect(samplePixels(image, source, 2, 2)).toBeNull()
      }
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
