/**
 * Visual mode's transcript shell.
 *
 * The transcript stays one list in both modes: `list.tsx` builds the rows, and
 * the mode only decides what those rows are drawn with. Native keeps the
 * Hermes rows exactly as they are; Visual puts the same rows inside the
 * Intelligent UI theme so every part below them speaks the library's language
 * (type, spacing, surfaces) instead of two looks fighting on one screen.
 *
 * Two rules keep this honest:
 *
 *  - The wrapper never draws a message of its own. It contributes the theme and
 *    a DOM marker (`data-visual-transcript`) so a screenshot test can tell the
 *    two modes apart, and so the next slices can hang per-row drawing on it.
 *  - The theme chunk loads late, so the rows are drawn immediately and plainly.
 *    A slow chunk must never leave a blank transcript.
 */
import { useStore } from '@nanostores/react'
import { type ReactNode, useEffect, useState } from 'react'

import { intelligentUiMode, loadGalleryParts } from '@/openui/intelligent-ui-surface'
import { $uiMode } from '@/store/ui-mode'

type Parts = Awaited<ReturnType<typeof loadGalleryParts>>

export type VisualTranscriptProps = {
  /** True when appearance is Visual. False renders the children untouched. */
  active: boolean
  children: ReactNode
}

/** The theme the library draws with, plus the mode it is in. */
export type VisualTranscriptTheme = {
  ThemeProvider: NonNullable<Parts['ThemeProvider']>
  mode: 'dark' | 'light'
  theme: Record<string, unknown>
}

/**
 * Load the library's provider for the transcript. Separated from the component
 * so a test can check the shell without waiting on a chunk.
 */
export function useVisualTranscriptTheme(active: boolean): VisualTranscriptTheme | null {
  const [loaded, setLoaded] = useState<VisualTranscriptTheme | null>(null)

  useEffect(() => {
    if (!active || loaded) {
      return
    }

    let alive = true

    void loadGalleryParts().then(
      parts => {
        if (alive) {
          setLoaded({
            ThemeProvider: parts.ThemeProvider,
            mode: intelligentUiMode(),
            theme: parts.theme as Record<string, unknown>
          })
        }
      },
      () => {
        // A chunk that fails is not a reason to lose the transcript: the rows
        // are already drawn without the theme.
      }
    )

    return () => {
      alive = false
    }
  }, [active, loaded])

  return active ? loaded : null
}

/**
 * Visual reads at the reference app's column width (728px, measured on
 * openui.com/demo/intelligent-ui) instead of the composer's width, and stays
 * centred. The shell's `--composer-width` is untouched: this is the chat area's
 * own reading measure, and only in Visual.
 *
 * `width` is 100% on purpose: the transcript is a flex item that otherwise
 * shrink-fits its widest child, which pulled a narrow program's column down to
 * 233px instead of the 728px measure.
 */
const VISUAL_COLUMN = { marginInline: 'auto', maxWidth: 728, width: '100%' } as const

export function VisualTranscript({ active, children }: VisualTranscriptProps): ReactNode {
  const loaded = useVisualTranscriptTheme(active)

  if (!active) {
    return children
  }

  if (!loaded) {
    return (
      <div data-theme={intelligentUiMode()} data-visual-transcript="loading" style={VISUAL_COLUMN}>
        {children}
      </div>
    )
  }

  return (
    <loaded.ThemeProvider theme={loaded.theme}>
      <div data-theme={loaded.mode} data-visual-transcript="true" style={VISUAL_COLUMN}>
        {children}
      </div>
    </loaded.ThemeProvider>
  )
}

/**
 * The gate `list.tsx` uses: it reads appearance once and hands the rows to the
 * shell. Keeping the store read here means the big list component gains no hook
 * and Native stays byte-identical below the wrapper.
 */
export function VisualTranscriptGate({ children }: { children: ReactNode }): ReactNode {
  const mode = useStore($uiMode)

  return <VisualTranscript active={mode === 'visual'}>{children}</VisualTranscript>
}
