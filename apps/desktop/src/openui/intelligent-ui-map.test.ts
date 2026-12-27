/**
 * The map surface's own rules, checked without a browser: what a marker becomes on
 * the map (numbered pin, label always shown), the height the app keeps, and the
 * corner token it takes its radius from.
 *
 * The last block reads the two source files instead of rendering them: the
 * controls and the radius are what a reviewer is asked to check against the
 * reference app, and a string that quietly disappears is exactly the regression
 * this file is for.
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import {
  boundsOf,
  DEFAULT_HEIGHT,
  fitView,
  FRAME_PADDING,
  MAX_HEIGHT,
  MIN_HEIGHT,
  mapHeight,
  pinName,
  pinNumber,
  pinText,
  placesOf,
  selectedLabel,
  type MapPlace
} from './intelligent-ui-map-helpers'

// Resolved from this file, not from the working directory: vitest runs from apps/desktop.
const here = dirname(fileURLToPath(import.meta.url))

function marker(props: Record<string, unknown>) {
  return { type: 'element', props }
}

function place(overrides: Partial<MapPlace> = {}): MapPlace {
  return { key: 'A', label: 'A', lat: 37.7955, lng: -122.3937, icon: null, order: 0, ...overrides }
}

describe('what a marker becomes on the map', () => {
  it('numbers the pins in program order and keeps every label', () => {
    const places = placesOf([
      marker({ label: 'Ferry Building', lat: 37.7955, lng: -122.3937, category: 'Food' }),
      marker({ label: 'Coit Tower', lat: 37.8024, lng: -122.4058, category: 'Views' }),
      marker({ label: 'Golden Gate Bridge', lat: 37.8077, lng: -122.4752 })
    ])

    expect(places.map(pinNumber)).toEqual([1, 2, 3])
    // The label the reference app prints under the pin: "1Ferry Building" on the map.
    expect(places.map(pinText)).toEqual(['1', '2', '3'])
    expect(places.map(place => place.label)).toEqual(['Ferry Building', 'Coit Tower', 'Golden Gate Bridge'])
    expect(places.map(pinName)).toEqual(['1. Ferry Building', '2. Coit Tower', '3. Golden Gate Bridge'])
    expect(places[0].category).toBe('Food')
    expect(places[2].category).toBeUndefined()
  })

  it('keeps a second place with the same name as its own pin', () => {
    const places = placesOf([
      marker({ label: 'Blue Bottle', lat: 37.79, lng: -122.39 }),
      marker({ label: 'Blue Bottle', lat: 37.8, lng: -122.4 })
    ])

    expect(places.map(place => place.key)).toEqual(['Blue Bottle', 'Blue Bottle (2)'])
    expect(places.map(pinNumber)).toEqual([1, 2])
  })

  it('shows an emoji pin only for a single emoji, and the number otherwise', () => {
    const places = placesOf([
      marker({ label: 'Coffee', lat: 37.79, lng: -122.39, icon: '☕' }),
      marker({ label: 'Words', lat: 37.8, lng: -122.4, icon: 'Coffee please' })
    ])

    expect(places[0].icon).toBe('☕')
    expect(pinText(places[0])).toBe('☕')
    expect(places[1].icon).toBeNull()
    expect(pinText(places[1])).toBe('2')
  })

  it('drops a marker whose coordinates are not numbers, and a blank label', () => {
    const places = placesOf([
      marker({ label: 'Nowhere', lat: 'north', lng: -122 }),
      marker({ label: '   ', lat: 37, lng: -122 }),
      marker({ label: 'Fine', lat: 37, lng: -122 })
    ])

    expect(places.map(place => place.label)).toEqual(['Fine'])
    expect(pinNumber(places[0])).toBe(3)
  })

  it('waits for a marker to finish streaming before placing it', () => {
    const streaming = placesOf(
      [
        marker({ label: 'Done', lat: 37.79, lng: -122.39 }),
        { type: 'element', partial: true, props: { label: 'Half', lat: -12, lng: -122.4 } }
      ],
      true
    )

    expect(streaming.map(place => place.label)).toEqual(['Done'])
    expect(placesOf([marker({ label: 'Done', lat: 37.79, lng: -122.39 })], false)).toHaveLength(1)
  })
})

describe('the map keeps the app’s height', () => {
  it('is 360px when the program asks for none', () => {
    expect(DEFAULT_HEIGHT).toBe(360)
    expect(mapHeight(undefined)).toBe(360)
    expect(mapHeight(null)).toBe(360)
  })

  it('honours a height the program asks for, inside the clamp', () => {
    expect(mapHeight(340)).toBe(340)
    expect(mapHeight(360)).toBe(360)
    expect(mapHeight(50)).toBe(MIN_HEIGHT)
    expect(mapHeight(5000)).toBe(MAX_HEIGHT)
  })
})

describe('the camera', () => {
  it('frames the places with room for the controls and the labels', () => {
    expect(FRAME_PADDING.top).toBeGreaterThanOrEqual(60)
    expect(FRAME_PADDING.left).toBeGreaterThanOrEqual(60)

    const bounds = boundsOf([
      [37.7955, -122.3937],
      [37.8077, -122.4752]
    ])

    expect(bounds).toEqual([
      [-122.4752, 37.7955],
      [-122.3937, 37.8077]
    ])
    expect(boundsOf([])).toBeNull()
  })

  it('centres a single place instead of guessing a world view', () => {
    const view = fitView([place({ lat: 37.7955, lng: -122.3937 })])

    expect(view.center).toEqual([-122.3937, 37.7955])
    expect(view.zoom).toBeGreaterThan(1)
  })
})

describe('the selected label', () => {
  it('reads a bound state field as well as a plain string', () => {
    expect(selectedLabel('Ferry Building')).toBe('Ferry Building')
    expect(selectedLabel({ name: '$stop', value: 'Coit Tower', setValue: () => {} })).toBe('Coit Tower')
    expect(selectedLabel(undefined)).toBeUndefined()
  })
})

describe('the map surface matches the reference app', () => {
  const component = readFileSync(join(here, 'intelligent-ui-map.tsx'), 'utf8')
  const styles = readFileSync(join(here, 'intelligent-ui-map.css'), 'utf8')

  it('takes its corner from the 2xl token, never from a 12px literal', () => {
    const map = styles.slice(styles.indexOf('.iui-map {'))
    const corner = map.slice(map.indexOf('border-radius:'), map.indexOf(';', map.indexOf('border-radius:')))

    expect(corner).toContain('var(--openui-intelligent-radius-2xl, 20px)')
    expect(corner).not.toContain('12px')
    // No alias on our outer surface: it resolves before the library's theme layer exists.
    expect(styles).not.toContain('--iui-ink:')
    expect(styles).not.toContain('--iui-canvas:')
  })

  it('draws without waiting for a rendered frame, and re-measures when its card gets a size', () => {
    // `load` needs a rendered frame. A card that is created hidden, or a basemap whose
    // worker never arrives, never renders one, and the map used to stay empty for good.
    expect(component).toContain("created.on('style.load', markReady)")
    expect(component).toContain("created.on('load', markReady)")
    expect(component).toContain('new ResizeObserver')
    expect(component).toContain('created.resize()')
    // The camera refits once the box is known, so a map created at zero size is not stuck.
    expect(component).toContain('`${signature}|${group}|${sizeKey}`')
  })

  it('keeps the reference app’s controls', () => {
    expect(component).toContain('new lib.NavigationControl({ showCompass: false })')
    expect(component).toContain('aria-label="Show every place"')
    expect(component).toContain('aria-label="About this map"')
    expect(component).toContain("expanded ? 'Collapse' : 'Expand'")
  })

  it('always draws a label under a pin, numbered or not', () => {
    expect(component).toContain("label.className = 'iui-map-label'")
    expect(component).toContain('entry.label.textContent = place.label')
    expect(styles).toContain('.iui-map-label {')
    expect(styles).toContain('white-space: nowrap')
  })
})
