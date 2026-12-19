import { describe, expect, it } from 'vitest'

import { LiveClaimGuard, UNBACKED_CLAIM_NOTE } from './live-voice-claim-guard'

describe('LiveClaimGuard', () => {
  it('corrects a completion claim that has no result behind it', () => {
    const guard = new LiveClaimGuard()

    expect(
      guard.check('Tugasnya sudah selesai, saya sudah menyiapkan beberapa pilihan suara baru untuk Anda.', 'd1', false)
    ).toBe(UNBACKED_CLAIM_NOTE)
  })

  it('says nothing when the claim has a result behind it', () => {
    const guard = new LiveClaimGuard()

    expect(guard.check("I've prepared three new voices for you.", 'd1', true)).toBeNull()
  })

  it('corrects once per delegation', () => {
    const guard = new LiveClaimGuard()

    expect(guard.check("It's done.", 'd1', false)).toBe(UNBACKED_CLAIM_NOTE)
    expect(guard.check("It's done.", 'd1', false)).toBeNull()
    expect(guard.check("It's done.", 'd2', false)).toBe(UNBACKED_CLAIM_NOTE)
  })

  it('leaves ordinary lines alone', () => {
    const guard = new LiveClaimGuard()

    expect(guard.check('Which voice would you like?', 'd1', false)).toBeNull()
    expect(guard.check('It is not done yet.', 'd1', false)).toBeNull()
  })
})
