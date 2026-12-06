/**
 * A token bucket for sealed-frame egress. The hub charges one adapter identity a
 * frame and byte budget and ends the session on the first frame above it, so a
 * sender waits for tokens instead of racing into a refusal. Waiting also gives
 * the harness response stream natural backpressure.
 */
export type TokenBucketOptions = {
  /** Tokens available at once, and the cap the bucket refills to. */
  capacity: number
  /** Tokens added per second. */
  rate: number
  /** Injectable clock, for tests. */
  now?: () => number
}

export class TokenBucket {
  private readonly capacity: number
  private readonly now: () => number
  private rate: number
  private tokens: number
  private at: number
  private timer: ReturnType<typeof setTimeout> | null = null
  private readonly waiters: Array<{ amount: number; resolve: () => void }> = []

  constructor(options: TokenBucketOptions) {
    this.capacity = Math.max(1, options.capacity)
    this.rate = Math.max(1, options.rate)
    this.now = options.now ?? Date.now
    this.tokens = this.capacity
    this.at = this.now()
  }

  /**
   * Wait for `amount` tokens. Grants are first come, first served so one large
   * frame cannot starve the frames queued behind it.
   */
  take(amount: number): Promise<void> {
    const need = Math.max(1, Math.min(Math.ceil(amount), this.capacity))
    this.refill(this.now())
    if (this.waiters.length === 0 && this.tokens >= need) {
      this.tokens -= need
      return Promise.resolve()
    }
    return new Promise((resolve) => {
      this.waiters.push({ amount: need, resolve })
      this.pump()
    })
  }

  /** Apply a new refill rate, keeping the tokens already accumulated. */
  setRate(rate: number): void {
    this.refill(this.now())
    this.rate = Math.max(1, rate)
    this.pump()
  }

  /** Drop the bucket to empty after a refusal so the next burst starts small. */
  drain(): void {
    this.refill(this.now())
    this.tokens = 0
  }

  /**
   * Settle every waiter without closing the bucket. A dropped socket cannot
   * carry the frames still waiting, so the send pump must be free to settle
   * them instead of holding callers open.
   */
  release(): void {
    this.stopTimer()
    for (const waiter of this.waiters.splice(0)) waiter.resolve()
  }

  private refill(now: number): void {
    const elapsed = Math.max(0, now - this.at)
    if (elapsed === 0) return
    this.at = now
    this.tokens = Math.min(this.capacity, this.tokens + (elapsed / 1000) * this.rate)
  }

  private pump(): void {
    if (this.timer !== null || this.waiters.length === 0) return
    this.refill(this.now())
    const head = this.waiters[0]
    if (!head) return
    if (this.tokens >= head.amount) {
      while (this.waiters.length > 0) {
        const next = this.waiters[0]
        if (!next || this.tokens < next.amount) break
        this.tokens -= next.amount
        this.waiters.shift()
        next.resolve()
      }
      if (this.waiters.length > 0) this.pump()
      return
    }
    const wait = ((head.amount - this.tokens) / this.rate) * 1000
    this.timer = setTimeout(
      () => {
        this.timer = null
        this.pump()
      },
      Math.max(1, Math.ceil(wait))
    )
    this.timer.unref?.()
  }

  private stopTimer(): void {
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = null
  }
}
