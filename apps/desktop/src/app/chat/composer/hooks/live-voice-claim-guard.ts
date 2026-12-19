import { claimsWorkDone } from '@/lib/voice-live-promise'

/** The correction a live voice gets when it reports work as finished and no result reached it in
 *  this call: the claim has nothing behind it, so it has to be withdrawn out loud. */
export const UNBACKED_CLAIM_NOTE =
  '[System] You just said work was finished, but no result has come back for it, so nothing is ' +
  'done. Do not repeat the claim: say plainly that it is not finished yet, and call ask_hermes ' +
  'if the work still needs doing.'

/** One correction per delegation: the voice hears it once and stops claiming. */
export class LiveClaimGuard {
  private nudged = new Set<string>()

  /** The note to send for a line the voice just said, or null. `hasResult` is true once a result
   *  (or part of one) reached the voice for this delegation: a claim is then its own to make. */
  check(text: string, delegationId: null | string, hasResult: boolean): null | string {
    if (hasResult || !claimsWorkDone(text)) {
      return null
    }

    const key = delegationId ?? 'call'

    if (this.nudged.has(key)) {
      return null
    }

    this.nudged.add(key)

    return UNBACKED_CLAIM_NOTE
  }
}
