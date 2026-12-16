import { useStore } from '@nanostores/react'
import { useEffect, useState } from 'react'

import { $browserShortViewport, $virtualKeyboardOpen } from '@/lib/browser-viewport'
import { $showsAdvancedChrome } from '@/store/interface-mode'
import { usePortalShell } from '@/store/shell-variant'

/** Must match the phone breakpoint in portal-status-bar.css, which takes the whole bar off screen. */
export const BAR_HIDDEN_QUERY = '(max-width: 639.98px), (max-height: 30rem)'

/** Whether the responsive CSS has taken the bar off screen: the phone breakpoint, or a browser's
 *  short-viewport or raised-keyboard signal (lib/browser-viewport.ts). The bar's preference can still
 *  say "open" there, so the System popover has to take over everything the bar would have carried. */
export function useBarHiddenByViewport(): boolean {
  const short = useStore($browserShortViewport)
  const keyboard = useStore($virtualKeyboardOpen)

  const [hidden, setHidden] = useState(
    () => typeof window.matchMedia === 'function' && window.matchMedia(BAR_HIDDEN_QUERY).matches
  )

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') {
      return
    }

    const query = window.matchMedia(BAR_HIDDEN_QUERY)
    const sync = () => setHidden(query.matches)

    sync()
    query.addEventListener('change', sync)

    return () => query.removeEventListener('change', sync)
  }, [])

  return hidden || short || keyboard
}

/** Whether the portal status bar is on screen, and so renders the machine readouts (RAM, TEMP, LOAD)
 *  on its own row. False on the classic shell, in Simple mode where there is no bar, and at the
 *  compact widths where the bar leaves the layout — the chat column keeps them on their own line
 *  there, which is the one place they still have room. */
export function useStatusBarHostsReadouts(): boolean {
  const portal = usePortalShell()
  const advanced = useStore($showsAdvancedChrome)
  const hiddenByViewport = useBarHiddenByViewport()

  return portal && advanced && !hiddenByViewport
}
