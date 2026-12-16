import { useStore } from '@nanostores/react'
import { useEffect, useState } from 'react'

import { $browserShortViewport, $virtualKeyboardOpen } from '@/lib/browser-viewport'
import { $showsAdvancedChrome } from '@/store/interface-mode'
import { usePortalShell } from '@/store/shell-variant'

/** Must match the phone breakpoint in portal-status-bar.css, which takes the whole bar off screen. */
export const BAR_HIDDEN_QUERY = '(max-width: 639.98px), (max-height: 30rem)'

/** Below this the bar is still on screen, but it has no room left for the machine readouts beside its
 *  chips: they would squeeze the workspace and approval chips until their labels clipped. Must match
 *  the TEMP drop rule in portal-status-bar.css. */
export const READOUTS_ON_BAR_QUERY = '(min-width: 800px)'

function useMediaMatches(query: string): boolean {
  const [matches, setMatches] = useState(
    () => typeof window.matchMedia === 'function' && window.matchMedia(query).matches
  )

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') {
      return
    }

    const media = window.matchMedia(query)
    const sync = () => setMatches(media.matches)

    sync()
    media.addEventListener('change', sync)

    return () => media.removeEventListener('change', sync)
  }, [query])

  return matches
}

/** Whether the responsive CSS has taken the bar off screen: the phone breakpoint, or a browser's
 *  short-viewport or raised-keyboard signal (lib/browser-viewport.ts). The bar's preference can still
 *  say "open" there, so the System popover has to take over everything the bar would have carried. */
export function useBarHiddenByViewport(): boolean {
  const short = useStore($browserShortViewport)
  const keyboard = useStore($virtualKeyboardOpen)
  const hidden = useMediaMatches(BAR_HIDDEN_QUERY)

  return hidden || short || keyboard
}

/** Whether the portal status bar is on screen with room to carry the machine readouts (RAM, TEMP,
 *  LOAD) on its own row. False on the classic shell, in Simple mode where there is no bar, at the
 *  compact widths where the bar leaves the layout, and in the band where the bar is on screen but too
 *  narrow for them — the chat column draws them there, so exactly one of the two mounts at a time. */
export function useStatusBarHostsReadouts(): boolean {
  const portal = usePortalShell()
  const advanced = useStore($showsAdvancedChrome)
  const hiddenByViewport = useBarHiddenByViewport()
  const roomOnBar = useMediaMatches(READOUTS_ON_BAR_QUERY)

  return portal && advanced && !hiddenByViewport && roomOnBar
}
