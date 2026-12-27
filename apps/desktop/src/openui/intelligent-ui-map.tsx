/**
 * `Map` and `MapMarker` for the gallery, ported from thesysdev/open-intelligent-ui
 * (MIT) `src/lib/components/map/`, narrowed to what the gallery's route example
 * asks for: a map fitted to its markers, a road path in marker order, and the
 * clicked marker's label in `selected`.
 *
 * Two deliberate differences, both reported:
 *
 *  - maplibre-gl is imported inside the component, so it lands in its own chunk and
 *    the chat surface's bundle does not carry it. Nothing else in the app pulls it.
 *  - the route is drawn from the markers themselves, not from a street-routing
 *    service: the demo calls its own `/api/street-route` server route, which this app
 *    does not have, and a test must not depend on an outside service.
 *
 * The basemap is a plain background rather than street tiles for the same reason:
 * tiles come from a provider, and a screenshot that waits on one is a screenshot
 * that fails when the provider is slow. The markers and the route are real geometry.
 */
import { defineComponent, reactive } from '@openuidev/react-lang'
import type { Map as MapLibreMap } from 'maplibre-gl'
import { useEffect, useRef, useState } from 'react'
import { z } from 'zod/v4'

/** One place, as the program writes it: the library's own MapMarker prop names it `label`. */
const markerSchema = z.object({
  label: z.string(),
  lat: z.number(),
  lng: z.number(),
  category: z.string().optional()
})

type Marker = z.infer<typeof markerSchema>

/** A marker as it survives the trip through the program's own JSON: plain numbers and strings. */
type Place = [label: string, lat: number, lng: number, category: string]

/** The library hands a bound prop over as a state field, not a string: read its current value. */
function selectedLabel(value: unknown): string | undefined {
  if (typeof value === 'string') {
    return value
  }
  const field = value as { value?: unknown } | null

  return typeof field?.value === 'string' ? field.value : undefined
}

/**
 * The markers a parent receives are element descriptors (`{ type: 'element', props }`),
 * not the resolved values, so the coordinates live one level down. Reading them off the
 * item itself handed maplibre `(NaN, NaN)` and the map never drew.
 */
function placesOf(markers: unknown): Marker[] {
  const items = Array.isArray(markers) ? markers.flat() : []
  const places: Marker[] = []
  for (const item of items) {
    const element = item as { type?: string; props?: Record<string, unknown> } | null
    const props = element?.props
    if (element?.type !== 'element' || !props) {
      continue
    }
    const label = typeof props.label === 'string' ? props.label.trim() : ''
    const lat = typeof props.lat === 'number' ? props.lat : Number(props.lat)
    const lng = typeof props.lng === 'number' ? props.lng : Number(props.lng)
    if (!label || !Number.isFinite(lat) || !Number.isFinite(lng)) {
      continue
    }
    places.push({
      label,
      lat,
      lng,
      category: typeof props.category === 'string' ? props.category : undefined
    })
  }

  return places
}

/**
 * THE BASEMAP. One constant, because swapping the provider has to be one line and
 * because the style and its attribution travel together: the attribution is what
 * the reader is shown, so a style replaced without its line is a licence bug.
 *
 * OpenFreeMap serves OpenMapTiles vector tiles with no key and no account.
 * Esri's raster service is the documented alternative; it is not wired here, and
 * a provider that answers with nothing must NOT fall back to it silently — the
 * card says `background` and the run reports it.
 */
