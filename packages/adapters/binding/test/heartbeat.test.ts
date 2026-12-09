import { expect, it, vi } from 'vitest'
import { startStepHeartbeat } from '../src/index.ts'

const flush = (): Promise<void> => new Promise((resolve) => setImmediate(resolve))

it('renews a step on an interval', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  try {
    let beats = 0
    const timer = startStepHeartbeat(
      async () => {
        beats += 1
      },
      { intervalMs: 1_000 }
    )
    vi.advanceTimersByTime(3_000)
    await flush()
    expect(beats).toBe(3)
    clearInterval(timer)
  } finally {
    vi.useRealTimers()
  }
})

it('stops beating when the lease is lost', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  try {
    let beats = 0
    let lost: Error | undefined
    startStepHeartbeat(
      async () => {
        beats += 1
        throw Object.assign(new Error('lease gone'), { code: 'lease_invalid' })
      },
      { intervalMs: 1_000, onLost: (error) => (lost = error) }
    )
    vi.advanceTimersByTime(1_000)
    await flush()
    expect(beats).toBe(1)
    expect(lost?.message).toBe('lease gone')
    vi.advanceTimersByTime(5_000)
    await flush()
    expect(beats).toBe(1)
  } finally {
    vi.useRealTimers()
  }
})

it('keeps beating through a transient transport error', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  try {
    let beats = 0
    let lost: Error | undefined
    startStepHeartbeat(
      async () => {
        beats += 1
        throw Object.assign(new Error('offline'), { code: 'ECONNREFUSED' })
      },
      { intervalMs: 1_000, onLost: (error) => (lost = error) }
    )
    vi.advanceTimersByTime(3_000)
    await flush()
    expect(beats).toBe(3)
    expect(lost).toBe(undefined)
  } finally {
    vi.useRealTimers()
  }
})
