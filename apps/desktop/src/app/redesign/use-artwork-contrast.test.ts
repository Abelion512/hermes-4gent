// @vitest-environment jsdom

import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { applyPlan, useArtworkContrast } from './use-artwork-contrast'

const TOKENS: Record<string, string> = {
  '--portal-surface-canvas': 'color(srgb 0.04 0.05 0.07)',
  '--portal-text-primary': 'rgb(244 244 245)',
  '--portal-status-chip-fill': 'rgba(30, 32, 36, 0.55)'
}

class FakeImage extends EventTarget {
  static created: FakeImage[] = []

  naturalWidth = 0
  naturalHeight = 0
  complete = false
  private source = ''

  get src(): string {
    return this.source
  }

  set src(value: string) {
    this.source = value
    FakeImage.created.push(this)
  }

  finishLoad(colour: number): void {
    this.naturalWidth = 1200
    this.naturalHeight = 800
    this.complete = true
    this.pixel = colour
    this.dispatchEvent(new Event('load'))
  }

  fail(): void {
    this.complete = true
    this.dispatchEvent(new Event('error'))
  }

  pixel = 128
}

let frames: Map<number, FrameRequestCallback>
let nextFrameId: number
let surface: HTMLDivElement
let rootProps: Record<string, string>
let surfaceProps: Record<string, string>
let drawImage: ReturnType<typeof vi.fn>
let lastDrawn: FakeImage | null

const styleFor = (props: Record<string, string>, backgroundColor = ''): CSSStyleDeclaration =>
  ({
    getPropertyValue: (name: string) => props[name] ?? '',
    backgroundColor
  }) as CSSStyleDeclaration

function flushFrame(): void {
  const pending = [...frames.entries()]

  frames.clear()

  for (const [, callback] of pending) {
    callback(0)
  }
}

async function settle(): Promise<void> {
  await act(async () => {
    await Promise.resolve()
    flushFrame()
  })
}

function setup(viewport = { width: 1280, height: 880 }): {
  ref: { current: HTMLDivElement }
  unmount: () => void
  rerender: (props: { enabled: boolean }) => void
} {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: viewport.width })
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: viewport.height })
  surface = document.createElement('div')
  document.body.appendChild(surface)
  surface.getBoundingClientRect = () =>
    ({
      left: 0,
      top: viewport.height - 40,
      width: viewport.width,
      height: 32,
      right: viewport.width,
      bottom: viewport.height - 8,
      x: 0,
      y: viewport.height - 40,
      toJSON: () => ({})
    }) as DOMRect

  const ref = { current: surface }
  const rendered = renderHook(({ enabled }: { enabled: boolean }) => useArtworkContrast(ref, enabled), {
    initialProps: { enabled: true }
  })

  return { ref, unmount: rendered.unmount, rerender: rendered.rerender }
}

beforeEach(() => {
  frames = new Map()
  nextFrameId = 1
  lastDrawn = null
  FakeImage.created = []
  rootProps = {
    '--artwork-image': 'url("art-a.png")',
    '--artwork-x': '0',
    '--artwork-y': '0',
    '--artwork-w': '1280',
    '--artwork-h': '880',
    '--artwork-docked': '0',
    '--artwork-shift': '0'
  }
  surfaceProps = { '--portal-status-bar-rest-opacity': '0.95' }

  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    const id = nextFrameId++

    frames.set(id, callback)

    return id
  })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => {
    frames.delete(id)
  })
  vi.stubGlobal('Image', FakeImage)

  vi.spyOn(window, 'getComputedStyle').mockImplementation(element => {
    if (element === document.documentElement) {
      return styleFor(rootProps)
    }

    if (element === surface) {
      return styleFor(surfaceProps)
    }

    if (element?.tagName === 'SPAN') {
      const text = element.getAttribute('style') ?? ''
      const match = /var\((--[^)]+)\)/.exec(text)

      return styleFor({}, match ? (TOKENS[match[1]] ?? 'rgba(0, 0, 0, 0)') : 'rgba(0, 0, 0, 0)')
    }

    return styleFor({})
  })

  drawImage = vi.fn((image: FakeImage) => {
    lastDrawn = image
  })

  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () =>
      ({
        drawImage,
        getImageData: () => {
          const value = lastDrawn?.pixel ?? 128
          const data = new Uint8ClampedArray(16 * 4 * 4)

          for (let index = 0; index < data.length; index += 4) {
            data[index] = value
            data[index + 1] = value
            data[index + 2] = Math.min(255, value + 4)
            data[index + 3] = 255
          }

          return { data }
        }
      }) as unknown as CanvasRenderingContext2D
  )
})

