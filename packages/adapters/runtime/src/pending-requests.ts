type Pending = {
  label?: string
  resolve: (value: unknown) => void
  reject: (cause: unknown) => void
  timer?: NodeJS.Timeout
}

export type PendingRequest = Pick<Pending, 'label' | 'resolve' | 'reject'>

/** The requests a client has sent to its harness and not yet had answered. */
export class PendingRequests<ID extends string | number> {
  private readonly entries = new Map<ID, Pending>()

  /**
   * Track a request until `take` or `failAll` settles it. With a `timeoutMs`
   * above 0 it rejects with `timeout()` when the answer does not arrive.
   */
  add<T>(
    id: ID,
    options: { label?: string; timeoutMs?: number; timeout?: () => unknown } = {}
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const entry: Pending = { resolve: (value) => resolve(value as T), reject }
      if (options.label !== undefined) entry.label = options.label
      const { timeoutMs, timeout } = options
      if (timeoutMs && timeoutMs > 0) {
        entry.timer = setTimeout(() => {
          this.entries.delete(id)
          reject(timeout ? timeout() : new Error('The harness did not answer in time'))
        }, timeoutMs)
        entry.timer.unref?.()
      }
      this.entries.set(id, entry)
    })
  }

  /** Remove a request so the caller can resolve or reject it. */
  take(id: ID): PendingRequest | undefined {
    const entry = this.entries.get(id)
    if (!entry) return undefined
    this.entries.delete(id)
    clearTimeout(entry.timer)
    return entry
  }

  /** The oldest pending request with this label. */
  findByLabel(label: string): ID | undefined {
    for (const [id, entry] of this.entries) {
      if (entry.label === label) return id
    }
    return undefined
  }

  failAll(cause: unknown): void {
    const entries = [...this.entries.values()]
    this.entries.clear()
    for (const entry of entries) {
      clearTimeout(entry.timer)
      entry.reject(cause)
    }
  }
}
