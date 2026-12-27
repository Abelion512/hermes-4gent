import { useStore } from '@nanostores/react'

import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  dropdownMenuRow,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Tip } from '@/components/ui/tooltip'
import { useI18n } from '@/i18n'
import { triggerHaptic } from '@/lib/haptics'
import { AudioLines, Ear, EarOff, iconSize, Loader2, Volume2, VolumeX } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { $wakeWord, toggleWakeWord } from '@/store/wake-word'

import { ACTIVE_ICON_BTN, GHOST_ICON_BTN } from './control-classes'
import { VoiceEngineRows } from './voice-engine-rows'
import { useWakeNotice } from './wake-unheard'

export interface VoiceMenuProps {
  autoSpeak: boolean
  disabled: boolean
  onStartConversation: () => void
  onToggleAutoSpeak: () => void
  showStartConversation?: boolean
}

/** One checkbox row with the current wake-word state and any startup status. */
function WakeWordMenuItem({
  disabled,
  loadingLabel,
  notice,
  pending,
  wakeLabel,
  wakeListening
}: {
  disabled: boolean
  loadingLabel: string
  notice: null | string
  pending: boolean
  wakeLabel: string
  wakeListening: boolean
}) {
  const detail = pending ? loadingLabel : notice
  const icon = pending ? (
    <Loader2 className={cn(iconSize.sm, 'animate-spin')} />
  ) : wakeListening ? (
    <Ear className={iconSize.sm} />
  ) : (
    <EarOff className={iconSize.sm} />
  )

  return (
    <DropdownMenuCheckboxItem
      checked={wakeListening}
      className={dropdownMenuRow}
      disabled={disabled || pending}
      onSelect={event => {
        event.preventDefault()
        triggerHaptic(wakeListening ? 'close' : 'open')
        void toggleWakeWord()
      }}
    >
      {icon}
      <span className="flex min-w-0 flex-col">
        <span>{wakeLabel}</span>
        {detail ? <span className="text-muted-foreground truncate text-xs">{detail}</span> : null}
      </span>
    </DropdownMenuCheckboxItem>
  )
}

/** Spoken replies and the wake word behind one trigger. Dictation stays out of the composer's
 * controls while its recording engine remains separate. Compact layouts can also keep the live
 * voice action in this menu; the regular composer keeps it on the primary button.
 */
export function VoiceMenu({
  autoSpeak,
  disabled,
  onStartConversation,
  onToggleAutoSpeak,
  showStartConversation = true
}: VoiceMenuProps) {
  const { t } = useI18n()
  const c = t.composer
  const wake = useStore($wakeWord)
  const wakeNotice = useWakeNotice(wake.notice)

  const phrase = wake.phrase || 'hey hermes'
  const wakeListening = wake.listening
  const active = wakeListening || autoSpeak
  const wakeLabel = wakeListening ? c.wakeWordListening(phrase) : c.wakeWordOff(phrase)
  const triggerLabel = wakeListening ? wakeLabel : c.voiceControls

  return (
    <DropdownMenu>
      <Tip label={wakeNotice && !wakeListening ? `${triggerLabel} — ${wakeNotice}` : triggerLabel} placement="control">
        <DropdownMenuTrigger asChild>
          <Button
            aria-label={triggerLabel}
            className={cn(GHOST_ICON_BTN, 'p-0', active && ACTIVE_ICON_BTN)}
            disabled={disabled}
            size="icon"
            type="button"
            variant="ghost"
          >
            {wakeListening ? <Ear className={iconSize.sm} /> : <AudioLines className={iconSize.sm} />}
          </Button>
        </DropdownMenuTrigger>
      </Tip>
      <DropdownMenuContent align="end" className="min-w-52">
        {showStartConversation ? (
          <>
            <DropdownMenuItem
              className={dropdownMenuRow}
              disabled={disabled}
              onSelect={() => {
                triggerHaptic('open')
                onStartConversation()
              }}
            >
              <AudioLines className={iconSize.sm} />
              {c.startVoice}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <VoiceEngineRows disabled={disabled} />
            <DropdownMenuSeparator />
          </>
        ) : null}
        {/* Checkbox items keep each toggle's current state visible in the menu. */}
        <DropdownMenuCheckboxItem
          checked={autoSpeak}
          className={dropdownMenuRow}
          disabled={disabled}
          onSelect={event => {
            event.preventDefault()
            triggerHaptic(autoSpeak ? 'close' : 'open')
            onToggleAutoSpeak()
          }}
        >
          {autoSpeak ? <Volume2 className={iconSize.sm} /> : <VolumeX className={iconSize.sm} />}
          {autoSpeak ? c.stopSpeakingReplies : c.speakReplies}
        </DropdownMenuCheckboxItem>
        <WakeWordMenuItem
          disabled={disabled}
          loadingLabel={t.common.loading}
          notice={wakeNotice}
          pending={wake.pending}
          wakeLabel={wakeLabel}
          wakeListening={wakeListening}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
