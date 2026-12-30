// @vitest-environment jsdom
/**
 * A product never gets a searched photo.
 *
 * The encyclopedia has one article per product family: asked for "iPhone 16 Plus"
 * the Wikipedia REST API answers with the iPhone 16 article, and "iPhone 16 Pro Max"
 * with the iPhone 16 Pro one, so a searched photo cannot show which variant it
 * belongs to. `kind: "product"` therefore skips the lookup entirely: the card says
 * what the photo would have shown and links the source the answer cites.
 *
 * A place keeps its photo, which is what this file also checks, so the product rule
 * is a narrow exception and not a quiet removal of every photo.
 */
import { cleanup, render, waitFor } from '@testing-library/react'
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
  it('never searches an encyclopedia for a product, and links its source instead', async () => {
    const source = 'https://shop.example/iphone-16-pro-max-256'
    const { container, getByText } = draw({
      query: 'iPhone 16 Pro Max 256 GB natural titanium',
      kind: 'product',
      source
    })

    expect(fetch).not.toHaveBeenCalled()
    expect(getByText('No verified photo')).not.toBeNull()
    expect(container.querySelector('img')).toBeNull()

    const link = container.querySelector('a')
    expect(link?.getAttribute('href')).toBe(source)
    expect(link?.textContent).toBe('Source')
  })

  it('shows the placeholder without a link when a product has no source', () => {
    const { container, getByText } = draw({ query: 'iPhone 16 Plus 128 GB', kind: 'product' })

    expect(fetch).not.toHaveBeenCalled()
    expect(getByText('No verified photo')).not.toBeNull()
    expect(container.querySelector('a')).toBeNull()
  })

  it('still finds a photo for a place, from the encyclopedia it always used', async () => {
    const { container, queryByText } = draw({ query: 'Belém Tower Lisbon' })

    await waitFor(() => expect(container.querySelector('img')).not.toBeNull(), { timeout: 3000 })

    expect(container.querySelector('img')?.getAttribute('src')).toBe(PHOTO)
    expect(queryByText('No verified photo')).toBeNull()
    expect(String((fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0])).toContain(
      'en.wikipedia.org'
    )
  })

  it('refuses a source that is not an absolute http(s) URL', () => {
    const { container } = draw({
      query: 'iPhone 16 128 GB',
      kind: 'product',
      source: 'javascript:alert(1)'
    })

    expect(container.querySelector('a')).toBeNull()
  })
})
