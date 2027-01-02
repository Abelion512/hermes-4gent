import { notify } from '@/store/notifications'

import type { SlashCommandDeps, SlashCommandOptions } from './slash'
import { createSlashMessage, type SlashAttachmentSync } from './slash-message'

/** Staging without a sync is a harness bug, not a silent drop: it refuses loudly. */
const missingAttachmentSync = (async () => {
  throw new Error('slash attachments cannot be staged: no attachment sync was provided')
}) as unknown as SlashAttachmentSync

export function invocationFiles(
  options: SlashCommandOptions | undefined,
  syncAttachmentsForSubmit: SlashCommandDeps['syncAttachmentsForSubmit'],
  copy: SlashCommandDeps['copy']
) {
  const invocationAttachments = options?.attachments?.length ? options.attachments : undefined

  // One invocation's attachment bookkeeping, shared with alias re-entry through this
  // closure. `consumed`: a kickoff submit/queue or a side RPC took them. `rejected`: a
  // kickoff submit refused, so the caller's rejected-send restore owns them.
  // `returnText`: words handed back to the draft (see SessionCommandEnv.returnUnsent).
  const attachmentState: { consumed: boolean; prefill: boolean; rejected: boolean; returnText?: string } = {
    consumed: !invocationAttachments,
    prefill: false,
    rejected: false
  }

  const markAttachmentsConsumed = () => {
    attachmentState.consumed = true
  }

  const returnUnsent = (text: string) => {
    attachmentState.returnText = text
    attachmentState.prefill = true
  }

  const prepareSlashMessage = createSlashMessage(
    invocationAttachments,
    options?.syncSlashAttachments ?? syncAttachmentsForSubmit ?? missingAttachmentSync
  )

  const finish = () => {
    // The command already ran: only the attachments go back, never the text, so a restore
    // can't re-run its side effects. A rejected kickoff send returns false instead and the
    // caller's rejected-send restore owns them — never both.
    const files =
      invocationAttachments && !attachmentState.consumed && !attachmentState.rejected ? invocationAttachments : []
    const text = attachmentState.returnText

    if (files.length || text) {
      if (options?.onAttachmentsUnconsumed) {
        options.onAttachmentsUnconsumed(files, { prefill: attachmentState.prefill, ...(text && { text }) })
      } else if (text && !files.length) {
        notify({ kind: 'warning', title: copy.slashCommandIgnoredTitle, message: text })
      } else {
        notify({ kind: 'warning', title: copy.slashCommandIgnoredTitle, message: copy.slashCommandIgnoredBody })
      }
    }
  }

  return { invocationAttachments, attachmentState, markAttachmentsConsumed, prepareSlashMessage, finish, returnUnsent }
}

