import { describe, expect, it, vi } from 'vitest'

import {
  BOOT_DIAL_TIMEOUT_AFTER_HANDSHAKE_MS,
  BOOT_DIAL_TIMEOUT_MS,
  bootDialRetryDelayMs,
  bootDialTimeoutMs,
  connectInitialGateway
} from './use-gateway-boot'
import { WEBAPP_BOOT_RETRY_CAP_MS } from './webapp-boot-mint-retry'

const never = () => false

describe('boot dial budget (a socket that opens after the handshake finished)', () => {
  it('keeps the historical 15 s for the first attempt and gives later ones the longer budget', () => {
    expect(BOOT_DIAL_TIMEOUT_MS).toBe(15_000)
    expect(bootDialTimeoutMs(0)).toBe(15_000)
    expect(bootDialTimeoutMs(1)).toBe(BOOT_DIAL_TIMEOUT_AFTER_HANDSHAKE_MS)
    expect(bootDialTimeoutMs(5)).toBe(45_000)
  })

  it('backs off between in-place retries instead of re-minting the ticket in a hot loop', () => {
    const delays = [0, 1, 2, 3, 4, 5, 6].map(bootDialRetryDelayMs)

    expect(delays[0]).toBeGreaterThan(0)
    expect(delays[1]).toBeGreaterThan(delays[0])
    expect(delays.at(-1)).toBe(WEBAPP_BOOT_RETRY_CAP_MS)
    expect(delays.every((delay, index) => index === 0 || delay >= delays[index - 1])).toBe(true)
  })
})

describe('a gateway whose socket only opens at 20-40 s', () => {
  it('boots inside one handshake: the dial repeats, the boot API chain does not', async () => {
    const handshake = vi.fn(async () => 'backend, profile and workspace resolved')
    const dial = vi.fn(async (_url: string | undefined, attempt = 0) => {
      // The first budget (15 s) is not enough for this gateway; the second (45 s) is.
      if (bootDialTimeoutMs(attempt) < 20_000) {
        throw new Error('no WebSocket open within 15000 ms')
      }
    })

    await handshake()

    await expect(
      connectInitialGateway({
        connect: async (url, attempt = 0) => {
          await dial(url, attempt)
        },
        delayForAttempt: () => 0,
        initialUrl: 'wss://phone.example/ws?ticket=1',
        isCancelled: never
      })
    ).resolves.toBeUndefined()

    expect(handshake).toHaveBeenCalledTimes(1)
    expect(dial).toHaveBeenCalledTimes(2)
    expect(dial.mock.calls.map(([, attempt]) => bootDialTimeoutMs(attempt ?? 0))).toEqual([15_000, 45_000])
  })

  it('re-mints the ticket on every attempt after the first', async () => {
    let minted = 0
    const mint = vi.fn(async () => `wss://phone.example/ws?ticket=${(minted += 1)}`)
    const dialed: string[] = []

    await connectInitialGateway({
      connect: async (url, attempt = 0) => {
        const target = url ?? (await mint())
        dialed.push(target)
        if (attempt === 0) {
          throw new Error('no WebSocket open within 15000 ms')
        }
      },
      delayForAttempt: () => 0,
      initialUrl: 'wss://phone.example/ws?ticket=0',
      isCancelled: never
    })

    expect(mint).toHaveBeenCalledTimes(1)
    expect(dialed).toEqual(['wss://phone.example/ws?ticket=0', 'wss://phone.example/ws?ticket=1'])
  })

  it('still fails, with the dial error, once the boot elapsed budget is spent', async () => {
    let now = 0
    const realNow = Date.now
    Date.now = () => now

    try {
      const dial = vi.fn(async () => {
        now += 60_000 // each attempt burns past the 180 s boot budget
        throw new Error('no WebSocket open within 45000 ms')
      })

      await expect(
        connectInitialGateway({
          attempts: 20,
          connect: async () => dial(),
          delayForAttempt: () => 0,
          isCancelled: () => now >= 180_000
        })
      ).rejects.toThrow('no WebSocket open within 45000 ms')

      expect(dial).toHaveBeenCalledTimes(3)
    } finally {
      Date.now = realNow
    }
  })
})
