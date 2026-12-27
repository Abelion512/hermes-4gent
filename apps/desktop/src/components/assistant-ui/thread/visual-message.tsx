/**
 * One transcript message, drawn by the Intelligent UI library in Visual mode.
 *
 * The program comes from `visual-message-program.ts`; the drawing, the loading
 * state, the rejection path and `@ToAssistant` all come from the same
 * `OpenUiChatSurface` the answer cards already use, so the transcript cannot
 * grow a second, subtly different library path.
 *
 * The fallback is the message as the default mode would draw it. A program the
 * library rejects therefore shows the reader their message, never a blank.
 */
import { type ReactNode } from 'react'

import { OpenUiChatSurface } from '@/openui/openui-chat-surface'

import { hasDrawableText, programForMessage, type VisualMessageRole } from './visual-message-program'

export type VisualMessageProps = {
  /** The message as the default mode draws it; also the failure path. */
  fallback: ReactNode
  role: VisualMessageRole
  /** The chat that owns this message; a card action is addressed to it. */
  sessionId: null | string
  text: string
}

export function VisualMessage({ fallback, role, sessionId, text }: VisualMessageProps): ReactNode {
  if (!hasDrawableText(text)) {
    return fallback
  }

  return (
    <OpenUiChatSurface
      fallback={fallback}
      kind={`message-${role}`}
      lang={programForMessage(role, text)}
      sessionId={sessionId}
    />
  )
}
