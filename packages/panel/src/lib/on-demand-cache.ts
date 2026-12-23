export type OnDemandEntry<T> = {
  value?: T
  /** Epoch milliseconds of the last successful load. */
  loadedAt?: number
  /** The last failure; a stale value may still be present beside it. */
  error?: unknown
  loading: boolean
}

const EMPTY: OnDemandEntry<never> = { loading: false }

/**
 * Keyed values fetched only when a surface asks for them. A fresh value is
 * reused without a request, a stale one stays readable while it reloads, and
 * concurrent loads of one key share a request.
 */
export class OnDemandCache<T> {
  private readonly entries = new Map<string, OnDemandEntry<T>>()
  private readonly inFlight = new Map<string, Promise<void>>()
  private readonly listeners = new Set<() => void>()
  private readonly freshMs: number
  private readonly clock: () => number

  constructor(freshMs: number, clock: () => number = () => Date.now()) {
    this.freshMs = freshMs
    this.clock = clock
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  get(key: string): OnDemandEntry<T> {
    return this.entries.get(key) ?? EMPTY
  }

  /** Load a key unless its value is fresh; `force` always asks again. */
  load(key: string, fetch: () => Promise<T>, options: { force?: boolean } = {}): Promise<void> {
    const pending = this.inFlight.get(key)
    if (pending) return pending
    if (!options.force && this.isFresh(key)) return Promise.resolve()

    this.set(key, { ...this.get(key), loading: true })
    const request: Promise<void> = fetch().then(
      (value) => {
        if (this.inFlight.get(key) === request) this.put(key, value)
      },
      (error: unknown) => {
        if (this.inFlight.get(key) !== request) return
        this.inFlight.delete(key)
        this.set(key, { ...this.get(key), error, loading: false })
      }
    )
    this.inFlight.set(key, request)
    return request
  }

  /** Store a value that arrived another way; an older request loses to it. */
  put(key: string, value: T): void {
    this.inFlight.delete(key)
    this.set(key, { value, loadedAt: this.clock(), loading: false })
  }

  /** Keep the value readable, but ask again on the next load. */
  invalidate(key: string): void {
    const entry = this.entries.get(key)
    if (!entry) return
    this.inFlight.delete(key)
    this.set(key, {
      ...(entry.value !== undefined ? { value: entry.value } : {}),
      loading: false,
    })
  }

  private isFresh(key: string): boolean {
    const { loadedAt, error } = this.get(key)
    return error === undefined && loadedAt !== undefined && this.clock() - loadedAt < this.freshMs
  }

  private set(key: string, entry: OnDemandEntry<T>): void {
    this.entries.set(key, entry)
    for (const listener of this.listeners) listener()
  }
}
