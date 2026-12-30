// @vitest-environment jsdom
/**
 * A product never gets a searched photo, and never gets an empty picture box either.
 *
 * The encyclopedia has one article per product family: asked for "iPhone 16 Plus"
 * the Wikipedia REST API answers with the iPhone 16 article, and "iPhone 16 Pro Max"
 * with the iPhone 16 Pro one, so a searched photo cannot show which variant it
 * belongs to. `kind: "product"` therefore skips the lookup entirely.
 *
 * What it draws instead is a source card: the site's own icon, the product name, one
 * line that says the photo was not checked, and a button that opens the source. With
 * no source at all the same card says "No source yet" and carries no button. The empty
 * box it replaced read as a broken image rather than as a source.
 *
 * A place keeps its photo, which this file also checks, so the product rule is a
 * narrow exception and not a quiet removal of every photo.
 */
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { SearchImage } from './intelligent-ui-extensions'

const Photo = SearchImage.component

function draw(props: Record<string, unknown>) {
  return render(<Photo props={props as never} renderNode={() => null} />)
}

const PHOTO = 'https://upload.wikimedia.org/wikipedia/commons/thumb/tower.jpg'

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)

      // The article summary is the first pool; the two search endpoints stay empty.
      const body = url.includes('/page/summary/') ? { thumbnail: { source: PHOTO } } : {}

      return { ok: true, json: async () => body } as Response
    })
  )
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('SearchImage', () => {
  it('draws a source card for a product: site icon, name, one line, and the way out', () => {
    const source = 'https://shop.example/iphone-16-pro-max-256'
    const { container, getByText } = draw({
      query: 'iPhone 16 Pro Max 256 GB natural titanium',
      kind: 'product',
      source
    })

    expect(fetch).not.toHaveBeenCalled()
    // No picture box, and no encyclopedia photo: the card is the whole thing.
    expect(container.querySelector('.iui-image')).toBeNull()

    expect(getByText('iPhone 16 Pro Max 256 GB natural titanium')).not.toBeNull()
    expect(getByText('Photo not checked · shop.example')).not.toBeNull()

    // The icon is the site's own, asked for with no referrer.
    const icon = container.querySelector('.iui-product-mark img')
    expect(icon?.getAttribute('src')).toBe('https://shop.example/favicon.ico')
    expect(icon?.getAttribute('referrerpolicy')).toBe('no-referrer')

    const button = getByText('Open source')
    expect(button.tagName).toBe('A')
    expect(button.getAttribute('href')).toBe(source)
    expect(button.getAttribute('target')).toBe('_blank')
  })

  it('keeps the card and says there is no source yet when a product has none', () => {
    const { container, getByText } = draw({ query: 'iPhone 16 Plus 128 GB', kind: 'product' })

    expect(fetch).not.toHaveBeenCalled()
    expect(getByText('iPhone 16 Plus 128 GB')).not.toBeNull()
    expect(getByText('No source yet')).not.toBeNull()
    expect(container.querySelector('.iui-product')).not.toBeNull()
    expect(container.querySelector('a')).toBeNull()
    expect(container.querySelector('img')).toBeNull()
  })

  it('falls back to the site letter when the site has no icon', () => {
    const { container, getByText } = draw({
      query: 'iPhone 16 128 GB',
      kind: 'product',
      source: 'https://shop.example/iphone-16'
    })

    const icon = container.querySelector('.iui-product-mark img')
    expect(icon).not.toBeNull()
    fireEvent.error(icon as Element)

    expect(container.querySelector('.iui-product-mark img')).toBeNull()
    expect(container.querySelector('.iui-product-mark-letter')?.textContent).toBe('S')
    // The card itself is unchanged: only the icon degraded.
    expect(getByText('Open source')).not.toBeNull()
  })

  it('still finds a photo for a place, from the encyclopedia it always used', async () => {
    const { container, queryByText } = draw({ query: 'Belém Tower Lisbon' })

    await waitFor(() => expect(container.querySelector('img')).not.toBeNull(), { timeout: 3000 })

    expect(container.querySelector('img')?.getAttribute('src')).toBe(PHOTO)
    expect(queryByText('Photo not checked')).toBeNull()
    expect(container.querySelector('.iui-product')).toBeNull()
    expect(String((fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0])).toContain(
      'en.wikipedia.org'
    )
  })

  it('refuses a source that is not an absolute http(s) URL', () => {
    const { container, getByText } = draw({
      query: 'iPhone 16 128 GB',
      kind: 'product',
      source: 'javascript:alert(1)'
    })

    expect(container.querySelector('a')).toBeNull()
    expect(getByText('No source yet')).not.toBeNull()
  })
})
