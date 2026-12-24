// @vitest-environment jsdom
/**
 * The app's own paragraph path: with the core contributions registered, the
 * exact `::ui` paragraph the E2E lane sends must be CLAIMED here. The E2E run at
 * c00a7e439a rendered it as prose, so this test pins the claim itself.
 */
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { TranscriptDirectiveLeaf } from '@/components/assistant-ui/transcript-directive'
import { registry } from '@/contrib/registry'

import { openUiNativeContributions } from './openui-native'

const CHOICE =
  '::ui{version="1" id="e2e-choice" kind="choice" title="Makan malam ini buat acara apa?" options="Keluarga|Nongkrong bareng temen|Date" step="2" of="4"}'

describe('the core claims ::ui in the app paragraph path', () => {
  afterEach(cleanup)

  it('renders the OpenUI card wrapper instead of prose', () => {
    const dispose = registry.registerMany(openUiNativeContributions)

    try {
      const { container } = render(<TranscriptDirectiveLeaf text={CHOICE} />)

      expect(container.textContent ?? '').not.toContain('::ui{')
      expect(
        container.querySelector('[data-aero-openui="loading"], [data-aero-openui="card"]'),
        'the core claimed ::ui and mounted the OpenUI chat surface'
      ).not.toBeNull()
    } finally {
      dispose()
    }
  })
})
