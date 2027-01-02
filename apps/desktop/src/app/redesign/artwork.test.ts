// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { $shellChoice } from '@/store/shell-variant'

import {
  $artworkChoice,
  $paintedArtwork,
  appearanceArtBucket,
  type Artwork,
  ARTWORK_CHOICE_KEY,
  ARTWORK_KEY,
  artworkForLaunch,
  artworkForMode,
  type ArtworkMode,
  ARTWORKS,
  artworksFor,
  chooseArtwork,
  installArtworkAttributes,
  nextArtwork,
  setArtworkShown
} from './artwork'

function launches(mode: ArtworkMode, count: number): Artwork[] {
  let stored: unknown = null
  const seen: Artwork[] = []

  for (let index = 0; index < count; index += 1) {
    const launch = artworkForLaunch(stored, `launch-${index}`, mode)

    seen.push(launch.artwork)
    stored = JSON.parse(JSON.stringify(launch))
  }

  return seen
}

describe('the launch rotation', () => {
  it('walks every dark artwork in Figma order, then starts over', () => {
    expect(launches('dark', 11)).toEqual([...ARTWORKS, 'ascend'])
  })

  it('walks every light artwork too, now that each one has a light plate', () => {
    expect(launches('light', 11)).toEqual([...ARTWORKS, 'ascend'])
  })

  it('never paints the same artwork on two launches in a row, even across a theme change', () => {
    let stored: unknown = null
    let previous: Artwork | null = null

    for (let index = 0; index < 12; index += 1) {
      const launch = artworkForLaunch(stored, `launch-${index}`, index % 3 === 0 ? 'light' : 'dark')

      expect(launch.artwork).not.toBe(previous)
      previous = launch.artwork
      stored = launch
    }
  })

  it('keeps the pick for every window of one launch', () => {
    const first = artworkForLaunch({ launch: 'old', artwork: 'angel' }, 'now', 'dark')

    expect(first.artwork).toBe('sword')
    expect(artworkForLaunch(first, 'now', 'dark')).toEqual(first)
  })

  it('starts the cycle over from an unreadable record', () => {
    expect(artworkForLaunch({ launch: 'old', artwork: 'retired' }, 'now', 'dark').artwork).toBe('ascend')
    expect(artworkForLaunch('garbage', 'now', 'light').artwork).toBe('ascend')
  })

  it('walks every artwork once from every starting point and wraps around in both modes', () => {
    for (const mode of ['dark', 'light'] as const) {
      expect(ARTWORKS.map((_, step) => nextArtwork(step === 0 ? null : ARTWORKS[step - 1], mode))).toEqual(ARTWORKS)

      for (const start of ARTWORKS) {
        const walked: Artwork[] = []
        let current: Artwork = start

        for (let step = 0; step < ARTWORKS.length; step += 1) {
          current = nextArtwork(current, mode)
          walked.push(current)
        }

        expect(walked, `${mode} from ${start}`).toContain(start)
        expect(new Set(walked).size, `${mode} from ${start}`).toBe(ARTWORKS.length)
        expect(current, `${mode} from ${start}`).toBe(start)
      }
    }
  })

  it('falls back to the cycle start for a previous artwork outside the set', () => {
    for (const mode of ['dark', 'light'] as const) {
      expect(nextArtwork('retired' as Artwork, mode)).toBe('ascend')
      expect(nextArtwork(null, mode)).toBe('ascend')
    }
  })

  it('maps every artwork to itself in both themes and an unknown pick to a real artwork', () => {
    for (const artwork of ARTWORKS) {
      for (const mode of ['dark', 'light'] as const) {
        expect(artworkForMode(artwork, mode)).toBe(artwork)
        expect(artworksFor(mode)).toContain(artwork)
      }
    }

    expect(artworkForMode('retired' as Artwork, 'light')).toBe('ascend')
    expect(artworkForMode('retired' as Artwork, 'dark')).toBe('ascend')
  })

  it('reads every unusable stored launch as a fresh start instead of trusting it', () => {
    const unreadable: unknown[] = [
      undefined,
      null,
      0,
      42,
      Number.NaN,
      true,
      '',
      'garbage',
      [],
      ['ascend'],
      {},
      { launch: 'now' },
      { artwork: 'wing' },
      { launch: 'now', artwork: 'retired' },
      { launch: 'now', artwork: null },
      { launch: 'now', artwork: 7 },
      { launch: 'now', artwork: ['wing'] },
      { launch: 7, artwork: 'wing' }
    ]

    for (const stored of unreadable) {
      const launch = artworkForLaunch(stored, 'now', 'light')

      expect(ARTWORKS, JSON.stringify(stored)).toContain(launch.artwork)
      expect(launch.launch).toBe('now')
    }

    // A record with this launch's id but no known artwork starts over; without the id, the cycle advances.
    expect(artworkForLaunch({ launch: 'now', artwork: 'retired' }, 'now', 'light').artwork).toBe('ascend')
    expect(artworkForLaunch({ artwork: 'wing' }, 'now', 'dark').artwork).toBe('karborn')
    expect(artworkForLaunch({ launch: 'old', artwork: 'wing' }, 'now', 'light').artwork).toBe('karborn')
    // Only a known artwork carrying this launch's id keeps its pick.
    expect(artworkForLaunch({ launch: 'now', artwork: 'wing' }, 'now', 'light')).toEqual({
      launch: 'now',
      artwork: 'wing'
    })
  })

  it('stress: thousands of launches across theme flips stay exhaustive and never repeat', () => {
    let seed = 0x5eed
    const next = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0

      return seed / 0x100000000
    }

    let stored: unknown = null
    let previous: Artwork | null = null
    const seen = new Set<Artwork>()

    for (let index = 0; index < 5000; index += 1) {
      const mode: ArtworkMode = next() < 0.5 ? 'light' : 'dark'
      const launch = artworkForLaunch(stored, 'launch-' + index, mode)

      expect(ARTWORKS, 'launch ' + index).toContain(launch.artwork)
      expect(launch.artwork, 'launch ' + index).not.toBe(previous)
      expect(launch.launch, 'launch ' + index).toBe('launch-' + index)
      seen.add(launch.artwork)
      previous = launch.artwork
      stored = JSON.parse(JSON.stringify(launch))

      // Another window of the same launch keeps the pick whichever theme it resolves in.
      const sibling = artworkForLaunch(stored, 'launch-' + index, mode === 'dark' ? 'light' : 'dark')

      expect(sibling, 'launch ' + index + ' sibling').toEqual(launch)
    }

    expect(seen.size).toBe(ARTWORKS.length)
  })

  it('keeps a pick in both themes, every artwork now having a plate in each', () => {
    expect(artworkForMode('vanilla', 'light')).toBe('vanilla')
    expect(artworkForMode('ascend', 'light')).toBe('ascend')
    expect(artworkForMode('wing', 'light')).toBe('wing')
    expect(artworkForMode('angel', 'light')).toBe('angel')
    expect(artworkForMode('throne', 'light')).toBe('throne')
    expect(artworkForMode('karborn', 'light')).toBe('karborn')
    expect(artworkForMode('karborn', 'dark')).toBe('karborn')
    expect(nextArtwork('karborn', 'dark')).toBe('vanilla')
  })
})