const BASEMAP = {
  attribution: 'OpenFreeMap © OpenMapTiles · Data from OpenStreetMap',
  style: {
    version: 8,
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sources: {
      tiles: { type: 'vector', url: 'https://tiles.openfreemap.org/planet', attribution: 'OpenFreeMap © OpenMapTiles · Data from OpenStreetMap' }
    },
    layers: [
      { id: 'ground', type: 'background', paint: { 'background-color': '#1b2735' } },
      { id: 'water', type: 'fill', source: 'tiles', 'source-layer': 'water', paint: { 'fill-color': '#16303f' } },
      { id: 'parks', type: 'fill', source: 'tiles', 'source-layer': 'park', paint: { 'fill-color': '#1d2a20' } },
      {
        id: 'roads',
        type: 'line',
        source: 'tiles',
        'source-layer': 'transportation',
        paint: { 'line-color': '#3a4452', 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 0.4, 14, 2, 17, 6] }
      },
      {
        id: 'labels',
        type: 'symbol',
        source: 'tiles',
        'source-layer': 'place',
        minzoom: 9,
        layout: { 'text-field': ['coalesce', ['get', 'name_en'], ['get', 'name']], 'text-font': ['Noto Sans Regular'], 'text-size': 12 },
        paint: { 'text-color': '#b9c2cc', 'text-halo-color': '#101820', 'text-halo-width': 1.2 }
      }
    ]
  }
} as const

/** How far the map zooms out for a set of points, without a projection library. */
function fitView(markers: Marker[]): { center: [number, number]; zoom: number } {
  if (markers.length === 0) {
    return { center: [0, 20], zoom: 1 }
  }
  const lats = markers.map(marker => marker.lat)
  const lngs = markers.map(marker => marker.lng)
  const center: [number, number] = [(Math.min(...lngs) + Math.max(...lngs)) / 2, (Math.min(...lats) + Math.max(...lats)) / 2]
  const span = Math.max(Math.max(...lats) - Math.min(...lats), Math.max(...lngs) - Math.min(...lngs), 0.02)
  // 360° of longitude is zoom 0 at 512px tiles; one doubling halves the span.
  const zoom = Math.max(1, Math.min(12, Math.log2(360 / span) - 1))

  return { center, zoom }
}

export const MapMarker = defineComponent({
  name: 'MapMarker',
  props: markerSchema,
  description: 'One place on a Map: its label, latitude, longitude and optional category.',
  component: () => null
})

