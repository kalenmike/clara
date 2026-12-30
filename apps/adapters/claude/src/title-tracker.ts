const TITLE_CHECK_MS = 2_000

type Watch = {
  timer: ReturnType<typeof setTimeout>
  /** The turn is over; the pending check is the last one. */
  ending: boolean
}

/**
 * Announces the titles Claude Code generates. It writes them to the session
 * file while a turn runs and sends no event, so read them until the turn ends.
 */
export class ThreadTitleTracker {
  private readonly announced = new Map<string, string>()
  private readonly watches = new Map<string, Watch>()
  private readonly read: (threadID: string) => Promise<string | undefined>
  private readonly onChange: (threadID: string, title: string) => void

  constructor(
    read: (threadID: string) => Promise<string | undefined>,
    onChange: (threadID: string, title: string) => void
  ) {
    this.read = read
    this.onChange = onChange
  }

  start(threadID: string): void {
    this.cancel(threadID)
    this.schedule(threadID, false)
  }

  /** Check once more after the turn, for a title written as it ended. */
  finish(threadID: string): void {
    if (!this.watches.has(threadID)) return
    this.cancel(threadID)
    this.schedule(threadID, true)
  }

  forget(threadID: string): void {
    this.cancel(threadID)
    this.announced.delete(threadID)
  }

  close(): void {
    for (const threadID of [...this.watches.keys()]) this.cancel(threadID)
  }

  private cancel(threadID: string): void {
    const watch = this.watches.get(threadID)
    if (watch) clearTimeout(watch.timer)
    this.watches.delete(threadID)
  }

  private schedule(threadID: string, ending: boolean): void {
    const timer = setTimeout(() => void this.check(threadID, watch), TITLE_CHECK_MS)
    timer.unref?.()
    const watch: Watch = { timer, ending }
    this.watches.set(threadID, watch)
  }

  private async check(threadID: string, watch: Watch): Promise<void> {
    const title = await this.read(threadID).catch(() => undefined)
    // The watch was replaced or cancelled during the read.
    if (this.watches.get(threadID) !== watch) return
    if (title && this.announced.get(threadID) !== title) {
      this.announced.set(threadID, title)
      this.onChange(threadID, title)
    }
    if (watch.ending) this.watches.delete(threadID)
    else this.schedule(threadID, false)
  }
}
