/**
 * The map's pure data: what a marker becomes on screen, how tall the map is and
 * how far the camera is pushed in so the labels fit.
 *
 * Kept out of `intelligent-ui-map.tsx` so it can be tested without maplibre, a
 * browser or React. The naming and the numbers follow thesysdev/open-intelligent-ui
 * (MIT) `src/lib/components/map/`, which is the reference this surface copies.
 */

/** One place, as the program writes it: the library's own MapMarker prop names it `label`. */
export type MapMarkerProps = {
  label?: unknown
  lat?: unknown
  lng?: unknown
  category?: unknown
  icon?: unknown
}

/** A marker as it reaches the DOM: plain numbers and strings, plus where it sits in the program. */
export type MapPlace = {
  key: string
  label: string
  lat: number
  lng: number
  category?: string
  /** The pin's emoji, when the model gave one; otherwise the pin shows its number. */
  icon: string | null
  /** Position in the program, from 0. The pin shows `order + 1`. */
  order: number
}

/** The map's height when the program asks for none, and the range it is clamped to. */
export const DEFAULT_HEIGHT = 360
export const MIN_HEIGHT = 200
export const MAX_HEIGHT = 720

/**
 * Room for the controls on top and for labels, which hang below and beside each
 * pin. The same frame the reference app fits its markers inside.
 */
export const FRAME_PADDING = { top: 70, left: 72, bottom: 50, right: 72 } as const

/** The zoom the camera holds while a program is still streaming, before it frames the whole set. */
export const STREAMING_ZOOM = 10.5

/** `[lat, lng]`, the order this module and the programs use; maplibre itself takes `[lng, lat]`. */
export type LatLng = [number, number]

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

/**
 * The first character of `value` if it is an emoji, so a word or a letter from the
 * model cannot overflow the round pin; null otherwise.
 */
export function pinEmoji(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null
  }
  const first = graphemes.segment(value.trim())[Symbol.iterator]().next().value?.segment

  return first && /\p{Extended_Pictographic}/u.test(first) ? first : null
}

/** A coordinate pair, or null when the program wrote something that is not one. */
export function coordinate(lat: unknown, lng: unknown): LatLng | null {
  const latitude = typeof lat === 'number' ? lat : Number(lat)
  const longitude = typeof lng === 'number' ? lng : Number(lng)

  return Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    Math.abs(latitude) <= 90 &&
    Math.abs(longitude) <= 180
    ? [latitude, longitude]
    : null
}

/**
 * The markers a Map receives are element descriptors (`{ type: 'element', props }`),
 * not resolved values, so the coordinates live one level down. Two markers with the
 * same label both stay: the second one's key carries a count.
 *
 * While the program is still streaming only finished markers count, so a
 * half-written `-12` never moves a pin.
 */
export function placesOf(markers: unknown, streaming = false): MapPlace[] {
  const seen = new Map<string, number>()
  const places: MapPlace[] = []
  const items = Array.isArray(markers) ? markers.flat() : []
  items.forEach((item, order) => {
    const element = item as { type?: string; partial?: boolean; props?: MapMarkerProps } | null
    if (element?.type !== 'element' || !element.props || (streaming && element.partial)) {
      return
    }
    const { label, lat, lng, category, icon } = element.props
    const text = typeof label === 'string' ? label.trim() : ''
    const point = coordinate(lat, lng)
    if (!text || !point) {
      return
    }
    const count = seen.get(text) ?? 0
    seen.set(text, count + 1)
    places.push({
      key: count ? `${text} (${count + 1})` : text,
      label: text,
      lat: point[0],
      lng: point[1],
      category: typeof category === 'string' && category.trim() ? category.trim() : undefined,
      icon: pinEmoji(icon),
      order
    })
  })

  return places
}

/** 1-based pin numbers: the first place in the program is pin 1. */
export function pinNumber(place: MapPlace): number {
  return place.order + 1
}

/** What the pin itself shows: the place's emoji, or its number. */
export function pinText(place: MapPlace): string {
  return place.icon ?? String(pinNumber(place))
}

/** The accessible name of a pin, number first, as the label reads on the map. */
export function pinName(place: MapPlace): string {
  return `${pinNumber(place)}. ${place.label}`
}

/** The map's height in pixels: the program's own, clamped, and 360 when it asks for none. */
export function mapHeight(value: unknown): number {
  // `null` is what a program writes when it has no height for this map; it is not a zero.
  if (value === null || value === undefined || value === '') {
    return DEFAULT_HEIGHT
  }
  const asked = typeof value === 'number' ? value : Number(value)

  return Number.isFinite(asked) ? Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, asked)) : DEFAULT_HEIGHT
}

/** The label a `selected` state field currently holds. */
export function selectedLabel(value: unknown): string | undefined {
  if (typeof value === 'string') {
    return value
  }
  const field = value as { value?: unknown } | null

  return typeof field?.value === 'string' ? field.value : undefined
}

/** The bounding box of a set of points, in maplibre's `[lng, lat]` order. */
export function boundsOf(points: LatLng[]): [[number, number], [number, number]] | null {
  if (!points.length) {
    return null
  }
  const lats = points.map(point => point[0])
  const lngs = points.map(point => point[1])

  return [
    [Math.min(...lngs), Math.min(...lats)],
    [Math.max(...lngs), Math.max(...lats)]
  ]
}

/** The camera for a set of points, without a projection library: a steady city overview. */
export function fitView(places: MapPlace[]): { center: [number, number]; zoom: number } {
  if (places.length === 0) {
    return { center: [0, 20], zoom: 1 }
  }
  const lats = places.map(place => place.lat)
  const lngs = places.map(place => place.lng)
  const center: [number, number] = [
    (Math.min(...lngs) + Math.max(...lngs)) / 2,
    (Math.min(...lats) + Math.max(...lats)) / 2
  ]
  const span = Math.max(Math.max(...lats) - Math.min(...lats), Math.max(...lngs) - Math.min(...lngs), 0.02)
  // 360° of longitude is zoom 0 at 512px tiles; one doubling halves the span.
  const zoom = Math.max(1, Math.min(12, Math.log2(360 / span) - 1))

  return { center, zoom }
}
