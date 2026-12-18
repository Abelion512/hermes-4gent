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
import { useEffect, useRef, useState } from 'react'
import { z } from 'zod/v4'

/** One place, as the program writes it. */
const markerSchema = z.object({
  name: z.string(),
  lat: z.number(),
  lng: z.number(),
  category: z.string().optional()
})

type Marker = z.infer<typeof markerSchema>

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
    const map = useRef<{ remove: () => void } | null>(null)
    const [failed, setFailed] = useState(false)
    const [failure, setFailure] = useState<string | null>(null)
    const [ready, setReady] = useState(false)
    const markers = (props.markers ?? []) as Marker[]
    const height = Math.min(720, Math.max(200, props.height ?? 400))
    const signature = JSON.stringify(markers.map(marker => [marker.name, marker.lat, marker.lng]))

    useEffect(() => {
      let alive = true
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

          const places = markers
          const view = fitView(places)
          const instance = new MapLibre({
            container: node,
            style: { version: 8, sources: {}, layers: [{ id: 'ground', type: 'background', paint: { 'background-color': '#0d1015' } }] },
            center: view.center,
            zoom: view.zoom,
            attributionControl: false,
            dragRotate: false
          })
          map.current = instance

          if (props.route && places.length > 1) {
            instance.on('load', () => {
              instance.addSource('route', {
                type: 'geojson',
                data: {
                  type: 'Feature',
                  properties: {},
                  geometry: { type: 'LineString', coordinates: places.map(place => [place.lng, place.lat]) }
                }
              })
              instance.addLayer({
                id: 'route',
                type: 'line',
                source: 'route',
                layout: { 'line-join': 'round', 'line-cap': 'round' },
                paint: { 'line-color': '#8ab4ff', 'line-width': 3 }
              })
            })
          }

          for (const place of places) {
            const pin = new Marker({ color: place.name === props.selected ? '#ffb454' : '#8ab4ff' })
              .setLngLat([place.lng, place.lat])
              .addTo(instance)
            if (place.name) {
              pin.setPopup(new Popup({ closeButton: false }).setText(place.name))
            }
          }

          instance.on('idle', () => setReady(true))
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
        map.current?.remove()
        map.current = null
      }
      // Rebuilding on the marker signature keeps the map in step with the program
      // without re-creating it on every render.
    }, [signature, props.route, props.selected])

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
