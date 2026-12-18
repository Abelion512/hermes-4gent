import { useStore } from '@nanostores/react'

import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { releaseTypingFocus } from '@/components/ui/keyboard-first'
import { HOVERABLE_TIP_DELAY_MS, Tip } from '@/components/ui/tooltip'
import { useI18n } from '@/i18n'
import { ChevronDown } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { $cardMode, type CardMode } from '@/store/card-mode'

import { usePaneGatedMenu } from './use-pane-gated-menu'

const PILL = cn(
  'h-(--composer-control-size) shrink-0 gap-1 rounded-md px-2 text-xs font-normal',
  'text-(--ui-text-tertiary) hover:bg-(--chrome-action-hover) hover:text-foreground'
)

/**
 * Composer card-mode selector: whether an answer's `::ui` directive is drawn as
 * an OpenUI card or left as the text the model wrote. Sits beside the model and
 * reasoning pills because it is the same kind of choice — what this chat shows,
 * not what the model says.
 */
export function CardModePill({ disabled }: { disabled: boolean }) {
  const copy = useI18n().t.shell.cardMode
  const mode = useStore($cardMode)
  const menu = usePaneGatedMenu()
  const { paneVisible, setOpen } = menu

  const setMenuOpen = (next: boolean) => {
    setOpen(next)

    // Only a user dismissal hands the keyboard back; a forced close as the pane
    // hides must leave focus with the tab that just came forward.
    if (!next && paneVisible) {
      releaseTypingFocus()
    }
  }

  const label = mode === 'default' ? copy.default : copy.openui
  const title = `${copy.label}: ${label}`

  return (
    <DropdownMenu onOpenChange={setMenuOpen} open={menu.open}>
      <Tip delayDuration={HOVERABLE_TIP_DELAY_MS} hoverable label={title} side="top">
        <DropdownMenuTrigger asChild>
          <Button
            aria-label={title}
            className={PILL}
            data-testid="card-mode-pill"
            disabled={disabled}
            type="button"
            variant="ghost"
          >
            <span>{label}</span>
            <ChevronDown className="portal-composer-pill-caret size-2.5 shrink-0 opacity-50" />
          </Button>
        </DropdownMenuTrigger>
      </Tip>
      <DropdownMenuContent
        align="end"
        className="w-52 p-0"
        onCloseAutoFocus={event => {
          if (!paneVisible) {
            event.preventDefault()
          }
        }}
        side="top"
        sideOffset={8}
      >
        <DropdownMenuRadioGroup
          onValueChange={value => {
            $cardMode.set(value as CardMode)
            setMenuOpen(false)
          }}
          value={mode}
        >
          <DropdownMenuRadioItem data-testid="card-mode-openui" value="openui">
            {copy.openui}
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem data-testid="card-mode-default" value="default">
            {copy.default}
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
