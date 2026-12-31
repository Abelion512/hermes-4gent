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

import { handleExternalAnchorAuxClick, handleExternalAnchorClick } from '@/lib/external-open'

import { SearchImage } from './intelligent-ui-extensions'

vi.mock('@/lib/external-open', () => ({
  handleExternalAnchorAuxClick: vi.fn(),
  handleExternalAnchorClick: vi.fn()
}))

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
  const IMAGE = 'https://p16-images-sign-sg.tokopedia-static.net/iphone-16-128.jpg'
  const SOURCE = 'https://www.tokopedia.com/putra-group/iphone-16-128gb'

  it('shows the picture the source page serves, with the site it came from', () => {
    const { container, getByText } = draw({
      image: IMAGE,
      kind: 'product',
      query: 'iPhone 16 128GB Black',
      source: SOURCE
    })

    expect(fetch).not.toHaveBeenCalled()
    expect(container.querySelector('.iui-image')).toBeNull()

    const shot = container.querySelector('.iui-product-shot img')
    expect(shot?.getAttribute('src')).toBe(IMAGE)
    expect(shot?.getAttribute('referrerpolicy')).toBe('no-referrer')

    expect(getByText('iPhone 16 128GB Black')).not.toBeNull()
    expect(getByText('From tokopedia.com')).not.toBeNull()
    expect(getByText('Open source').getAttribute('href')).toBe(SOURCE)
  })

  it('keeps a tile of the same size and says so when the page served no picture', () => {
    const { container, getByText } = draw({
      kind: 'product',
      query: 'iPhone 16 Plus 128GB',
      source: SOURCE
    })

    expect(fetch).not.toHaveBeenCalled()
    expect(container.querySelector('.iui-product-shot img')).toBeNull()
    expect(container.querySelector('.iui-product-shot-glyph')).not.toBeNull()
    expect(getByText('From tokopedia.com · photo not available')).not.toBeNull()
    expect(getByText('Open source')).not.toBeNull()
  })

  it('says there is no source yet, and offers no button, when a product has neither', () => {
    const { container, getByText } = draw({ kind: 'product', query: 'iPhone 16 Plus 128GB' })

    expect(getByText('No source yet')).not.toBeNull()
    expect(container.querySelector('.iui-product-shot-glyph')).not.toBeNull()
    expect(container.querySelector('a')).toBeNull()
  })

  it('drops a picture that fails to load, back to the neutral tile', () => {
    const { container, getByText } = draw({
      image: IMAGE,
      kind: 'product',
      query: 'iPhone 16 128GB Black',
      source: SOURCE
    })

    fireEvent.error(container.querySelector('.iui-product-shot img') as Element)

    expect(container.querySelector('.iui-product-shot img')).toBeNull()
    expect(getByText('From tokopedia.com · photo not available')).not.toBeNull()
  })


  it('sends a middle-click through the external opener too', () => {
    const { getByText } = draw({
      image: IMAGE,
      kind: 'product',
      query: 'iPhone 16 128GB Black',
      source: SOURCE
    })

    fireEvent(getByText('Open source'), new MouseEvent('auxclick', { bubbles: true, button: 1 }))

    expect(handleExternalAnchorAuxClick).toHaveBeenCalledTimes(1)
    expect((handleExternalAnchorAuxClick as unknown as ReturnType<typeof vi.fn>).mock.calls[0][1]).toBe(SOURCE)

    fireEvent.click(getByText('Open source'))
    expect(handleExternalAnchorClick).toHaveBeenCalledTimes(1)
  })

  it('gives a new picture its own chance after the first one failed', () => {
    const NEXT = 'https://cdn.example/iphone-16-black.jpg'
    const props = { image: IMAGE, kind: 'product', query: 'iPhone 16 128GB Black', source: SOURCE }
    const { container, rerender } = draw(props)

    fireEvent.error(container.querySelector('.iui-product-shot img') as Element)
    expect(container.querySelector('.iui-product-shot img')).toBeNull()

    rerender(<Photo props={{ ...props, image: NEXT } as never} renderNode={() => null} />)

    expect(container.querySelector('.iui-product-shot img')?.getAttribute('src')).toBe(NEXT)
  })

  it('still finds a photo for a place, from the encyclopedia it always used', async () => {
    const { container, queryByText } = draw({ query: 'Belém Tower Lisbon' })

    await waitFor(() => expect(container.querySelector('img')).not.toBeNull(), { timeout: 3000 })

    expect(container.querySelector('img')?.getAttribute('src')).toBe(PHOTO)
    expect(queryByText('From tokopedia.com')).toBeNull()
    expect(container.querySelector('.iui-product')).toBeNull()
    expect(String((fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0])).toContain(
      'en.wikipedia.org'
    )
  })

  it('refuses an image or source that is not an absolute http(s) URL', () => {
    const { container, getByText } = draw({
      image: 'javascript:alert(1)',
      kind: 'product',
      query: 'iPhone 16 128GB',
      source: 'javascript:alert(1)'
    })

    expect(container.querySelector('a')).toBeNull()
    expect(container.querySelector('.iui-product-shot img')).toBeNull()
    expect(getByText('No source yet')).not.toBeNull()
  })
})
