/**
 * Types for the interview/quiz views the renderer shares with the Stellarium plugin. The module is
 * plain JS; these declarations exist so a test can import it without an implicit any.
 */
import type { ReactElement } from 'react'

export declare const formsCss: string
export declare const normalizeInterview: (attrs: unknown) => unknown
export declare const normalizeQuiz: (attrs: unknown) => unknown
export declare const InterviewView: (props: Record<string, unknown>) => ReactElement | null
export declare const QuizView: (props: Record<string, unknown>) => ReactElement | null
