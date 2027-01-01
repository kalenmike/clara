import type { ClaraThread } from '@clara/api-contract'
import { collectThreadDescendants, THREAD_CHILD_PAGE_SIZE } from '@clara/shared-types'
import { parseClaraThread, parseClaraThreads } from '../api/dto.ts'
import { query, readJson, upstreamError } from '../api/harness.ts'
import type { HarnessManager } from '../harness/manager.ts'
import { isHarnessThreadDeletionPending } from '../threads/pending-deletion.ts'

const REQUEST_TIMEOUT_MS = 5_000
const REFRESH_INTERVAL_MS = 30_000
/** Background requests one harness serves at a time. */
const HARNESS_CONCURRENCY = 4

type Refresh = { promise: Promise<void>; next?: Promise<void> }
type Gate = { active: number; waiting: Array<() => void> }

/**
 * Keeps the hub's record of the subthreads below Case threads current. Reads
 * use the recorded tree and the last seen thread values; only refreshes, which
 * run in the background, talk to the harness.
 */
export class CaseThreadTree {
  private readonly harness: HarnessManager
  private readonly log: (message: string, detail?: unknown) => void
  private readonly intervalMs: number
  private readonly lastSeen = new Map<string, ClaraThread>()
  private readonly running = new Map<string, Refresh>()
  private readonly refreshedAt = new Map<string, number>()
  private readonly gates = new Map<string, Gate>()

  constructor(options: {
    harness: HarnessManager
    log: (message: string, detail?: unknown) => void
    intervalMs?: number
  }) {
    this.harness = options.harness
    this.log = options.log
    this.intervalMs = options.intervalMs ?? REFRESH_INTERVAL_MS
  }

  /** The harness's own thread record from the last refresh since startup. */
  live(harnessID: string, threadID: string): ClaraThread | undefined {
    if (isHarnessThreadDeletionPending(this.harness.metadata, harnessID, threadID)) return undefined
    return this.lastSeen.get(treeKey(harnessID, threadID))
  }

  /** Start a refresh without waiting; skipped when one ran recently unless forced. */
  request(harnessID: string, threadID: string, force = false): void {
    if (isHarnessThreadDeletionPending(this.harness.metadata, harnessID, threadID)) return
    if (!force) {
      const key = treeKey(harnessID, threadID)
      const last = this.refreshedAt.get(key)
      if (this.running.has(key)) return
      if (last !== undefined && Date.now() - last < this.intervalMs) return
    }
    void this.refresh(harnessID, threadID)
  }

  /**
   * Refresh one tree. A call during a running refresh waits for one more pass,
   * because the running one may already have read past a new subthread. Never
   * rejects: a failed refresh keeps the recorded tree.
   */
  refresh(harnessID: string, threadID: string): Promise<void> {
    if (
      !this.isOnline(harnessID) ||
      isHarnessThreadDeletionPending(this.harness.metadata, harnessID, threadID)
    ) {
      return Promise.resolve()
    }
    const key = treeKey(harnessID, threadID)
    const current = this.running.get(key)
    if (current) {
      current.next ??= current.promise.then(() => this.refresh(harnessID, threadID))
      return current.next
    }
    const promise = this.run(harnessID, threadID)
      .catch((cause: unknown) => {
        this.log(`could not refresh Case subthreads for ${threadID}`, cause)
      })
      .finally(() => {
        this.running.delete(key)
        this.refreshedAt.set(key, Date.now())
      })
    this.running.set(key, { promise })
    return promise
  }

  setArchived(harnessID: string, threadID: string, archived: boolean): void {
    const key = treeKey(harnessID, threadID)
    const thread = this.lastSeen.get(key)
    if (!thread) return
    const time = { ...thread.time }
    if (archived) time.archived = Date.now()
    else delete time.archived
    this.lastSeen.set(key, { ...thread, time })
  }

  /** Drop a deleted thread from its parent's recorded tree. */
  forget(harnessID: string, threadID: string): void {
    const key = treeKey(harnessID, threadID)
    this.lastSeen.delete(key)
    this.refreshedAt.delete(key)
    this.harness.metadata.detachThread(harnessID, threadID)
  }

  private async run(harnessID: string, rootID: string): Promise<void> {
    const children = new Map<string, ClaraThread[]>()
    const [root] = await Promise.all([
      this.get(harnessID, `/threads/${encodeURIComponent(rootID)}`)
        .then(parseClaraThread)
        .catch((cause: unknown) => {
          this.log(`could not read Case thread ${rootID}`, cause)
          return undefined
        }),
      collectThreadDescendants(async (parentID, cursor) => {
        const page = parseClaraThreads(
          await this.get(
            harnessID,
            '/threads',
            query({
              parentID,
              order: 'desc',
              limit: THREAD_CHILD_PAGE_SIZE,
              ...(cursor ? { cursor } : {}),
            })
          )
        )
        const known = children.get(parentID) ?? []
        known.push(
          ...page.data.filter(
            (thread) =>
              !thread.fork &&
              !isHarnessThreadDeletionPending(this.harness.metadata, harnessID, thread.id)
          )
        )
        children.set(parentID, known)
        return page
      }, rootID),
    ])

    // Written only after the whole walk succeeded, so a partial read never
    // removes subthreads from a Case.
    if (root) this.lastSeen.set(treeKey(harnessID, rootID), root)
    for (const [parentID, threads] of children) {
      this.harness.metadata.replaceChildThreads(harnessID, parentID, threads)
      for (const thread of threads) this.lastSeen.set(treeKey(harnessID, thread.id), thread)
    }
  }

  private async get(harnessID: string, path: string, search?: string): Promise<unknown> {
    const gate = this.gates.get(harnessID) ?? { active: 0, waiting: [] }
    this.gates.set(harnessID, gate)
    if (gate.active >= HARNESS_CONCURRENCY) {
      // The finishing request hands its slot over, so `active` stays unchanged.
      await new Promise<void>((resolve) => gate.waiting.push(resolve))
    } else {
      gate.active += 1
    }
    try {
      const response = await this.harness.requestFor(
        harnessID,
        { method: 'GET', path, ...(search !== undefined ? { search } : {}) },
        AbortSignal.timeout(REQUEST_TIMEOUT_MS)
      )
      if (!response.ok) throw await upstreamError(response)
      return await readJson<unknown>(response)
    } finally {
      const next = gate.waiting.shift()
      if (next) next()
      else gate.active -= 1
    }
  }

  private isOnline(harnessID: string): boolean {
    try {
      return this.harness.connection(harnessID)?.online === true
    } catch {
      return false
    }
  }
}

function treeKey(harnessID: string, threadID: string): string {
  return `${harnessID}\u0000${threadID}`
}
