/**
 * `Map` and `MapMarker` for the transcript and the gallery, ported from
 * thesysdev/open-intelligent-ui (MIT) `src/lib/components/map/`: a map fitted to
 * its markers, numbered pins with their labels always on the map, the reference
 * app's own controls (zoom, show every place, about this map, expand), and the
 * clicked marker's label in `selected`.
 *
 * Three deliberate differences from the reference, all of them stated because
 * they are not cosmetic:
 *
 *  - maplibre-gl is imported inside the component, so it lands in its own chunk and
 *    the chat surface's bundle does not carry it. Nothing else in the app pulls it.
 *  - the route is drawn from the markers themselves, not from a street-routing
 *    service: the demo calls its own `/api/street-route` server route, which this app
 *    does not have, and a test must not depend on an outside service.
 *  - the map keeps the app's own height (360px by default) instead of the demo's
 *    400px, and takes its corner radius from the theme's 2xl token instead of a
 *    hard-coded 12px, so a map matches every other card in the transcript.
 */
import './intelligent-ui-map.css'

import { defineComponent, reactive, useIsStreaming, useStateField } from '@openuidev/react-lang'
import type * as MapLibre from 'maplibre-gl'
import type { Map as MapLibreMap, Marker } from 'maplibre-gl'
import { useEffect, useId, useRef, useState } from 'react'
import { z } from 'zod/v4'

import {
  boundsOf,
  FRAME_PADDING,
  type LatLng,
  mapHeight,
  type MapPlace,
  pinName,
  pinText,
  placesOf,
  STREAMING_ZOOM
} from './intelligent-ui-map-helpers'

/** One place, as the program writes it: the library's own MapMarker prop names it `label`. */
const markerSchema = z.object({
  label: z.string(),
  lat: z.number(),
  lng: z.number(),
  category: z.string().optional(),
  icon: z.string().optional()
})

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
      tiles: {
        type: 'vector',
        url: 'https://tiles.openfreemap.org/planet',
        attribution: 'OpenFreeMap © OpenMapTiles · Data from OpenStreetMap'
      }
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
        paint: {
          'line-color': '#3a4452',
          'line-width': ['interpolate', ['linear'], ['zoom'], 8, 0.4, 14, 2, 17, 6]
        }
      },
      {
        id: 'labels',
        type: 'symbol',
        source: 'tiles',
        'source-layer': 'place',
        minzoom: 9,
        layout: {
          'text-field': ['coalesce', ['get', 'name_en'], ['get', 'name']],
          'text-font': ['Noto Sans Regular'],
          'text-size': 12
        },
        paint: { 'text-color': '#b9c2cc', 'text-halo-color': '#101820', 'text-halo-width': 1.2 }
      }
    ]
  }
} as const

/** A pin's DOM, kept so the same place updates in place instead of being re-created. */
type Pin = { marker: Marker; element: HTMLDivElement; pin: HTMLSpanElement; label: HTMLSpanElement }

/**
 * A focusable pin with its label underneath, as the reference app builds them: the
 * number in the round pin, the place name always on the map below it. Enter and
 * Space select a pin, the same as a click.
 */
function createPinElement(onSelect: () => void): Omit<Pin, 'marker'> {
  const element = document.createElement('div')
  element.className = 'iui-map-marker'
  element.tabIndex = 0
  element.setAttribute('role', 'button')
  const content = document.createElement('div')
  content.className = 'iui-map-marker-content'
  const pin = document.createElement('span')
  pin.className = 'iui-map-pin'
  const label = document.createElement('span')
  label.className = 'iui-map-label'
  content.append(pin, label)
  element.append(content)
  element.addEventListener('click', onSelect)
  element.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      onSelect()
    }
  })

  return { element, pin, label }
}

/** The route overlay: the visible places projected through the map, in program order. */
function projectRoute(map: MapLibreMap, places: MapPlace[]): string {
  return places
    .map(place => {
      const point = map.project([place.lng, place.lat])

      return `${Math.round(point.x)},${Math.round(point.y)}`
    })
    .join(' ')
}

