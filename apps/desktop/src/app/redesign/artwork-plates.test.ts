// @vitest-environment jsdom
import { existsSync, readFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { type Artwork, type ArtworkMode, ARTWORKS } from './artwork'

/**
 * The plates are assets and CSS rules that only meet in the browser. These tests mount the real
 * sheet into a jsdom document, drive the root attributes the app writes, and read the cascade's
 * answer: a missing plate, a typo in an asset URL, or a rule that leaks into one theme fails here
 * instead of painting a blank canvas or another artwork.
 */

const SRC = resolve(process.cwd(), 'src')
const REDESIGN_DIR = resolve(SRC, 'app/redesign')
const SHEET = readFileSync(resolve(REDESIGN_DIR, 'portal-artwork.css'), 'utf8')

/** jsdom's CSS parser has no CSS nesting: hand it only the sheet's flat top-level rules. The dropped
 *  blocks are the nested accent palette and the wide-window @media overrides, neither of which these
 *  tests drive; every plate, thumbnail and default below is a flat top-level rule. */
function flatRules(css: string): string {
  let out = ''
  let index = 0

  while (index < css.length) {
    const open = css.indexOf('{', index)

    if (open < 0) {
      return out + css.slice(index)
    }

    let depth = 0
    let nested = false
    let close = open

    for (; close < css.length; close += 1) {
      if (css[close] === '{') {
        depth += 1
        nested ||= depth > 1
      } else if (css[close] === '}') {
        depth -= 1

        if (depth === 0) {
          break
        }
      }
    }

    if (!nested) {
      out += css.slice(index, close + 1)
    }

    index = close + 1
  }

  return out
}

/** The plate each theme paints for an artwork: light owns seven and reuses three dark files. */
const PLATES: Record<ArtworkMode, Readonly<Record<Artwork, string>>> = {
  dark: {
    ascend: 'artwork-ascend.avif',
    angel: 'artwork-angel.avif',
    cathedral: 'artwork-cathedral.avif',
    forest: 'artwork-forest.avif',
    karborn: 'artwork-karborn.avif',
    lattice: 'artwork-lattice.avif',
    sword: 'artwork-sword.avif',
    throne: 'artwork-throne.avif',
    vanilla: 'artwork-wing-ghost.avif',
    wing: 'artwork-wing.avif'
  },
  light: {
    ascend: 'artwork-ascend.avif',
    angel: 'artwork-angel-light.avif',
    cathedral: 'artwork-cathedral-light.avif',
    forest: 'artwork-forest-light.avif',
    karborn: 'artwork-karborn-light.avif',
    lattice: 'artwork-lattice-light.avif',
    sword: 'artwork-sword-light.avif',
    throne: 'artwork-throne-light.avif',
    vanilla: 'artwork-wing-ghost.avif',
    wing: 'artwork-wing.avif'
  }
}

const THUMBS: Record<ArtworkMode, Readonly<Record<Artwork, string>>> = {
  dark: {
    ascend: 'artwork-ascend-thumb.avif',
    angel: 'artwork-angel-thumb.avif',
    cathedral: 'artwork-cathedral-thumb.avif',
    forest: 'artwork-forest-thumb.avif',
    karborn: 'artwork-karborn-thumb.avif',
    lattice: 'artwork-lattice-thumb.avif',
    sword: 'artwork-sword-thumb.avif',
    throne: 'artwork-throne-thumb.avif',
    vanilla: 'artwork-wing-ghost-thumb.avif',
    wing: 'artwork-wing-thumb.avif'
  },
  light: {
    ascend: 'artwork-ascend-thumb.avif',
    angel: 'artwork-angel-light-thumb.avif',
    cathedral: 'artwork-cathedral-light-thumb.avif',
    forest: 'artwork-forest-light-thumb.avif',
    karborn: 'artwork-karborn-light-thumb.avif',
    lattice: 'artwork-lattice-light-thumb.avif',
    sword: 'artwork-sword-light-thumb.avif',
    throne: 'artwork-throne-light-thumb.avif',
    vanilla: 'artwork-wing-ghost-thumb.avif',
    wing: 'artwork-wing-thumb.avif'
  }
}

/** The seven artworks Figma drew only in dark: each owns a `-light.avif` plate. */
const OWN_LIGHT_PLATES = ARTWORKS.filter(artwork => PLATES.light[artwork].endsWith('-light.avif'))

/** The six dark engravings that get a second, screened pass; Karborn already blends with `screen`. */
const DARK_SCREENED = ['cathedral', 'forest', 'angel', 'sword', 'throne', 'lattice'] as const

const cssVar = (name: string, element: Element = document.documentElement): string =>
  window.getComputedStyle(element).getPropertyValue(name).trim()

function urlOf(value: string): string | null {
  const match = /url\(\s*(['"]?)([^'")]+)\1\s*\)/.exec(value)

  return match ? match[2].trim() : null
}

function assetFile(url: string): string {
  return resolve(REDESIGN_DIR, url)
}

function expectRealAsset(url: string): void {
  const file = assetFile(url)

  expect(existsSync(file), `${url} exists`).toBe(true)
  expect(statSync(file).size, `${url} is not empty`).toBeGreaterThan(0)

  const head = readFileSync(file).subarray(0, 12)

  if (url.endsWith('.avif')) {
    expect(head.subarray(4, 8).toString('latin1'), `${url} is an AVIF`).toBe('ftyp')
    expect(head.subarray(8, 12).toString('latin1'), `${url} is an AVIF`).toMatch(/^avi[fs]$/)
  } else if (url.endsWith('.png')) {
    expect(head.subarray(0, 8).toString('hex'), `${url} is a PNG`).toBe('89504e470d0a1a0a')
  }
}

function setRoot(mode: ArtworkMode, artwork: Artwork | string | null, customSkin = false): void {
  const root = document.documentElement

  root.classList.toggle('dark', mode === 'dark')
  root.toggleAttribute('data-custom-skin', customSkin)

  if (artwork === null) {
    root.removeAttribute('data-artwork-dark')
    root.removeAttribute('data-artwork-light')
  } else {
    root.setAttribute('data-artwork-dark', artwork)
    root.setAttribute('data-artwork-light', artwork)
  }
}

function mountCard(artwork: Artwork): HTMLElement {
  document.body.innerHTML = ''
  const card = document.createElement('div')
  card.className = 'discovery-artwork'
  card.dataset.artwork = artwork
  document.body.append(card)

  return card
}

beforeEach(() => {
  document.head.innerHTML = ''
  document.body.innerHTML = ''
  const style = document.createElement('style')
  style.textContent = flatRules(SHEET)
  document.head.append(style)
  document.documentElement.setAttribute('data-shell', 'portal')
})

afterEach(() => {
  const root = document.documentElement

  root.className = ''
  for (const attribute of ['data-shell', 'data-artwork-dark', 'data-artwork-light', 'data-custom-skin'] as const) {
    root.removeAttribute(attribute)
  }

  document.head.innerHTML = ''
  document.body.innerHTML = ''
})

describe('the assets the artwork sheet names', () => {
  it('only names files that exist, are non-empty and carry their format magic', () => {
    const clean = SHEET.replace(/\/\*[\s\S]*?\*\//g, '')
    const urls = new Set([...clean.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g)].map(match => match[2]))

    expect(urls.size).toBeGreaterThan(20)
    for (const url of urls) {
      expectRealAsset(url)
    }
  })

  it('has a plate and a picker thumbnail on disk for every artwork in every theme', () => {
    for (const artwork of ARTWORKS) {
      for (const mode of ['dark', 'light'] as const) {
        expectRealAsset(`../../assets/${PLATES[mode][artwork]}`)
        expectRealAsset(`../../assets/${THUMBS[mode][artwork]}`)
      }
    }
  })

  it('names only known artworks in its artwork selectors', () => {
    const named = new Set([...SHEET.matchAll(/\[data-artwork-(?:dark|light)='([^']+)'\]/g)].map(match => match[1]))

    expect([...named].sort()).toEqual([...ARTWORKS, 'none'].sort())
  })
})

describe('the plate each artwork paints', () => {
  it('has seven light plates of their own, one per dark-only artwork', () => {
    expect(OWN_LIGHT_PLATES).toEqual(['cathedral', 'forest', 'angel', 'sword', 'throne', 'lattice', 'karborn'])
  })

  it.each(ARTWORKS)('%s paints its own plate in dark and in light', artwork => {
    for (const mode of ['dark', 'light'] as const) {
      setRoot(mode, artwork)

      const url = urlOf(cssVar('--artwork-image'))

      expect(url, `${mode} ${artwork} plate`).toBe(`../../assets/${PLATES[mode][artwork]}`)
      expectRealAsset(url!)
      expect(cssVar('--artwork-w'), `${mode} ${artwork} width`).not.toBe('')
      expect(cssVar('--artwork-h'), `${mode} ${artwork} height`).not.toBe('')
    }
  })

  it.each(OWN_LIGHT_PLATES)('%s light lays the shared onboarding square on warm paper, multiplied', artwork => {
    setRoot('light', artwork)

    expect(cssVar('--artwork-image-blend')).toBe('multiply')
    expect(cssVar('--artwork-x')).toBe('-5')
    expect(cssVar('--artwork-y')).toBe('-205')
    expect(cssVar('--artwork-w')).toBe('1280')
    expect(cssVar('--artwork-h')).toBe('1280')
    expect(cssVar('--portal-surface-canvas')).toBe('var(--portal-artwork-ground-paper)')
    expect(cssVar('--artwork-over')).toContain('6%')
    // The second screen pass belongs to the dark plates only.
    expect(cssVar('--artwork-image-again')).toBe('linear-gradient(transparent)')
    expect(cssVar('--artwork-image-again-blend')).toBe('normal')
  })

  it('keeps light Wing on its own plate and geometry, multiplied and veiled back 18%', () => {
    setRoot('light', 'wing')

    expect(urlOf(cssVar('--artwork-image'))).toBe('../../assets/artwork-wing.avif')
    expect(cssVar('--artwork-image-blend')).toBe('multiply')
    expect(cssVar('--artwork-x')).toBe('-169.09')
    expect(cssVar('--artwork-y')).toBe('-307.08')
    expect(cssVar('--artwork-w')).toBe('1548.18')
    expect(cssVar('--artwork-h')).toBe('1548.18')
    expect(cssVar('--artwork-over')).toContain('18%')
  })

  it('keeps the light plates off custom skins, which paint no artwork', () => {
    for (const mode of ['dark', 'light'] as const) {
      setRoot(mode, 'cathedral', true)

      expect(cssVar('--artwork-image')).toBe('linear-gradient(transparent)')
      expect(cssVar('--artwork-x')).toBe('0')
      expect(cssVar('--artwork-y')).toBe('0')
      expect(cssVar('--artwork-w')).toBe('1280')
      expect(cssVar('--artwork-h')).toBe('880')
    }
  })

  it('keeps a valid fallback paint stack when the artwork attribute is missing or unknown', () => {
    for (const mode of ['dark', 'light'] as const) {
      for (const artwork of [null, 'retired']) {
        setRoot(mode, artwork)

        expect(cssVar('--artwork-image'), `${mode} ${artwork}`).toBe('linear-gradient(transparent)')
        expect(cssVar('--artwork-x'), `${mode} ${artwork}`).toBe('0')
        expect(cssVar('--artwork-y'), `${mode} ${artwork}`).toBe('0')
        expect(cssVar('--artwork-w'), `${mode} ${artwork}`).toBe('1280')
        expect(cssVar('--artwork-h'), `${mode} ${artwork}`).toBe('880')
        expect(cssVar('--artwork-paint'), `${mode} ${artwork} paint`).not.toBe('')
        expect(cssVar('--artwork-blend'), `${mode} ${artwork} blend`).not.toBe('')
      }
    }
  })

  it.each(DARK_SCREENED)('%s gets the screened second pass and the thinner stage veil in dark only', artwork => {
    setRoot('dark', artwork)
    expect(cssVar('--artwork-image-again')).toBe('var(--artwork-image)')
    expect(cssVar('--artwork-image-again-blend')).toBe('screen')
    expect(cssVar('--portal-surface-stage-veil')).toContain('68%')

    setRoot('light', artwork)
    expect(cssVar('--artwork-image-again')).toBe('linear-gradient(transparent)')
    expect(cssVar('--portal-surface-stage-veil')).not.toContain('68%')
  })

  it('leaves Karborn and the photo plates without the dark second pass and thinner veil', () => {
    for (const artwork of ['karborn', 'ascend', 'wing'] as const) {
      setRoot('dark', artwork)
      expect(cssVar('--artwork-image-again'), artwork).toBe('linear-gradient(transparent)')
      expect(cssVar('--artwork-image-again-blend'), artwork).toBe('normal')
      expect(cssVar('--portal-surface-stage-veil'), artwork).toBe('')
    }
  })

  it('keeps the custom skin off the dark second pass and thinner veil too', () => {
    setRoot('dark', 'cathedral', true)

    expect(cssVar('--artwork-image-again')).toBe('linear-gradient(transparent)')
    expect(cssVar('--artwork-image-again-blend')).toBe('normal')
    expect(cssVar('--portal-surface-stage-veil')).toBe('')
  })
})

describe('the picker thumbnail each artwork shows', () => {
  it.each(ARTWORKS)('%s shows its own thumbnail in dark and in light', artwork => {
    const card = mountCard(artwork)

    for (const mode of ['dark', 'light'] as const) {
      setRoot(mode, artwork)

      const url = urlOf(cssVar('--discovery-artwork-image', card))

      expect(url, `${mode} ${artwork} thumbnail`).toBe(`../../assets/${THUMBS[mode][artwork]}`)
      expectRealAsset(url!)
    }
  })

  it('keeps the light Karborn card on paper with a normal blend, not the dark screen pass', () => {
    const card = mountCard('karborn')

    setRoot('dark', 'karborn')
    expect(cssVar('--discovery-artwork-blend', card)).toBe('screen')

    setRoot('light', 'karborn')
    expect(cssVar('--discovery-artwork-blend', card)).toBe('normal')
    expect(cssVar('background-color', card)).toBe('var(--portal-artwork-ground-light)')
  })

  it('keeps the light Vanilla card differenced and the light Ascend card on white', () => {
    const vanilla = mountCard('vanilla')
    setRoot('light', 'vanilla')
    expect(cssVar('--discovery-artwork-blend', vanilla)).toBe('difference')
    expect(cssVar('background-color', vanilla)).toBe('var(--portal-artwork-ground-light)')

    const ascend = mountCard('ascend')
    setRoot('light', 'ascend')
    expect(cssVar('background-color', ascend)).toBe('var(--portal-artwork-ground-light)')
  })
})
