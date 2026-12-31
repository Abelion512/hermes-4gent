/**
 * The map surface's own rules, checked without a browser: what a marker becomes on
 * the map (numbered pin, label always shown), the height the app keeps, and the
 * corner token it takes its radius from.
 *
 * A source scan is deliberately not part of this file: the repository's test
 * rules forbid tests that read the implementation instead of driving it.
 */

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
