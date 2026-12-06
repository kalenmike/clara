import { describe, expect, it } from 'vitest'
import { TokenBucket } from '../src/pacer.ts'

describe('TokenBucket', () => {
  it('spends the burst immediately and then paces at the rate', async () => {
    const burst = new TokenBucket({ capacity: 3, rate: 1 })
    const start = Date.now()
    await burst.take(1)
    await burst.take(1)
    await burst.take(1)
    expect(Date.now() - start).toBeLessThan(50)

    const paced = new TokenBucket({ capacity: 1, rate: 50 })
    const pacedAt = Date.now()
    await paced.take(1)
    expect(Date.now() - pacedAt).toBeLessThan(50)
    await paced.take(1)
    expect(Date.now() - pacedAt).toBeGreaterThanOrEqual(10)
  })

  it('releases waiters so a close does not hold a sender open', async () => {
    const bucket = new TokenBucket({ capacity: 1, rate: 1 })
    await bucket.take(1)
    let settled = false
    void bucket.take(1).then(() => {
      settled = true
    })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(settled).toBe(false)
    bucket.release()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(settled).toBe(true)
  })

  it('drains the burst after a refusal and refills at the new rate', async () => {
    const bucket = new TokenBucket({ capacity: 4, rate: 20 })
    bucket.drain()
    const start = Date.now()
    await bucket.take(4)
    // Four tokens at twenty tokens a second is a 200 ms wait.
    expect(Date.now() - start).toBeGreaterThanOrEqual(150)
  }, 5_000)

  it('never grants a single take above the capacity', async () => {
    const bucket = new TokenBucket({ capacity: 4, rate: 1_000 })
    const start = Date.now()
    await bucket.take(4_000)
    expect(Date.now() - start).toBeLessThan(100)
  })
})
