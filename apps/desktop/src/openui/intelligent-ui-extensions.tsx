/**
 * What the Intelligent UI demo's own app adds on top of the published package,
 * ported from thesysdev/open-intelligent-ui (MIT):
 *
 *  - `SearchImage`, the app's own photo component (`src/lib/components/search-image.tsx`)
 *  - `CopyToClipboard`, the app's own action (`src/lib/actions.ts`)
 *
 * The demo's third addition, the map, lives in `intelligent-ui-map.tsx`: it needs
 * `maplibre-gl` (30,475,264 bytes unpacked, 799 files, 19 transitive dependencies),
 * which is imported inside the component so it stays out of the chat bundle.
 *
 * One deliberate difference from the original, stated because it is not cosmetic:
 * the demo fetches photos through two of its own Next.js server routes
 * (`/api/wiki`, `/api/image-search`). This app has no server, so the same lookups
 * run from the renderer against Wikipedia and Wikimedia directly, which allow
 * cross-origin reads. The cache is therefore per session instead of per server.
 *
 * Products are the exception, and the reason is measured rather than stylistic.
 * An encyclopedia has one article per product family: asked for `iPhone 16 Plus`
 * the Wikipedia REST API answers with the iPhone 16 article, and `iPhone 16 Pro Max`
 * with the iPhone 16 Pro one, so the photo cannot show which variant it belongs to
 * (checked 2026-12-30). A product therefore never searches. It shows the picture the
 * source page itself served, which the model read in that turn and passed as `image`,
 * next to the site, the name and a button to that page. With no picture from that page
 * the card keeps a tile of the same size and says so. No encyclopedia photo, no
 * remembered URL, no invented picture.
 */
import { type ActionEvent, defineAction, defineComponent, type Library, tagSchemaId } from '@openuidev/react-lang'
import { ImageIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { z } from 'zod/v4'

import { handleExternalAnchorAuxClick, handleExternalAnchorClick } from '@/lib/external-open'

import { MapMarker, MapView } from './intelligent-ui-map'

/* ── style helpers, from src/lib/components/style.ts ───────────────────────── */

function protocolOf(value: string): string | null {
  try {
    return new URL(value.trim()).protocol
  } catch {
    return null
  }
}

/** An absolute http(s) URL, or null. Relative URLs would resolve against this app. */
export function webUrl(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null
  }
  const protocol = protocolOf(value)

  return protocol === 'http:' || protocol === 'https:' ? value.trim() : null
}

export const radiusSchema = z.union([z.enum(['sm', 'md', 'lg', 'xl', 'full']), z.number()])
tagSchemaId(radiusSchema, 'Radius')

export function size(value: unknown): string | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return `${Math.max(0, value)}px`
  }
  if (typeof value !== 'string') {
    return undefined
  }
  if (/^\d+(\.\d+)?$/.test(value.trim())) {
    return `${value.trim()}px`
  }

  return /^\d+(\.\d+)?(px|%|em|rem|vh|vw|fr)$|^auto$/.test(value.trim()) ? value.trim() : undefined
}

const RADIUS: Record<string, string> = {
  sm: 'var(--openui-intelligent-radius-sm)',
  md: 'var(--openui-intelligent-radius-md)',
  lg: 'var(--openui-intelligent-radius-lg)',
  xl: 'var(--openui-intelligent-radius-xl)',
  full: '999px'
}

export const radius = (value: unknown) => (typeof value === 'string' ? RADIUS[value] : size(value))

export const cx = (...names: (string | false | null | undefined)[]) =>
  names.filter(Boolean).join(' ') || undefined

/* ── photo search, from src/app/api/wiki and src/app/api/image-search ──────── */

const searches = new Map<string, Promise<string[]>>()

// No custom header: Wikimedia answers a browser request as it is, and a non-safelisted
// header would turn each fetch into a preflight this app cannot afford to lose.

const SKIP = /\.svg|icon|logo|map|flag|seal|coat_of_arms|signature|diagram/i

async function getJson(url: string): Promise<Record<string, unknown>> {
  const response = await fetch(url)

  return response.ok ? ((await response.json()) as Record<string, unknown>) : {}
}

const urls = (value: unknown) =>
  Array.isArray(value) ? value.flatMap(u => (webUrl(u) ? [u as string] : [])) : []

type Page = {
  index?: number
  title?: string
  thumbnail?: { source?: string }
  imageinfo?: { thumburl?: string; url?: string; mime?: string }[]
}