afterEach(() => {
  document.body.innerHTML = ''
  document.documentElement.className = ''
  document.documentElement.removeAttribute('style')
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('applyPlan', () => {
  it('writes only the bar’s own properties and pins opacity only when the plan asks', () => {
    const element = document.createElement('div')
    const ink = { r: 255, g: 255, b: 255 }
    const plan = {
      kind: 'scrim' as const,
      ink,
      scrim: { r: 13, g: 13, b: 14 },
      alpha: 0.97,
      opacity: 0.95,
      worst: 4.5,
      met: true,
      cost: 0.2
    }

    applyPlan(element, plan)

    expect(element.style.getPropertyValue('--status-bar-ink')).toBe('rgb(255 255 255)')
    expect(element.style.getPropertyValue('--status-bar-scrim')).toBe('rgb(13 13 14)')
    expect(element.style.getPropertyValue('--status-bar-scrim-alpha')).toBe('0.97')
    expect(element.style.opacity).toBe('')
    expect(element.dataset.statusBarContrast).toBe('scrim')
    expect(element.dataset.statusBarContrastRatio).toBe('4.50')

    applyPlan(element, { ...plan, opacity: 1, scrim: null, kind: 'none', alpha: 0 })

    expect(element.style.opacity).toBe('1')
    expect(element.style.getPropertyValue('--status-bar-scrim')).toBe('transparent')
    expect(element.dataset.statusBarContrast).toBe('none')
  })

  it('never writes NaN or Infinity into the reported ratio', () => {
    const element = document.createElement('div')

    applyPlan(element, {
      kind: 'none',
      ink: { r: 1, g: 2, b: 3 },
      scrim: null,
      alpha: 0,
      opacity: 1,
      worst: Number.NaN,
      met: false,
      cost: 0
    })

    expect(element.dataset.statusBarContrastRatio).toBe('0.00')
  })
})

describe('useArtworkContrast', () => {
  it('waits for the image, then applies a plan that clears the floor at 20% brightness', async () => {
    const { unmount } = setup()

    expect(FakeImage.created).toHaveLength(1)
    expect(surface.dataset.statusBarContrast).toBeUndefined()

    await act(async () => {
      FakeImage.created[0].finishLoad(230)
    })
    await settle()

    expect(surface.dataset.statusBarContrast).toBeDefined()
    expect(Number(surface.dataset.statusBarContrastRatio)).toBeGreaterThanOrEqual(4.5)
    expect(surface.style.getPropertyValue('--status-bar-ink')).not.toBe('')

    unmount()
  })

  it('clears while a new artwork loads and ignores a stale image’s late load', async () => {
    const { unmount } = setup()

    FakeImage.created[0].finishLoad(230)
    await settle()

    const appliedRatio = surface.dataset.statusBarContrastRatio

    expect(appliedRatio).toBeDefined()

    rootProps['--artwork-image'] = 'url("art-b.png")'

    await act(async () => {
      document.documentElement.classList.add('dark')
    })
    await settle()

    expect(FakeImage.created).toHaveLength(2)
    expect(FakeImage.created[1].src).toMatch(/art-b\.png$/)
    expect(surface.dataset.statusBarContrast).toBeUndefined()

    // The first image loads late, after the artwork already moved on: it must not paint its plan.
    await act(async () => {
      FakeImage.created[0].finishLoad(5)
    })
    await settle()

    expect(surface.dataset.statusBarContrast).toBeUndefined()

    await act(async () => {
      FakeImage.created[1].finishLoad(240)
    })
    await settle()

    expect(surface.dataset.statusBarContrast).toBeDefined()
    expect(Number(surface.dataset.statusBarContrastRatio)).toBeGreaterThanOrEqual(4.5)
    expect(lastDrawn).toBe(FakeImage.created[1])

    unmount()
  })

  it('clears the plan when an artwork fails and does not retry it on every resize', async () => {
    const { unmount } = setup()

    FakeImage.created[0].finishLoad(230)
    await settle()
    expect(surface.dataset.statusBarContrast).toBeDefined()

    rootProps['--artwork-image'] = 'url("broken.png")'

    await act(async () => {
      document.documentElement.classList.add('dark')
    })
    await settle()
    expect(surface.dataset.statusBarContrast).toBeUndefined()

    const broken = FakeImage.created[1]

    await act(async () => {
      broken.fail()
    })
    await settle()
    expect(surface.dataset.statusBarContrast).toBeUndefined()

    const createdBeforeResize = FakeImage.created.length

    await act(async () => {
      window.dispatchEvent(new Event('resize'))
    })
    await settle()

    expect(FakeImage.created.length).toBe(createdBeforeResize)
    expect(surface.dataset.statusBarContrast).toBeUndefined()

    unmount()
  })

  it('coalesces resize bursts into one frame and cleans up on unmount', async () => {
    const { unmount } = setup()

    FakeImage.created[0].finishLoad(230)
    await settle()
    drawImage.mockClear()

    await act(async () => {
      for (let index = 0; index < 5; index += 1) {
        window.dispatchEvent(new Event('resize'))
      }
    })

    expect(frames.size).toBe(1)

    await settle()
    expect(drawImage).toHaveBeenCalledTimes(1)

    unmount()

    expect(surface.style.getPropertyValue('--status-bar-ink')).toBe('')
    expect(surface.style.getPropertyValue('--status-bar-scrim')).toBe('')
    expect(surface.style.getPropertyValue('--status-bar-scrim-alpha')).toBe('')
    expect(surface.style.opacity).toBe('')
    expect(surface.dataset.statusBarContrast).toBeUndefined()
  })

  it('cleans a previous plan when the bar is disabled', async () => {
    const { rerender, unmount } = setup()

    FakeImage.created[0].finishLoad(230)
    await settle()
    expect(surface.dataset.statusBarContrast).toBeDefined()

    rerender({ enabled: false })

    expect(surface.dataset.statusBarContrast).toBeUndefined()
    expect(surface.style.getPropertyValue('--status-bar-ink')).toBe('')
    unmount()
  })
})
