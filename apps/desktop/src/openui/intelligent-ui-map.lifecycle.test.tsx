// @vitest-environment jsdom
import { cleanup, render, waitFor } from '@testing-library/react'
import { createElement, type FC } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { MapView } from './intelligent-ui-map'

/**
 * The map's setup, driven instead of read.
 *
 * A map is built imperatively: a MapLibre map, two controls, a ResizeObserver and a
 * pin per place, in that order. Any step of that can throw - a browser without
 * WebGL refuses the map, a control can fail to attach - and before this the throw
 * escaped the effect, left the map half-built and left the card saying nothing. The
 * card now says `map gagal dimuat` and the map that was created is removed, so the
 * next render starts clean instead of stacking a second map on a dead one.
 *
 * The same file pins the other half of the fix: a place whose coordinates change
 * keeps its key, and the pin that was reused follows it instead of staying where it
 * first landed.
 */
const stub = vi.hoisted(() => ({
  controlThrows: false,
  ctorThrows: false,
  created: [] as Array<{ controls: number; handlers: Record<string, () => void>; removed: number }>,
  markers: [] as Array<{ removed: number; setLngLatCalls: Array<[number, number]> }>,
  observerDisconnects: 0,
  observerThrows: false
}))

vi.mock('maplibre-gl', () => {
  class FakeMap {
    public controls = 0
    public handlers: Record<string, () => void> = {}
    public removed = 0

    public constructor() {
      if (stub.ctorThrows) {
        throw new Error('WebGL is not available')
      }
      stub.created.push(this)
    }

    public addControl() {
      if (stub.controlThrows) {
        throw new Error('control refused')
      }
      this.controls += 1

      return this
    }

    public fitBounds() {
      return this
    }

    public isSourceLoaded() {
      return false
    }

    public jumpTo() {
      return this
    }

    public on(event: string, handler: () => void) {
      this.handlers[event] = handler

      return this
    }

    public project() {
      return { x: 1, y: 1 }
    }

    public remove() {
      this.removed += 1
    }

    public resize() {}
  }

  class FakeControl {
    public constructor() {
      if (stub.controlThrows) {
        throw new Error('control refused')
      }
    }
  }

  class FakeMarker {
    public removed = 0
    public setLngLatCalls: Array<[number, number]> = []

    public constructor() {
      stub.markers.push(this)
    }

    public addTo() {
      return this
    }

    public remove() {
      this.removed += 1
    }

    public setLngLat(lngLat: [number, number]) {
      this.setLngLatCalls.push(lngLat)

      return this
    }
  }

  return { AttributionControl: FakeControl, Map: FakeMap, Marker: FakeMarker, NavigationControl: FakeControl }
})

vi.mock('@openuidev/react-lang', async () => {
  const { z } = await import('zod/v4')

  return {
    defineComponent: (definition: Record<string, unknown>) => ({ ...definition, ref: z.unknown() }),
    reactive: (schema: unknown) => schema,
    useIsStreaming: () => false,
    useStateField: () => ({ setValue: () => {}, value: undefined })
  }
})

type CardProps = { props: Record<string, unknown>; statementId?: string }

/** The card's component, as React sees it: the library hands it a bag of props. */
type Component = FC<CardProps>

const place = (label: string, lat: number, lng: number) => ({ props: { label, lat, lng }, type: 'element' })

const draw = (markers: Array<Record<string, unknown>>, extra: Record<string, unknown> = {}) =>
  render(
    createElement(MapView.component as unknown as Component, {
      props: { markers, ...extra },
      statementId: 'statement-1'
    })
  )

const errorText = (container: HTMLElement) => container.querySelector('.iui-map-error')?.textContent ?? ''

beforeEach(() => {
  stub.controlThrows = false
  stub.ctorThrows = false
  stub.created = []
  stub.markers = []
  stub.observerDisconnects = 0
  stub.observerThrows = false

  vi.stubGlobal(
    'ResizeObserver',
    class {
      public constructor() {
        if (stub.observerThrows) {
          throw new Error('observer refused')
        }
      }

      public disconnect() {
        stub.observerDisconnects += 1
      }

      public observe() {}

      public unobserve() {}
    }
  )
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('a map whose setup fails', () => {
  it('says so on the card when the map itself cannot be created', async () => {
    stub.ctorThrows = true

    const { container } = draw([place('Coit Tower', 37.8024, -122.4058)])

    await waitFor(() => expect(errorText(container)).toContain('map gagal dimuat'))
    expect(errorText(container)).toContain('WebGL is not available')
    expect(container.querySelector('[data-intelligent-ui="map"]')?.getAttribute('data-map-error')).toContain('WebGL')
    // No map was created, so nothing is left behind to leak.
    expect(stub.created).toHaveLength(0)
  })

  it('removes the map it built when a control fails after the map exists', async () => {
    stub.controlThrows = true

    const { container } = draw([place('Coit Tower', 37.8024, -122.4058)])

    await waitFor(() => expect(errorText(container)).toContain('control refused'))
    // The map was created, so the half-built one has to be torn down: a map left on the
    // node would answer the next render with a second map drawn over a dead one.
    expect(stub.created).toHaveLength(1)
    expect(stub.created[0].removed).toBe(1)
    expect(container.querySelector('[data-intelligent-ui="map"]')?.getAttribute('data-map-ready')).toBe('false')
  })

  it('removes the map it built when the size observer fails after the map exists', async () => {
    stub.observerThrows = true

    const { container } = draw([place('Coit Tower', 37.8024, -122.4058)])

    await waitFor(() => expect(errorText(container)).toContain('observer refused'))
    expect(stub.created).toHaveLength(1)
    expect(stub.created[0].removed).toBe(1)
  })
})

describe('a place whose coordinates change', () => {
  it('moves the pin it already has instead of leaving it where it first landed', async () => {
    const { container, rerender } = draw([place('Ferry Building', 37.7955, -122.3937)])

    await waitFor(() => expect(stub.created).toHaveLength(1))
    // The style is parsed, which is what makes the card draw its pins.
    stub.created[0].handlers['style.load']?.()
    await waitFor(() => expect(stub.markers).toHaveLength(1))
    expect(stub.markers[0].setLngLatCalls[0]).toEqual([-122.3937, 37.7955])

    rerender(
      createElement(MapView.component as unknown as Component, {
        props: { markers: [place('Ferry Building', 37.81, -122.41)] },
        statementId: 'statement-1'
      })
    )

    // The same place keeps its key, so no second marker is made: the pin that exists
    // follows the coordinates the program sent this time.
    await waitFor(() => expect(stub.markers[0].setLngLatCalls).toContainEqual([-122.41, 37.81]))
    expect(stub.markers).toHaveLength(1)
    expect(container.querySelector('[data-intelligent-ui="map"]')?.getAttribute('data-map-pins')).toBe('1')
  })
})