/** Wikipedia and Commons pages for a query, the article with that exact title first. */
async function searchImages(query: string): Promise<string[]> {
  let request = searches.get(query)
  if (!request) {
    const title = encodeURIComponent(query.replace(/ /g, '_'))
    request = Promise.all([
      getJson(`https://en.wikipedia.org/api/rest_v1/page/summary/${title}`).catch(
        (): Record<string, unknown> => ({})
      ),
      getJson(
        `https://en.wikipedia.org/w/api.php?${new URLSearchParams({
          action: 'query',
          format: 'json',
          formatversion: '2',
          origin: '*',
          generator: 'search',
          gsrsearch: query,
          gsrlimit: '4',
          prop: 'pageimages',
          pithumbsize: '960'
        })}`
      ).catch((): Record<string, unknown> => ({})),
      // Commons files as a second pool: one broken thumbnail then still has a next
      // candidate, which is what a single-source search kept running out of.
      getJson(
        `https://commons.wikimedia.org/w/api.php?${new URLSearchParams({
          action: 'query',
          format: 'json',
          formatversion: '2',
          origin: '*',
          generator: 'search',
          gsrsearch: query,
          gsrnamespace: '6',
          gsrlimit: '6',
          prop: 'imageinfo',
          iiprop: 'url',
          iiurlwidth: '960'
        })}`
      ).catch((): Record<string, unknown> => ({}))
    ]).then(([summary, found, commons]) => {
      const all: string[] = []
      const add = (url: unknown) => {
        const clean = webUrl(url)
        if (clean && !SKIP.test(clean) && !all.includes(clean)) {
          all.push(clean)
        }
      }

      add((summary as { thumbnail?: { source?: string } }).thumbnail?.source)
      const pages = ((found as { query?: { pages?: Page[] } }).query?.pages ?? []).sort(
        (a, b) => (a.index ?? 0) - (b.index ?? 0)
      )
      for (const page of pages) {
        add(page.thumbnail?.source)
      }
      const files = ((commons as { query?: { pages?: Page[] } }).query?.pages ?? []).sort(
        (a, b) => (a.index ?? 0) - (b.index ?? 0)
      )
      for (const file of files) {
        add(file.thumbnail?.source ?? file.imageinfo?.[0]?.thumburl)
      }
      if (!all.length) {
        searches.delete(query)
      }

      return [...new Set(all)]
    })
    if (searches.size > 200) {
      const oldest = searches.keys().next().value
      if (oldest) {
        searches.delete(oldest)
      }
    }
    searches.set(query, request)
  }

  return request
}