export const MapMarker = defineComponent({
  name: 'MapMarker',
  props: markerSchema,
  description:
    'One place on a Map: its label, latitude, longitude, an optional category and an optional emoji icon. Without an icon the pin shows its number.',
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
    "Street map fitted to its markers, with numbered pins and their labels always shown. route draws the path in marker order; selected holds the clicked marker's label.",
  component: function MapComponent({ props, statementId }) {
    const streaming = useIsStreaming()
    const fallbackId = useId()
    const selection = useStateField(statementId ?? `map-${fallbackId}`, props.selected)
    const selected = typeof selection.value === 'string' ? selection.value : null
    const container = useRef<HTMLDivElement>(null)
    const surface = useRef<HTMLDivElement>(null)
    const instance = useRef<MapLibreMap | null>(null)
    const pins = useRef(new Map<string, Pin>())
    const visiblePlaces = useRef<MapPlace[]>([])
    const redraw = useRef<(() => void) | null>(null)
    const framedKey = useRef('')
    const anchored = useRef(false)
    const routeOn = useRef(false)
    const [lib, setLib] = useState<typeof MapLibre | null>(null)
    const [ready, setReady] = useState(false)
    // The map's own box, so a map created before its card has a size still fits once it does.
    const [sizeKey, setSizeKey] = useState('')
    const [basemap, setBasemap] = useState<'background' | 'tiles'>('background')
    const [failure, setFailure] = useState<string | null>(null)
    const [route, setRoute] = useState('')
    const [expanded, setExpanded] = useState(false)
    const [infoOpen, setInfoOpen] = useState(false)
    const [group, setGroup] = useState('all')

    const height = mapHeight(props.height)
    const places = placesOf(props.markers, streaming)
    const visible = places.filter(place => group === 'all' || place.category === group)
    const categories = Array.from(new Set(places.map(place => place.category).filter((name): name is string => !!name)))
    const signature = JSON.stringify(
      places.map(place => [place.key, place.lat, place.lng, place.icon, place.category, place.order])
    )
    routeOn.current = Boolean(props.route) && visible.length > 1

    // The renderer hands every prop over on each render; the effects below read the
    // latest values through these refs instead of re-creating the map for them.
    const latest = useRef({ markers: props.markers, streaming, group, route: Boolean(props.route) })
    latest.current = { markers: props.markers, streaming, group, route: Boolean(props.route) }

    useEffect(() => {
      let alive = true
      void Promise.all([import('maplibre-gl'), import('maplibre-gl/dist/maplibre-gl.css')])
        .then(([module]) => {
          if (alive) {
            setLib(module)
          }
        })
        .catch((error: unknown) => {
          if (alive) {
            setFailure(error instanceof Error ? `${error.name}: ${error.message}` : String(error))
          }
        })

      return () => {
        alive = false
      }
    }, [])

    // oxlint-disable-next-line hermes-desktop/no-atom-mirrored-ref -- the MapLibre map is imperative: the effect reads atoms to create and drive it, and the refs carry only the created map and pin handles
    useEffect(() => {
      const node = surface.current
      if (!lib || !node) {
        return
      }
      let alive = true
      let created: InstanceType<typeof lib.Map>

      try {
        created = new lib.Map({
          container: node,
          style: BASEMAP.style as never,
          center: [0, 20],
          zoom: 1,
          attributionControl: false,
          dragRotate: false
        })
      } catch (error) {
        // A constructor that throws leaves no map to draw on: say so on the card
        // instead of rendering an empty box the reader cannot explain.
        setFailure(error instanceof Error ? `${error.name}: ${error.message}` : String(error))

        return
      }
      // Held on an object: a plain `let` reads as `null` to the type checker after the try,
      // because the assignment lives inside it.
      const teardown: { observer: ResizeObserver | null } = { observer: null }

      try {
        created.addControl(new lib.AttributionControl({ compact: true }), 'bottom-left')
        // Zoom in and zoom out, the reference app's own pair, bottom right.
        created.addControl(new lib.NavigationControl({ showCompass: false }), 'bottom-right')
        instance.current = created

        const draw = () => {
          if (!alive) {
            return
          }
          const shown = visiblePlaces.current

          return setRoute(routeOn.current && shown.length > 1 ? projectRoute(created, shown) : '')
        }
        redraw.current = draw
        // `style.load` fires once the style is parsed, which does not need a rendered
        // frame; `load` waits for the first one. A card that is still unmeasured when
        // the map is created never renders a frame, so waiting only for `load` left the
        // map dead: no pins, no camera, no tiles. Either event is enough to draw.
        const markReady = () => {
          if (alive) {
            setReady(true)
            draw()
          }
        }
        created.on('style.load', markReady)
        created.on('load', markReady)
        // maplibre does not watch its container: the reference app re-measures on every
        // size change, and a map built at zero size has to be told when it grows.
        const observer = new ResizeObserver(entries => {
          created.resize()
          const box = entries[0]?.contentRect
          const next = `${Math.round(box?.width ?? 0)}x${Math.round(box?.height ?? 0)}`
          if (alive) {
            setSizeKey(previous => (previous === next ? previous : next))
          }
        })
        teardown.observer = observer
        observer.observe(node)
        created.on('move', draw)
        created.on('zoom', draw)
        created.on('sourcedata', event => {
          if (alive && event.sourceId === 'tiles' && created.isSourceLoaded('tiles')) {
            setBasemap('tiles')
          }
        })
        created.on('error', () => {
          if (alive) {
            setBasemap('background')
          }
        })
      } catch (error) {
        // A map that exists but cannot finish setup must not leak: undo what was built
        // and say so on the card, the same way a failed constructor does.
        teardown.observer?.disconnect()
        pins.current.forEach(entry => entry.marker.remove())
        pins.current.clear()
        created.remove()
        instance.current = null
        redraw.current = null
        setFailure(error instanceof Error ? `${error.name}: ${error.message}` : String(error))

        return
      }

      const pinsNow = pins.current

      return () => {
        alive = false
        teardown.observer?.disconnect()
        pinsNow.forEach(entry => entry.marker.remove())
        pinsNow.clear()
        created.remove()
        instance.current = null
        redraw.current = null
        framedKey.current = ''
        anchored.current = false
        setReady(false)
      }
    }, [lib])

    // Reconcile the pins with the visible places: a new place gets a pin, an existing
    // one updates in place. Nothing here re-creates the map, so clicking a pin or a
    // streaming token never throws the camera away.
    // oxlint-disable-next-line hermes-desktop/no-atom-mirrored-ref -- the MapLibre map is imperative: the effect reads atoms to create and drive it, and the refs carry only the created map and pin handles
    useEffect(() => {
      const map = instance.current
      if (!lib || !map || !ready) {
        return
      }
      const shown = placesOf(latest.current.markers, latest.current.streaming).filter(
        place => latest.current.group === 'all' || place.category === latest.current.group
      )
      const keys = new Set(shown.map(place => place.key))
      pins.current.forEach((entry, key) => {
        if (!keys.has(key)) {
          entry.marker.remove()
          pins.current.delete(key)
        }
      })
      for (const place of shown) {
        let entry = pins.current.get(place.key)
        if (!entry) {
          const element = createPinElement(() => {
            selection.setValue(place.label)
            setExpanded(false)
          })
          const marker = new lib.Marker({ element: element.element, anchor: 'top', offset: [0, -17] })
            .setLngLat([place.lng, place.lat])
            .addTo(map)
          entry = { marker, ...element }
          pins.current.set(place.key, entry)
        }
        // Reused or new, the marker follows the place: a place whose coordinates
        // change keeps its key, and before this the pin stayed where it first landed.
        entry.marker.setLngLat([place.lng, place.lat])
        entry.pin.textContent = pinText(place)
        entry.pin.classList.toggle('is-numbered', !place.icon)
        entry.pin.classList.toggle('is-selected', selected === place.label)
        entry.label.textContent = place.label
        entry.element.title = place.label
        entry.element.setAttribute('aria-label', pinName(place))
        entry.element.setAttribute('aria-pressed', String(selected === place.label))
      }
      visiblePlaces.current = shown
      redraw.current?.()
    }, [lib, ready, signature, group, selected, selection, props.markers, streaming])

    // The camera: hold a steady city view while the program streams, then frame every
    // place with room for the controls on top and the labels beside each pin.
    // oxlint-disable-next-line hermes-desktop/no-atom-mirrored-ref -- the MapLibre map is imperative: the effect reads atoms to create and drive it, and the refs carry only the created map and pin handles
    useEffect(() => {
      const map = instance.current
      if (!lib || !map || !ready) {
        return
      }
      const shown = placesOf(props.markers, streaming).filter(place => group === 'all' || place.category === group)
      const bounds = boundsOf(shown.map(place => [place.lat, place.lng] as LatLng))
      if (!shown.length || !bounds) {
        return
      }
      if (streaming) {
        if (!anchored.current) {
          anchored.current = true
          map.jumpTo({ center: [shown[0].lng, shown[0].lat], zoom: STREAMING_ZOOM })
        }

        return
      }
      const next = `${signature}|${group}|${sizeKey}`
      if (framedKey.current === next) {
        return
      }
      framedKey.current = next
      map.fitBounds(bounds, { padding: FRAME_PADDING, maxZoom: 13, animate: true })
    }, [lib, ready, streaming, signature, group, sizeKey, props.markers])

    // Expanding changes the box; the observer reports it and the camera reframes there.
    useEffect(() => {
      const map = instance.current
      if (!map) {
        return
      }
      const frame = requestAnimationFrame(() => map.resize())

      return () => cancelAnimationFrame(frame)
    }, [expanded])

    const routeNote = routeOn.current
      ? 'The line joins the places in marker order. It is an overview, not turn-by-turn directions.'
      : ''

    return (
      <div
        className="iui-map-slot"
        data-intelligent-ui="map"
        data-map-attribution={BASEMAP.attribution}
        data-map-basemap={basemap}
        data-map-error={failure ?? undefined}
        data-map-pins={places.length}
        data-map-ready={ready ? 'true' : 'false'}
        data-map-route={route ? `drawn:${route.split(' ').length}` : '?'}
        style={{
          position: 'relative',
          width: '100%',
          minHeight: `${height}px`,
          // The map's corner comes from the radius token the app already declares
          // for this layer (`lang-theme-scope.css`), never from a fixed value.
          borderRadius: 'var(--openui-intelligent-radius-xl, 12px)',
          overflow: 'hidden'
        }}
      >
        <div
          aria-label="Map"
          aria-modal={expanded || undefined}
          className={`iui-map${expanded ? ' is-expanded' : ''}`}
          ref={container}
          role={expanded ? 'dialog' : 'region'}
          style={expanded ? undefined : { height: `${height}px` }}
          tabIndex={expanded ? -1 : undefined}
        >
          <div className="iui-map-surface" ref={surface} />
          {route ? (
            <svg aria-hidden className="iui-map-route" data-intelligent-ui="map-route">
              <polyline fill="none" points={route} strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} />
            </svg>
          ) : null}
          <div className="iui-map-top-left">
            {categories.length > 1 ? (
              <label className="iui-map-pill iui-map-filter">
                <select aria-label="Filter places" onChange={event => setGroup(event.target.value)} value={group}>
                  <option value="all">All places</option>
                  {categories.map(category => (
                    <option key={category} value={category}>
                      {category}
                    </option>
                  ))}
                </select>
                <svg aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" viewBox="0 0 16 16">
                  <path d="m4 6 4 4 4-4" />
                </svg>
              </label>
            ) : null}
            <button
              aria-label="Show every place"
              className="iui-map-pill iui-map-recenter"
              onClick={() => {
                const bounds = boundsOf(visiblePlaces.current.map(place => [place.lat, place.lng] as LatLng))
                if (bounds) {
                  instance.current?.fitBounds(bounds, { padding: FRAME_PADDING, maxZoom: 14 })
                }
              }}
              type="button"
            >
              <svg aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" viewBox="0 0 24 24">
                <path d="m4.5 4.5 15 5a1 1 0 0 1 0 1.9l-6.1 2-2 6.1a1 1 0 0 1-1.9 0l-5-15z" />
              </svg>
            </button>
            <button
              aria-expanded={infoOpen}
              aria-label="About this map"
              className="iui-map-info"
              onClick={() => setInfoOpen(open => !open)}
              type="button"
            >
              <svg aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" viewBox="0 0 20 20">
                <circle cx="10" cy="10" r="7" />
                <path d="M10 9v5" />
                <circle cx="10" cy="6.3" fill="currentColor" r=".6" stroke="none" />
              </svg>
            </button>
          </div>
          <button
            aria-expanded={expanded}
            className="iui-map-pill iui-map-expand"
            onClick={() => setExpanded(open => !open)}
            type="button"
          >
            {expanded ? 'Collapse' : 'Expand'}
            <svg aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" viewBox="0 0 20 20">
              <path d="M12 4h4v4M8 16H4v-4M16 12v4h-4M4 8V4h4" />
            </svg>
          </button>
          {infoOpen ? (
            <div className="iui-map-note">
              Drag to explore and use + and − to zoom. Select a place to highlight it. {routeNote}
            </div>
          ) : null}
          <span className="iui-map-status" role="status">
            {routeOn.current ? 'Route overview drawn.' : ''}
          </span>
          {failure ? (
            <div className="iui-map-error" role="status">
              {`map gagal dimuat: ${failure}`}
            </div>
          ) : null}
        </div>
      </div>
    )
  }
})