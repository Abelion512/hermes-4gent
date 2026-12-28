/**
 * The clarify questions as an OpenUI Lang program.
 *
 * The payload is the tool call's own data (`questions[{question, choices, multiSelect}]`),
 * never the model's prose: every model gets the same card, including a model that
 * cannot write a program at all. Only the shapes the chat contract already
 * documents are used - a question with choices is the `choice` shape, a question
 * without one is the `form` shape - and both share one optional comment field
 * that never blocks the submit button.
 */
import type { ClarifyRequest } from '@/store/clarify'

import { literal } from './openui-chat'

export type ClarifyProgramQuestion = {
  question: string
  choices?: string[] | null
  multiSelect?: boolean
}

/** The one label the comment field carries in every card. */
export const CLARIFY_COMMENT_LABEL = 'Komentar (opsional)'

const answerState = (index: number): string => `$q${index}`

const hasChoices = (question: ClarifyProgramQuestion): boolean =>
  Array.isArray(question.choices) && question.choices.length > 0

/** A question answered by picking: one label, or a set when the payload says multi. */
function choiceBlock(index: number, question: ClarifyProgramQuestion): string[] {
  const state = answerState(index)
  const select = question.multiSelect
    ? `@Set(${state}, @Toggle(${state}, c.label))`
    : `@Set(${state}, [c.label])`
  const options = (question.choices ?? []).map(choice => `{label: ${literal(choice)}}`)

  return [
    `q${index} = Col([Text(${literal(question.question)}, "sm", "semibold"), opts${index}], 1)`,
    `opts${index} = Col(@Each(o${index}, "c", Pressable([Row([Icon(@Includes(${state}, c.label) ? "check-circle" : "circle", "sm", @Includes(${state}, c.label) ? "success" : "muted"), Text(c.label, "sm")], 2)], ${select}, @Includes(${state}, c.label), 2)), 1)`,
    `o${index} = [${options.join(', ')}]`
  ]
}

/** A question answered by typing. */
function textBlock(index: number, question: ClarifyProgramQuestion): string[] {
  return [
    `q${index} = Col([Text(${literal(question.question)}, "sm", "semibold"), f${index}], 1)`,
    `f${index} = Input(${answerState(index)}, null, "text", "Jawaban")`
  ]
}

/**
 * The whole request as one program, or an empty string when there is nothing to
 * ask: the caller keeps its own card for that case rather than drawing an empty one.
 */
export function clarifyLang(questions: ClarifyProgramQuestion[]): string {
  const asked = questions.filter(question => question.question.trim() !== '')

  if (asked.length === 0) {
    return ''
  }

  const states = asked.map((question, index) =>
    hasChoices(question) ? `${answerState(index)} = []` : `${answerState(index)} = ""`
  )

  const blocks = asked.flatMap((question, index) =>
    hasChoices(question) ? choiceBlock(index, question) : textBlock(index, question)
  )

  // Every question must be answered; the comment never counts, so an empty
  // comment can never hold the submit button shut.
  const unanswered = asked
    .map((question, index) =>
      hasChoices(question)
        ? `@Count(${answerState(index)}) == 0`
        : `${answerState(index)} == ""`
    )
    .join(' || ')

  const answers = asked
    .map((question, index) =>
      hasChoices(question)
        ? `${literal(`${question.question} : `)} + @Join(${answerState(index)}, ", ")`
        : `${literal(`${question.question} : `)} + ${answerState(index)}`
    )
    .join(' + "\\n" + ')

  return [
    'root = Card([head, body, note, submit], null, 3, 4)',
    ...states,
    '$note = ""',
    `head = Col([Title("Beberapa hal dulu", "md"), Caption("Jawaban ini dipakai untuk menyusun hasilnya")], 1)`,
    `body = Col([${asked.map((_, index) => `q${index}`).join(', ')}], 2)`,
    ...blocks,
    `note = Input($note, ${literal(CLARIFY_COMMENT_LABEL)}, "text", "Tidak wajib")`,
    `submit = Button("Kirim jawaban", @ToAssistant(${answers} + "\\n" + ${literal('Komentar: ')} + $note), "solid", null, "sm", null, ${unanswered})`,
    ''
  ].join('\n')
}

/**
 * The card's words, split back into one answer per question it asked. The
 * program writes `question: answer` per line, so the question text is the key
 * back to the qid the gateway locks - no invented ids, and a line that matches
 * no question is ignored rather than guessed at.
 */
export function answersOf(request: Pick<ClarifyRequest, 'questions'>, text: string): Record<string, null | string> {
  const answers: Record<string, null | string> = {}

  for (const line of text.split('\n')) {
    const asked = request.questions.find(question => line.startsWith(`${question.question} : `))

    if (asked) {
      answers[asked.qid] = line.slice(asked.question.length + 3).trim() || null
    }
  }

  return answers
}

/**
 * The card's words when the program cannot be drawn: the questions as plain
 * text, never the native form. Visual mode shows no Hermes surface of its own,
 * and the answer still has a road - the chat bar under the card.
 */
export function clarifyFallbackLines(questions: ClarifyProgramQuestion[]): string[] {
  const asked = questions.filter(question => question.question.trim() !== '')
  const lines = asked.map(question =>
    question.choices && question.choices.length > 0
      ? `${question.question} (${question.choices.join(' / ')})`
      : question.question
  )

  return lines.length > 0
    ? [...lines, 'Jawab lewat kolom chat di bawah.']
    : ['Tidak ada pertanyaan untuk ditampilkan. Jawab lewat kolom chat di bawah.']
}