/** Search results for `query`, or undefined while waiting. The query settles first: it may still be streaming. */
function useImageSearch(query: string | null): string[] | undefined {
  const [result, setResult] = useState<{ query: string; images: string[] } | null>(null)

  useEffect(() => {
    if (!query) {
      return
    }
    let active = true
    const timer = setTimeout(() => {
      void searchImages(query).then(images => {
        if (active) {
          setResult({ query, images })
        }
      })
    }, 500)

    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [query])

  return query && result?.query === query ? result.images : undefined
}

type PhotoProps = {
  query: string
  aspectRatio?: number | null
  radius?: unknown
  fit?: string | null
}

/** The site a link points at, without the leading www, or null. */
function siteOf(value: string): string | null {
  try {
    return new URL(value).host.replace(/^www\./, '') || null
  } catch {
    return null
  }
}

/** The best search result for query, moving on to the next when one fails to load. */
function Photo(props: PhotoProps) {
  const alt = typeof props.query === 'string' ? props.query.trim() : ''
  const [failed, setFailed] = useState<string[]>([])
  const [loaded, setLoaded] = useState<string | null>(null)
  const needSearch = alt.length > 2
  const found = useImageSearch(needSearch ? alt : null)
  const current = found?.find(url => !failed.includes(url))
  const settled = !current && (!needSearch || found !== undefined)
  const ratio =
    typeof props.aspectRatio === 'number' && props.aspectRatio > 0.2 && props.aspectRatio < 5
      ? props.aspectRatio
      : 1.5

  return (
    <div
      className={cx('iui-image', props.fit === 'contain' && 'is-contain', loaded === current && 'is-loaded')}
      style={{ aspectRatio: String(ratio), borderRadius: radius(props.radius) }}
    >
      {current ? (
        <img
          alt={alt}
          key={current}
          loading="lazy"
          onError={() => setFailed(list => [...list, current])}
          onLoad={() => setLoaded(current)}
          // A photo the browser already has can finish before React attaches onLoad. The
          // ref reads the element's own state at commit, so a cached photo still reports
          // loaded instead of shimmering until the wait gives up.
          ref={node => {
            if (node?.complete && node.naturalWidth > 0) {
              setLoaded(current)
            }
          }}
          referrerPolicy="no-referrer"
          src={current}
        />
      ) : settled ? (
        // A photo that never arrives is not an empty box: the reader sees what the
        // picture was meant to show, in words, so the answer still reads.
        <span className="iui-image-empty">
          <ImageIcon aria-hidden strokeWidth={1.5} />
          <span className="iui-image-empty-label">{alt || 'Photo'}</span>
        </span>
      ) : null}
    </div>
  )
}

type ProductSourceProps = {
  title: string
  source: string | null
  image: string | null
  radius?: unknown
}

/**
 * A product card: the picture the source page itself serves, the product name, the site
 * it came from, and a button that opens that page.
 *
 * The picture is the merchant's own, taken from the page the answer actually read, so it
 * shows the variant that page sells. When that page served none, the card keeps a tile of
 * the same size and says the photo is not available in one line. What it replaces is a
 * dashed empty box, which reads as a broken image rather than as a source.
 *
 * Nothing is guessed. An encyclopedia has one article per product family, so its photo
 * cannot show which variant this is, and a remembered URL can point at a page that has
 * since changed. No picture here means the page served none.
 */
function ProductSource({ title, source, image, radius: radiusProp }: ProductSourceProps) {
  const name = title || 'Product'
  const site = source ? siteOf(source) : null
  const [failedImage, setFailedImage] = useState<string | null>(null)
  // A failed load sticks to the URL that failed, not to the card: when a later turn hands the
  // same card a new picture, that picture gets its own chance to load.
  const picture = image && failedImage !== image ? image : null
  const note = source
    ? `${site ? `From ${site}` : 'From the source'}${picture ? '' : ' · photo not available'}`
    : 'No source yet'

  return (
    <div className="iui-product" style={{ borderRadius: radius(radiusProp) }}>
      <span className="iui-product-shot">
        {picture ? (
          <img
            alt={name}
            loading="lazy"
            onError={() => setFailedImage(picture)}
            referrerPolicy="no-referrer"
            src={picture}
          />
        ) : (
          <ImageIcon aria-hidden className="iui-product-shot-glyph" strokeWidth={1.5} />
        )}
      </span>
      <span className="iui-product-text">
        <span className="iui-product-title">{name}</span>
        <span className="iui-product-note">{note}</span>
      </span>
      {source ? (
        <a
          className="iui-product-open"
          href={source}
          onClick={event => handleExternalAnchorClick(event, source)}
          onAuxClick={event => handleExternalAnchorAuxClick(event, source)}
          rel="noreferrer"
          target="_blank"
        >
          Open source
        </a>
      ) : null}
    </div>
  )
}

const fit = z.enum(['cover', 'contain']).optional()

export const SearchImage = defineComponent({
  name: 'SearchImage',
  props: z.object({
    query: z.string(),
    aspectRatio: z.number().optional(),
    radius: radiusSchema.optional(),
    fit,
    image: z.string().optional(),
    kind: z.enum(['photo', 'product']).optional(),
    source: z.string().optional()
  }),
  description:
    'A real photo the app finds for query; it needs no URL and no tool. Name the exact thing in 2 to 4 words: "Belém Tower Lisbon", "pastel de nata", "Mount Rainier". Use one for every place, dish or thing with a look. Never for a product: pass kind: "product", source set to the page you read, and image set to the product picture that page itself served. Only use an image URL you actually read from that page in this turn. Never one from memory, a search result, or an encyclopedia: it may show a different variant. When the page served no picture, leave image out and the card keeps a neutral tile that says the photo is not available.',
  component: ({ props }) =>
    props.kind === 'product' ? (
      <ProductSource
        image={webUrl(props.image)}
        radius={props.radius}
        source={webUrl(props.source)}
        title={props.query}
      />
    ) : (
      <Photo {...props} />
    )
})

/* ── the copy action, from src/lib/actions.ts ──────────────────────────────── */

export const CopyToClipboard = defineAction({
  name: 'CopyToClipboard',
  description: 'Copy text to the clipboard, e.g. a shopping list built with @Join',
  params: z.object({ text: z.string() })
})

export const actions = [CopyToClipboard]

async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)

    return true
  } catch {
    // Clipboard API refused (no focus, insecure origin): the textarea route still works.
    const area = document.createElement('textarea')
    area.value = text
    area.setAttribute('readonly', '')
    area.style.cssText = 'position:fixed;opacity:0;pointer-events:none'
    document.body.append(area)
    area.select()
    const ok = document.execCommand('copy')
    area.remove()

    return ok
  }
}

/**
 * Runs this app's custom actions. Returns a promise of whether it worked, or null
 * when the event is not one of them (a built-in step the host handles).
 */
export function runLibraryAction(event: ActionEvent): Promise<boolean> | null {
  if (event.type === CopyToClipboard.name) {
    const text = (event.params as { text?: unknown }).text

    return typeof text === 'string' ? copy(text) : Promise.resolve(false)
  }

  return null
}

/** The package's own library plus these two, the way the demo's `src/lib/library.ts` does it. */
export function extendIntelligentUiLibrary(library: Library): Library {
  // `extend` is optional on the package's `Library` type; the published library always has it.
  return library.extend?.({
    components: { add: [SearchImage, MapView, MapMarker] },
    actions: { add: [CopyToClipboard] }
  }) ?? library
}
