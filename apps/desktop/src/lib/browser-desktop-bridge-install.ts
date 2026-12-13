import { installBrowserDesktopBridge } from './browser-desktop-bridge'
import { installBrowserViewport } from './browser-viewport'
import { holdBackgroundReadsForBootDial } from './request-priority'

if (typeof window !== 'undefined' && installBrowserDesktopBridge()) {
  // Before any store or App module evaluates: the shell's mount reads must not compete with the
  // gateway dial for the tab's connections. No-ops outside the browser host.
  holdBackgroundReadsForBootDial()
  installBrowserViewport()
}