describe('installArtworkAttributes', () => {
  let root: HTMLElement

  let dispose = () => {}

  beforeEach(() => {
    root = document.createElement('html')
    localStorage.clear()
    localStorage.setItem('hermes-boot-color-scheme', 'dark')
    // Rotation tests explicitly opt into launch rotation (null); fresh installs default to NO_ARTWORK.
    $artworkChoice.set(null)
  })

  afterEach(() => {
    dispose()
    $shellChoice.set(null)
    $artworkChoice.set('none')
    localStorage.clear()
  })

  it('defaults to no background on a fresh install without touching the rotation', async () => {
    vi.resetModules()
    const fresh = await import('./artwork')
    const { $shellChoice: freshShell } = await import('@/store/shell-variant')
    freshShell.set(true)
    const disposeFresh = fresh.installArtworkAttributes(root)

    expect(fresh.$artworkChoice.get()).toBe('none')
    expect(root.dataset.artworkDark).toBe('none')
    expect(root.dataset.artworkLight).toBe('none')
    expect(localStorage.getItem(ARTWORK_KEY)).toBeNull()
    disposeFresh()
    freshShell.set(null)
  })

  it('names the launch artwork for both themes before the first paint, and records the launch', () => {
    localStorage.setItem(ARTWORK_KEY, JSON.stringify({ launch: 'previous-launch', artwork: 'wing' }))
    dispose = installArtworkAttributes(root)

    expect(root.dataset.artworkDark).toBe('karborn')
    expect(root.dataset.artworkLight).toBe('karborn')
    expect(JSON.parse(localStorage.getItem(ARTWORK_KEY) ?? 'null')).toMatchObject({ artwork: 'karborn' })
  })

  it('gives a second window of the same launch the same artwork', () => {
    dispose = installArtworkAttributes(root)
    const first = root.dataset.artworkDark
    const second = document.createElement('html')
    const disposeSecond = installArtworkAttributes(second)

    expect(second.dataset.artworkDark).toBe(first)
    disposeSecond()
  })

  it('advances in the theme the window opens in', () => {
    localStorage.setItem('hermes-boot-color-scheme', 'light')
    localStorage.setItem(ARTWORK_KEY, JSON.stringify({ launch: 'previous-launch', artwork: 'vanilla' }))
    dispose = installArtworkAttributes(root)

    expect(root.dataset.artworkLight).toBe('ascend')
  })

  it('leaves classic windows without artwork and without touching the rotation', () => {
    $shellChoice.set(false)
    dispose = installArtworkAttributes(root)

    expect(root.dataset.artworkDark).toBeUndefined()
    expect(localStorage.getItem(ARTWORK_KEY)).toBeNull()

    $shellChoice.set(true)
    expect(root.dataset.artworkDark).toBe('ascend')
    $shellChoice.set(false)
    expect(root.dataset.artworkDark).toBeUndefined()
  })

  it('paints a chosen artwork at once, in both themes, and keeps the choice', () => {
    dispose = installArtworkAttributes(root)
    chooseArtwork('karborn')

    // Both themes draw Karborn now, so a pick paints itself in each.
    expect(root.dataset.artworkDark).toBe('karborn')
    expect(root.dataset.artworkLight).toBe('karborn')
    expect($paintedArtwork.get()).toEqual({ dark: 'karborn', light: 'karborn' })
    expect(localStorage.getItem(ARTWORK_CHOICE_KEY)).toBe('karborn')
  })

  it('beats the rotation on every later launch, which it leaves where it was', async () => {
    localStorage.setItem(ARTWORK_KEY, JSON.stringify({ launch: 'previous-launch', artwork: 'wing' }))
    localStorage.setItem(ARTWORK_CHOICE_KEY, 'ascend')
    vi.resetModules()
    const fresh = await import('./artwork')
    const { $shellChoice: freshShell } = await import('@/store/shell-variant')
    freshShell.set(true)
    const disposeFresh = fresh.installArtworkAttributes(root)

    expect(root.dataset.artworkDark).toBe('ascend')
    expect(root.dataset.artworkLight).toBe('ascend')
    expect(JSON.parse(localStorage.getItem(ARTWORK_KEY) ?? 'null')).toEqual({
      launch: 'previous-launch',
      artwork: 'wing'
    })
    disposeFresh()
    freshShell.set(null)
  })

  it('paints no artwork when it is turned off, in both themes, without spending a launch pick', () => {
    $artworkChoice.set('none')
    dispose = installArtworkAttributes(root)

    expect(root.dataset.artworkDark).toBe('none')
    expect(root.dataset.artworkLight).toBe('none')
    expect($paintedArtwork.get()).toEqual({ dark: 'none', light: 'none' })
    expect(localStorage.getItem(ARTWORK_KEY)).toBeNull()
  })

  it('turns the artwork off and back on: on again, the launches rotate and survive reload', async () => {
    dispose = installArtworkAttributes(root)
    const launchPick = root.dataset.artworkDark

    setArtworkShown(false)
    expect(root.dataset.artworkDark).toBe('none')
    expect(localStorage.getItem(ARTWORK_CHOICE_KEY)).toBe('none')

    setArtworkShown(true)
    expect(root.dataset.artworkDark).toBe(launchPick)
    expect(localStorage.getItem(ARTWORK_CHOICE_KEY)).toBe('rotate')

    // Simulate reload: rotating preference must survive instead of snapping back to 'none'.
    vi.resetModules()
    const fresh = await import('./artwork')
    const { $shellChoice: freshShell } = await import('@/store/shell-variant')
    freshShell.set(true)
    const disposeFresh = fresh.installArtworkAttributes(root)

    expect(fresh.$artworkChoice.get()).toBe('rotate')
    expect(root.dataset.artworkDark).not.toBe('none')
    disposeFresh()
    freshShell.set(null)
  })
  // What a build without the "none" choice does with one stored by a build that has it (a revert,
  // or an older client reading the synced preference): any value it does not know is no choice.
  it('reads a stored choice it does not know as no background', async () => {
    localStorage.setItem(ARTWORK_CHOICE_KEY, 'no-such-artwork')
    vi.resetModules()
    const fresh = await import('./artwork')
    const { $shellChoice: freshShell } = await import('@/store/shell-variant')
    freshShell.set(true)
    const disposeFresh = fresh.installArtworkAttributes(root)

    expect(fresh.$artworkChoice.get()).toBe('none')
    expect(root.dataset.artworkDark).toBe('none')
    disposeFresh()
    freshShell.set(null)
  })

  it('starts over when the stored launch record is unreadable JSON', async () => {
    for (const raw of ['{', 'null', '42', '"wing"', '[]', '{}', 'true', 'not json']) {
      localStorage.setItem(ARTWORK_KEY, raw)
      vi.resetModules()
      const fresh = await import('./artwork')
      const { $shellChoice: freshShell } = await import('@/store/shell-variant')
      freshShell.set(true)
      fresh.$artworkChoice.set(null)
      const disposeFresh = fresh.installArtworkAttributes(root)

      expect(ARTWORKS, raw).toContain(root.dataset.artworkDark as Artwork)
      expect(ARTWORKS, raw).toContain(root.dataset.artworkLight as Artwork)
      disposeFresh()
      freshShell.set(null)
    }
  })

  it('keeps painting and choosing when storage refuses every read and write', () => {
    const getItem = vi.spyOn(window.localStorage, 'getItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError')
    })
    const setItem = vi.spyOn(window.localStorage, 'setItem').mockImplementation(() => {
      throw new DOMException('quota', 'QuotaExceededError')
    })

    try {
      dispose = installArtworkAttributes(root)

      expect(root.dataset.artworkDark).toBe('ascend')
      expect(root.dataset.artworkLight).toBe('ascend')
      expect(() => chooseArtwork('karborn')).not.toThrow()
      expect(root.dataset.artworkDark).toBe('karborn')
      expect(root.dataset.artworkLight).toBe('karborn')
      expect($paintedArtwork.get()).toEqual({ dark: 'karborn', light: 'karborn' })
    } finally {
      getItem.mockRestore()
      setItem.mockRestore()
    }
  })

  it('paints every pick on every subscribed root and restores it after classic', () => {
    const first = document.createElement('html')
    const second = document.createElement('html')
    const disposers = [installArtworkAttributes(first), installArtworkAttributes(second)]

    try {
      for (const artwork of ARTWORKS) {
        chooseArtwork(artwork)

        for (const paintedRoot of [first, second]) {
          expect(paintedRoot.dataset.artworkDark).toBe(artwork)
          expect(paintedRoot.dataset.artworkLight).toBe(artwork)
        }
        expect($paintedArtwork.get()).toEqual({ dark: artwork, light: artwork })
      }

      $shellChoice.set(false)
      for (const paintedRoot of [first, second]) {
        expect(paintedRoot.dataset.artworkDark).toBeUndefined()
        expect(paintedRoot.dataset.artworkLight).toBeUndefined()
      }
      expect($paintedArtwork.get()).toBeNull()

      $shellChoice.set(true)
      expect(first.dataset.artworkDark).toBe(ARTWORKS[ARTWORKS.length - 1])
      expect(second.dataset.artworkDark).toBe(ARTWORKS[ARTWORKS.length - 1])
    } finally {
      for (const disposeRoot of disposers) {
        disposeRoot()
      }
    }
  })

  it('never mirrors an unknown runtime choice into the artwork attributes', () => {
    dispose = installArtworkAttributes(root)
    $artworkChoice.set('retired' as Artwork)

    expect(root.dataset.artworkDark).toBe('ascend')
    expect(root.dataset.artworkLight).toBe('ascend')
    expect($paintedArtwork.get()).toEqual({ dark: 'ascend', light: 'ascend' })
  })
})

describe('appearanceArtBucket', () => {
  it('reads the rotating default (and a missing choice) as the default artwork', () => {
    expect(appearanceArtBucket('rotate')).toBe('appearance_art_default')
    expect(appearanceArtBucket(null)).toBe('appearance_art_default')
    expect(appearanceArtBucket(undefined)).toBe('appearance_art_default')
  })

  it('separates a chosen artwork from no artwork at all', () => {
    expect(appearanceArtBucket('ascend')).toBe('appearance_art_custom')
    expect(appearanceArtBucket('throne')).toBe('appearance_art_custom')
    expect(appearanceArtBucket('none')).toBe('appearance_art_none')
  })
})

describe('artworksFor', () => {
  it('offers only what the mode draws, in the cycle order', () => {
    expect(artworksFor('dark')).toEqual(ARTWORKS)
    expect(artworksFor('light')).toEqual(ARTWORKS)
  })
})
