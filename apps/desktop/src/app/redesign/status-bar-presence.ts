import { useStore } from '@nanostores/react'
import { useEffect, useState } from 'react'

import { $browserShortViewport, $virtualKeyboardOpen } from '@/lib/browser-viewport'
import { $showsAdvancedChrome } from '@/store/interface-mode'
import { usePortalShell } from '@/store/shell-variant'

/** Must match the phone breakpoint in portal-status-bar.css, which takes the whole bar off screen. */
export const BAR_HIDDEN_QUERY = '(max-width: 639.98px), (max-height: 30rem)'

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

/** Whether the portal status bar is on screen to carry the machine readouts (RAM, TEMP, LOAD) on its
 *  row. False on the classic shell, in Simple mode where there is no bar, and wherever the responsive
 *  CSS takes the bar off screen — the chat column draws them there, so exactly one of the two mounts
 *  at a time. Width is not a question any more: the row pans, so the numbers stay on it all the way
 *  down to the width where the bar itself leaves the layout. */
export function useStatusBarHostsReadouts(): boolean {
  const portal = usePortalShell()
  const advanced = useStore($showsAdvancedChrome)
  const hiddenByViewport = useBarHiddenByViewport()

  return portal && advanced && !hiddenByViewport
}
