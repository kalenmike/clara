import type { HarnessConnection } from '../harness/types.ts'
import type { HarnessManager } from '../harness/manager.ts'
import { cascadeThreadArchive } from './archive.ts'

/** A backfill covers every archived root on one harness, so allow a long pass. */
const BACKFILL_TIMEOUT_MS = 5 * 60_000
/** Retry a failed online backfill no more often than this. */
const RETRY_COOLDOWN_MS = 60_000

export type ArchiveBackfillOptions = {
  harness: HarnessManager
  log: (message: string, detail?: unknown) => void
}

/**
 * Reconcile threads archived before the cascade existed. The pass runs once
 * per harness after it reconnects, in the background, and only walks parents
 * the hub already records as archived. A successful pass writes the marker;
 * a failed pass keeps the harness pending and retries on a later change.
 */
export class ArchiveBackfill {
  private readonly options: ArchiveBackfillOptions
  private readonly inFlight = new Set<string>()
  private readonly online = new Set<string>()
  private readonly lastAttempt = new Map<string, number>()
  private readonly tasks = new Set<Promise<void>>()
  private readonly abort = new AbortController()
  private unsubscribe?: () => void
  private stopped = false

  constructor(options: ArchiveBackfillOptions) {
    this.options = options
  }

  start(): void {
    if (this.unsubscribe) return
    this.unsubscribe = this.options.harness.subscribe(() => this.sync())
    this.sync()
  }

  async stop(): Promise<void> {
    this.stopped = true
    this.unsubscribe?.()
    this.unsubscribe = undefined
    this.abort.abort()
    await Promise.allSettled([...this.tasks])
  }

  /** Start a pending pass for every online harness that needs one. */
  sync(): void {
    if (this.stopped) return
    const current = new Set<string>()
    const now = Date.now()
    for (const connection of this.options.harness.list()) {
      if (!connection.online) continue
      current.add(connection.harnessId)
      const reconnected = !this.online.has(connection.harnessId)
      if (reconnected) this.lastAttempt.delete(connection.harnessId)
      if (this.options.harness.metadata.isArchiveBackfilled(connection.harnessId)) continue
      if (this.inFlight.has(connection.harnessId)) continue
      if (!reconnected) {
        const last = this.lastAttempt.get(connection.harnessId) ?? 0
        if (now - last < RETRY_COOLDOWN_MS) continue
      }
      this.lastAttempt.set(connection.harnessId, now)
      this.track(this.run(connection.harnessId))
    }

    this.online.clear()
    for (const harnessID of current) this.online.add(harnessID)
  }

  /** Apply the archive cascade to one harness, leaving the marker on failure. */
  async run(
    harnessID: string,
    signal: AbortSignal = AbortSignal.any([
      this.abort.signal,
      AbortSignal.timeout(BACKFILL_TIMEOUT_MS),
    ])
  ): Promise<void> {
    if (this.stopped) return
    if (this.inFlight.has(harnessID)) return
    if (this.options.harness.metadata.isArchiveBackfilled(harnessID)) return

    this.inFlight.add(harnessID)
    try {
      const roots = this.options.harness.metadata.archivedThreadIds(harnessID)
      const visited = new Set<string>()
      let failed = false

      for (const root of roots) {
        if (this.stopped) break
        if (visited.has(root)) continue
        if (signal.aborted) {
          failed = true
          break
        }
        if (!isOnline(this.options.harness, harnessID)) {
          failed = true
          break
        }
        try {
          await cascadeThreadArchive(this.options, harnessID, root, true, signal, visited)
        } catch (cause) {
          if (this.stopped || signal.aborted) {
            failed = true
            break
          }
          failed = true
          this.options.log(`could not backfill archived sub-agent threads for ${root}`, cause)
        }
      }

      if (failed) {
        if (!this.stopped) {
          this.options.log(`sub-agent archive backfill incomplete for ${harnessID}; retrying later`)
        }
        return
      }
      if (this.stopped) return

      this.options.harness.metadata.markArchiveBackfilled(harnessID)
      this.options.log(`sub-agent archive backfill complete for ${harnessID}`)
    } catch (cause) {
      if (!this.stopped) {
        this.options.log(
          `sub-agent archive backfill failed for ${harnessID}; retrying later`,
          cause
        )
      }
    } finally {
      this.inFlight.delete(harnessID)
    }
  }

  private track(task: Promise<void>): void {
    this.tasks.add(task)
    void task.then(
      () => this.tasks.delete(task),
      () => this.tasks.delete(task)
    )
  }
}

function isOnline(harness: HarnessManager, harnessID: string): boolean {
  const connection: HarnessConnection | undefined = harness.connection(harnessID)
  return connection?.online === true
}
