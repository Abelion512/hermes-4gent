/**
 * Settings ▸ Plugins ▸ Aero — the visual mode drop-down.
 *
 * One choice, and it is the one the owner asked for: OpenUI draws the chat's
 * answer cards, or Hermes draws its own. Nothing else lives here on purpose —
 * the look (monochrome or the library's own) is still being picked from
 * pictures, and the colour scheme has to follow the app's theme rather than
 * become a second manual choice in the same control.
 */
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

import { setOpenuiEnabled, useOpenuiEnabled } from './openui-surface'

/** The two modes, as the drop-down's values. */
export const VISUAL_MODE_OPENUI = 'openui'
export const VISUAL_MODE_DEFAULT = 'default'

export function VisualModeSetting() {
  const openui = useOpenuiEnabled()

  return (
    <div className="flex flex-col gap-2" data-aero-visual-mode>
      <label className="text-sm font-medium" htmlFor="aero-visual-mode">
        Visual mode
      </label>
      <Select
        onValueChange={value => setOpenuiEnabled(value === VISUAL_MODE_OPENUI)}
        value={openui ? VISUAL_MODE_OPENUI : VISUAL_MODE_DEFAULT}
      >
        <SelectTrigger aria-label="Visual mode" className="w-56" id="aero-visual-mode">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={VISUAL_MODE_OPENUI}>OpenUI</SelectItem>
          <SelectItem value={VISUAL_MODE_DEFAULT}>Default</SelectItem>
        </SelectContent>
      </Select>
      <p className="text-muted-foreground text-xs">
        OpenUI draws the chat's answer cards. Default keeps Hermes's own cards. The choice applies at once and is
        remembered.
      </p>
    </div>
  )
}
