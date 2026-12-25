import type { HarnessMetadataStore, WokenThread } from '../harness/metadata.ts'

/** The shortest snooze is 30 minutes, so a minute of slack is not noticeable. */
const SWEEP_INTERVAL_MS = 60_000

export type SnoozeExpiryOptions = {
  metadata: Pick<HarnessMetadataStore, 'wakeExpiredSnoozes'>
  durationMs: () => number
  /** Runs once per returned thread to refresh saved copies and clients. */
  onWake: (thread: WokenThread) => void
  log: (message: string, detail?: unknown) => void
  now?: () => number
}

/**
 * Return snoozed threads to their mailbox once the hub-wide snooze time has
 * passed. The hub owns the clock, so it works with no client open and while a
 * harness is offline.
 */
export class SnoozeExpiry {
  private readonly options: SnoozeExpiryOptions
  private timer?: ReturnType<typeof setInterval>

  constructor(options: SnoozeExpiryOptions) {
    this.options = options
  }

  start(): void {
    if (this.timer) return
    this.sweep()
    this.timer = setInterval(() => this.sweep(), SWEEP_INTERVAL_MS)
    this.timer.unref?.()
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = undefined
  }

  sweep(): void {
    const now = (this.options.now ?? Date.now)()
    let woken: WokenThread[]
    try {
      woken = this.options.metadata.wakeExpiredSnoozes(now - this.options.durationMs(), now)
    } catch (cause) {
      this.options.log('could not check for expired snoozes', cause)
      return
    }
    for (const thread of woken) {
      try {
        this.options.onWake(thread)
      } catch (cause) {
        this.options.log(`could not announce the ended snooze for ${thread.publicID}`, cause)
      }
    }
    if (woken.length > 0) this.options.log(`returned ${woken.length} snoozed thread(s)`)
  }
}