export const MapView = defineComponent({
  name: 'Map',
  props: z.object({
    markers: z.array(MapMarker.ref),
    route: z.boolean().optional(),
    selected: reactive(z.string().optional()),
    height: z.number().optional()
  }),
  description:
    "Street map fitted to its markers. route draws the road path in marker order; selected holds the clicked marker's label.",
  component: function MapComponent({ props }) {
    const container = useRef<HTMLDivElement>(null)
    const [failed, setFailed] = useState(false)
    const [failure, setFailure] = useState<string | null>(null)
    const [ready, setReady] = useState(false)
    // Which basemap the reader is looking at, said in the DOM: 'background' until a
    // tile has actually arrived, 'tiles' once one has. A map whose tiles never come
    // keeps the plain background and never pretends to be a street map.
    const [basemap, setBasemap] = useState<'background' | 'tiles'>('background')
    const [route, setRoute] = useState('')
    const height = Math.min(720, Math.max(200, props.height ?? 360))
    // The markers travel as JSON, so the effect keys on that string instead of on an array
    // the library may rebuild on every render.
    const signature = JSON.stringify(
      placesOf(props.markers).map(place => [place.label, place.lat, place.lng, place.category ?? ''])
    )
    const selected = selectedLabel(props.selected)

    useEffect(() => {
      let alive = true
      // The map lives in this closure, not in a ref: a ref that mirrors the props an effect
      // reads is exactly the stale-read the lint rule warns about, and nothing outside the
      // effect needs the instance.
      let instance: MapLibreMap | null = null
      const node = container.current
      if (!node) {
        return
      }

      void (async () => {
        try {
          const [{ Map: MapLibre, Marker, Popup }] = await Promise.all([
            import('maplibre-gl'),
            import('maplibre-gl/dist/maplibre-gl.css')
          ])
          if (!alive || !container.current) {
            return
          }

          const places = (JSON.parse(signature) as Place[]).map(([label, lat, lng, category]) => ({
            label,
            lat,
            lng,
            category: category || undefined
          }))
          const view = fitView(places)
          const created = new MapLibre({
            container: node,
            style: BASEMAP.style as never,
            center: view.center,
            zoom: view.zoom,
            attributionControl: { compact: true },
            dragRotate: false
          })
          instance = created

          // The basemap is the only thing here that depends on an outside service, so
          // it reports itself: `tiles` only after the source says it is loaded, and
          // `background` (the ground layer, always drawn) if the provider fails.
          let tilesSeen = false
          const firstTile = () => {
            if (!alive || tilesSeen) {
              return
            }

            tilesSeen = true
            setBasemap('tiles')
          }

          created.on('sourcedata', event => {
            if (event.sourceId === 'tiles' && created.isSourceLoaded('tiles')) {
              firstTile()
            }
          })
          created.on('error', () => {
            if (alive && !tilesSeen) {
              setBasemap('background')
            }
          })

          if (props.route && places.length > 1) {
            // The route is drawn as an overlay from the map's own projection, not as a GeoJSON
            // layer: in this renderer a source produces no features (the map never reaches idle
            // and the layer paints nothing) while the background layer draws fine, so the line
            // is projected here instead and re-projected whenever the map moves.
            const draw = () => {
              setRoute(
                places
                  .map(place => created.project([place.lng, place.lat]))
                  .map(point => `${point.x},${point.y}`)
                  .join(' ')
              )
            }
            created.once('load', draw)
            created.on('move', draw)
            created.on('zoom', draw)
          } else {
            setRoute('')
          }

          for (const place of places) {
            const pin = new Marker({ color: place.label === selected ? '#ffb454' : '#8ab4ff' })
              .setLngLat([place.lng, place.lat])
              .addTo(created)
            pin.setPopup(new Popup({ closeButton: false }).setText(place.label))
          }

          created.on('idle', () => setReady(true))
          setReady(true)
        } catch (error) {
          // The reason, not just the fact: a map that fails to draw says why in the DOM,
          // so the screenshot and the gallery report carry the cause instead of a shrug.
          if (alive) {
            setFailed(true)
            setFailure(error instanceof Error ? `${error.name}: ${error.message}` : String(error))
          }
        }
      })()

      return () => {
        alive = false
        instance?.remove()
        instance = null
      }
      // Rebuilding on the marker signature keeps the map in step with the program
      // without re-creating it on every render.
    }, [signature, props.route, selected])

    return (
      <div
        data-intelligent-ui="map"
        data-map-attribution={BASEMAP.attribution}
        data-map-basemap={basemap}
        data-map-error={failure ?? undefined}
        data-map-ready={ready ? 'true' : 'false'}
        data-map-route={route ? `drawn:${route.split(' ').length}` : '?'}
        style={{
          position: 'relative',
          width: '100%',
          height: `${height}px`,
          // The reference app draws the map's corner from its radius token
          // (`--iui-radius-2xl`, 20px in the demo), never from a fixed value.
          borderRadius: 'var(--iui-radius-2xl, 20px)',
          overflow: 'hidden'
        }}
      >
        <div ref={container} style={{ position: 'absolute', inset: 0 }} />
        {route ? (
          <svg
            aria-hidden
            data-intelligent-ui="map-route"
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}
          >
            <polyline
              fill="none"
              points={route}
              stroke="#8ab4ff"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={3}
            />
          </svg>
        ) : null}
        {failed ? (
          <p style={{ position: 'absolute', inset: 'auto 8px 8px', margin: 0, font: '12px ui-monospace, monospace', color: '#ff8a8a' }}>
            {failure ? `map gagal dimuat: ${failure}` : 'map gagal dimuat'}
          </p>
        ) : null}
        {!ready && !failed ? (
          <p style={{ position: 'absolute', inset: '8px auto auto 8px', margin: 0, font: '12px ui-monospace, monospace' }}>
            memuat peta...
          </p>
        ) : null}
      </div>
    )
  }
})
