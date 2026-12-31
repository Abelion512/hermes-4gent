'use client'

import { useStore } from '@nanostores/react'
import { useMemo } from 'react'

import { answersOf, clarifyFallbackLines, clarifyLang } from '@/openui/clarify-program'
import { OpenUiChatSurface } from '@/openui/openui-chat-surface'
import { type ClarifyRequest, finalizeClarify } from '@/store/clarify'
import { $gateway } from '@/store/gateway'

type ClarifyVisualProps = {
  onAnswered: () => void
  request: ClarifyRequest
}

/**
 * The same clarify request, drawn as an Intelligent UI card.
 *
 * The questions come from the tool call, not from the model, so every model
 * gets the same card. The answer takes the popup's own road - `finalizeClarify`
 * locks it and the tool call completes; it is never sent as a new chat turn.
 * Anything the card cannot do falls back to the popup it replaces.
 */
export function ClarifyVisual({ onAnswered, request }: ClarifyVisualProps) {
  const gateway = useStore($gateway)
  const lang = useMemo(
    () =>
      clarifyLang(
        request.questions.map(question => ({
          choices: question.choices,
          multiSelect: question.multiSelect,
          question: question.question
        }))
      ),
    [request.questions]
  )
  // No native surface in visual mode: when the card cannot be drawn, the
  // questions stand as text and the chat bar stays the way to answer.
  const fallback = (
    <div className="flex flex-col gap-1 text-sm" data-clarify-visual="fallback">
      {clarifyFallbackLines(
        request.questions.map(question => ({
          choices: question.choices,
          multiSelect: question.multiSelect,
          question: question.question
        }))
      ).map(line => (
        <p key={line}>{line}</p>
      ))}
    </div>
  )

  if (!lang || !gateway) {
    return fallback
  }

  const answer = (event: {
    humanFriendlyMessage?: string
    params?: Record<string, unknown>
    type: string
  }): boolean => {
    if (event.type !== 'continue_conversation') {
      return false
    }

    const text = typeof event.params?.message === 'string' ? event.params.message : (event.humanFriendlyMessage ?? '')
    const answers = answersOf(request, text)

    if (Object.keys(answers).length === 0) {
      return false
    }

    void finalizeClarify(gateway, request, answers).then(onAnswered, () => undefined)

    return true
  }

  return (
    <OpenUiChatSurface
      fallback={fallback}
      kind="clarify"
      lang={lang}
      onAction={answer}
      sessionId={request.sessionId}
    />
  )
}
