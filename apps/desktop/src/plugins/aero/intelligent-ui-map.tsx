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
    const height = Math.min(720, Math.max(200, props.height ?? 400))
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
            style: { version: 8, sources: {}, layers: [{ id: 'ground', type: 'background', paint: { 'background-color': '#1b2735' } }] },
            center: view.center,
            zoom: view.zoom,
            attributionControl: false,
            dragRotate: false
          })
          instance = created

          if (props.route && places.length > 1) {
            // The pins are DOM and appear at once; the route is a canvas layer and needs a
            // frame after load. The flag says when it is really on the map, so a screenshot
            // taken before that is not mistaken for a route that never drew.
            created.on('load', () => {
              created.addSource('route', {
                type: 'geojson',
                data: {
                  type: 'Feature',
                  properties: {},
                  geometry: { type: 'LineString', coordinates: places.map(place => [place.lng, place.lat]) }
                }
              })
              created.addLayer({
                id: 'route',
                type: 'line',
                source: 'route',
                layout: { 'line-join': 'round', 'line-cap': 'round' },
                paint: { 'line-color': '#8ab4ff', 'line-width': 3 }
              })
              // Adding the layer is not the same as painting it. The flag first records what the
              // source holds (no rendering needed), then the map appends ':idle' once it has
              // drawn, so a screenshot can tell a line that is there from one that never was.
              node.dataset.mapRoute = `added:${created.querySourceFeatures('route').length}`
              created.once('idle', () => {
                node.dataset.mapRoute = `${node.dataset.mapRoute ?? 'added'}:idle`
              })
            })
          } else {
            node.dataset.mapRoute = 'off'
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
        data-aero-intelligent-ui="map"
        data-map-error={failure ?? undefined}
        data-map-ready={ready ? 'true' : 'false'}
        style={{ position: 'relative', width: '100%', height: `${height}px`, borderRadius: '12px', overflow: 'hidden' }}
      >
        <div ref={container} style={{ position: 'absolute', inset: 0 }} />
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
