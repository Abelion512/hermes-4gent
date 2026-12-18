// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'

import { $artworkOpacity, ARTWORK_OPACITY_DEFAULT, ARTWORK_OPACITY_MIN, setArtworkOpacity } from './artwork-opacity'

describe('$artworkOpacity', () => {
  beforeEach(() => {
    localStorage.clear()
    $artworkOpacity.set(ARTWORK_OPACITY_DEFAULT)
  })

  it('starts at the design strength', () => {
    expect($artworkOpacity.get()).toBe(1)
  })

  it('keeps a value inside the slider range', () => {
    setArtworkOpacity(0.4)
    expect($artworkOpacity.get()).toBe(0.4)
  })

  it('never drops to an invisible artwork, so the off switch stays the toggle’s job', () => {
    setArtworkOpacity(0)
    expect($artworkOpacity.get()).toBe(ARTWORK_OPACITY_MIN)
  })
})
