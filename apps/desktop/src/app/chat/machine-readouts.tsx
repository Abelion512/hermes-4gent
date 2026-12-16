import { useStatusBarHostsReadouts } from '@/app/redesign/status-bar-presence'
import { HermesStatusStrip } from '@/components/hermes-status-strip'

/** The machine readouts for this column, drawn only where the status bar is not carrying them: the
 *  classic shell, Simple mode, and the compact widths where the bar leaves the layout. It is its own
 *  component so the chat view keeps the line and complexity budget it has on main. */
export function ChatMachineReadouts() {
  const hostedByBar = useStatusBarHostsReadouts()

  return hostedByBar ? null : <HermesStatusStrip />
}
