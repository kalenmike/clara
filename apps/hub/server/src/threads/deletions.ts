import type { ApiDependencies } from '../api/context.ts'
import type { HarnessEventHub } from '../harness/events.ts'
import type { HarnessManager } from '../harness/manager.ts'
import type { HarnessMetadataStore, PendingThreadDeletion } from '../harness/metadata.ts'
import type { HistoryService } from '../history/service.ts'
import type { CaseService } from '../cases/service.ts'
import type { ThreadNotesStore } from './notes.ts'
import type { ThreadStarsStore } from './stars.ts'
import { publishThreadDeleted } from './metadata-event.ts'

const RETRY_INTERVAL_MS = 30_000
const RETRY_BACKOFF_MS = 60_000
const RETRY_MAX_BACKOFF_MS = 10 * 60_000
const REQUEST_TIMEOUT_MS = 10_000

type DeletionTarget = {
  harnessID?: string
  harnessThreadID?: string
}

export type ThreadDeletionServiceOptions = {
  harness: Pick<HarnessManager, 'connection' | 'requestFor' | 'metadata' | 'subscribe'>
  history?: () => HistoryService | undefined
  cases?: () => CaseService | undefined
  notes?: () => ThreadNotesStore | undefined
  stars?: () => ThreadStarsStore | undefined
  events?: () => HarnessEventHub | undefined
  canAccess?: () => boolean
  log: (message: string, detail?: unknown) => void
  now?: () => number
  retryIntervalMs?: number
  requestTimeoutMs?: number
}

/**
 * User-authorized thread deletion. The hub hides and removes Clara data at
 * once, then persists and retries the harness-side delete until the adapter
 * confirms it. Adapter failures never turn into a user-facing refusal.
 */
export class ThreadDeletionService {
  private readonly options: ThreadDeletionServiceOptions
  private readonly metadata: HarnessMetadataStore
  private readonly retrying = new Set<string>()
  private readonly backoffUntil = new Map<string, number>()
  private timer?: ReturnType<typeof setInterval>
  private unsubscribe?: () => void

  constructor(options: ThreadDeletionServiceOptions) {
    this.options = options
    this.metadata = options.harness.metadata
  }

  start(): void {
    if (this.timer) return
    this.unsubscribe = this.options.harness.subscribe(() => {
      void this.retryPending(true)
    })
    this.timer = setInterval(() => {
      void this.retryPending()
    }, this.options.retryIntervalMs ?? RETRY_INTERVAL_MS)
    this.timer.unref?.()
    void this.retryPending(true)
  }

  stop(): void {
    this.unsubscribe?.()
    this.unsubscribe = undefined
    if (this.timer) clearInterval(this.timer)
    this.timer = undefined
  }

  /**
   * Accept a delete immediately. The row disappears and a durable pending
   * delete takes responsibility for the harness copy.
   */
  async deleteThread(publicID: string): Promise<void> {
    const pending = this.metadata.threadDeletion(publicID)
    const target = this.resolveTarget(publicID)
    if (!pending && !this.isKnown(publicID, target)) return

    if (!pending) {
      this.metadata.recordThreadDeletion({
        publicID,
        ...(target.harnessID ? { harnessID: target.harnessID } : {}),
        ...(target.harnessThreadID ? { harnessThreadID: target.harnessThreadID } : {}),
        now: this.now(),
      })
    }

    let cleaned = false
    try {
      cleaned = await this.cleanupLocal(publicID, target)
    } catch (cause) {
      this.options.log(`could not finish local cleanup for deleted thread ${publicID}`, cause)
    }
    publishThreadDeleted(this.options.events?.(), publicID)
    void this.retryOne(publicID, { cleanup: false, localCleaned: cleaned, initial: true }).catch(
      (cause) => {
        this.options.log(`could not queue harness delete for thread ${publicID}`, cause)
      }
    )
  }

  /** Retry all durable deletes whose backoff elapsed, or all when immediate. */
  async retryPending(immediate = false): Promise<void> {
    const now = this.now()
    for (const pending of this.metadata.listThreadDeletions()) {
      if (!immediate) {
        const until = this.backoffUntil.get(pending.publicID)
        if (until !== undefined && until > now) continue
      }
      await this.retryOne(pending.publicID, { cleanup: true, initial: false }).catch((cause) => {
        this.options.log(`could not retry thread delete ${pending.publicID}`, cause)
      })
    }
  }

  private resolveTarget(publicID: string): DeletionTarget {
    const pending = this.metadata.threadDeletion(publicID)
    const local = this.metadata.threadForPublicId(publicID)
    const history =
      !local && !pending ? this.options.history?.()?.getCapturedThread(publicID) : undefined
    const harnessID = pending?.harnessID ?? local?.harnessID ?? history?.harnessID
    const harnessThreadID = pending?.harnessThreadID ?? local?.threadID ?? history?.harnessThreadID
    return {
      ...(harnessID ? { harnessID } : {}),
      ...(harnessThreadID ? { harnessThreadID } : {}),
    }
  }

  private isKnown(publicID: string, target: DeletionTarget): boolean {
    if (target.harnessID || target.harnessThreadID) return true
    if (this.metadata.threadForPublicId(publicID)) return true
    const history = this.options.history?.()
    return Boolean(history?.threadKnown(publicID) || history?.getCapturedThread(publicID))
  }

  private async cleanupLocal(publicID: string, target: DeletionTarget): Promise<boolean> {
    let ok = true
    const harnessID = target.harnessID
    const harnessThreadID = target.harnessThreadID

    if (harnessID && harnessThreadID) {
      try {
        this.options.cases?.()?.removeThreadLinks(harnessID, harnessThreadID)
      } catch (cause) {
        ok = false
        this.options.log(
          `could not remove Case links for deleted thread ${publicID} (${harnessID}/${harnessThreadID})`,
          cause
        )
      }
    }
    try {
      this.options.notes?.()?.remove(publicID)
    } catch (cause) {
      ok = false
      this.options.log(`could not remove notes for deleted thread ${publicID}`, cause)
    }
    try {
      this.options.stars?.()?.removeThread(publicID)
    } catch (cause) {
      ok = false
      this.options.log(`could not remove stars for deleted thread ${publicID}`, cause)
    }
    try {
      this.metadata.removeThread(publicID, harnessID, harnessThreadID)
    } catch (cause) {
      ok = false
      this.options.log(`could not remove registry row for deleted thread ${publicID}`, cause)
    }

    const history = this.options.history?.()
    if (history && history.threadKnown(publicID)) {
      try {
        await history.deleteThread(publicID, {
          ...(harnessID ? { harnessID } : {}),
          ...(harnessThreadID ? { harnessThreadID } : {}),
        })
      } catch (cause) {
        ok = false
        this.options.log(`could not remove history for deleted thread ${publicID}`, cause)
      }
      if (history.threadKnown(publicID)) {
        ok = false
        this.options.log(`history cleanup is incomplete for deleted thread ${publicID}`)
      }
    }
    return ok
  }

  private async retryOne(
    publicID: string,
    options: { cleanup: boolean; initial: boolean; localCleaned?: boolean }
  ): Promise<void> {
    if (this.retrying.has(publicID)) return
    this.retrying.add(publicID)
    try {
      const pending = this.metadata.threadDeletion(publicID)
      if (!pending) return
      const target = this.resolveTarget(publicID)
      let cleaned = options.localCleaned ?? true
      if (options.cleanup) {
        cleaned = await this.cleanupLocal(publicID, target)
      }
      if (!cleaned) {
        this.scheduleBackoff(publicID, pending.attempts)
        return
      }
      const result = await this.deleteOnHarness(pending, options.initial)
      if (result === 'confirmed' || result === 'unmapped') {
        if (result === 'confirmed' && pending.attempts > 0) {
          this.options.log(
            `completed pending delete for thread ${publicID} on harness ${pending.harnessID ?? 'unknown'}`
          )
        }
        this.backoffUntil.delete(publicID)
        this.metadata.clearThreadDeletion(publicID)
        return
      }
      const next = this.metadata.threadDeletion(publicID)
      this.scheduleBackoff(publicID, next?.attempts ?? pending.attempts + 1)
    } finally {
      this.retrying.delete(publicID)
    }
  }

  private async deleteOnHarness(
    pending: PendingThreadDeletion,
    initial: boolean
  ): Promise<'confirmed' | 'pending' | 'unmapped'> {
    const { harnessID, harnessThreadID } = pending
    if (!harnessID || !harnessThreadID) return 'unmapped'

    const connection = this.options.harness.connection(harnessID)
    if (!connection) {
      this.recordAttempt(pending, 'harness_missing', 'That harness is no longer paired.', initial)
      return 'pending'
    }
    if (this.options.canAccess && !this.options.canAccess()) {
      this.recordAttempt(
        pending,
        'disabled',
        'Harness access is disabled by an admin setting.',
        initial
      )
      return 'pending'
    }
    if (!connection.online || connection.harnessReachable === false) {
      this.recordAttempt(pending, 'harness_offline', 'That harness adapter is offline.', initial)
      return 'pending'
    }

    const controller = new AbortController()
    const timeout = setTimeout(
      () => controller.abort(),
      this.options.requestTimeoutMs ?? REQUEST_TIMEOUT_MS
    )
    timeout.unref?.()
    try {
      const response = await this.options.harness.requestFor(
        harnessID,
        {
          method: 'DELETE',
          path: `/threads/${encodeURIComponent(harnessThreadID)}`,
        },
        controller.signal
      )
      if (response.ok || response.status === 404) return 'confirmed'
      const body = await response.text().catch(() => '')
      const failure = parseFailure(body)
      this.recordAttempt(
        pending,
        failure.code ?? (response.status >= 500 ? 'upstream_error' : 'delete_failed'),
        failure.message || `The harness adapter responded with ${response.status}`,
        initial
      )
      return 'pending'
    } catch (cause) {
      if (controller.signal.aborted) {
        this.recordAttempt(
          pending,
          'adapter_timeout',
          'The harness adapter did not answer in time.',
          initial
        )
        return 'pending'
      }
      this.recordAttempt(
        pending,
        errorCode(cause) ?? 'upstream_error',
        errorMessage(cause),
        initial
      )
      return 'pending'
    } finally {
      clearTimeout(timeout)
    }
  }

  private recordAttempt(
    pending: PendingThreadDeletion,
    code: string,
    message: string,
    initial: boolean
  ): void {
    const before = this.metadata.threadDeletion(pending.publicID)
    const lastError = `${code}: ${message}`
    const now = this.now()
    this.metadata.recordThreadDeletionAttempt(pending.publicID, lastError, now)
    const attempts = (before?.attempts ?? pending.attempts) + 1
    const changed = before?.lastError !== lastError
    if (initial || attempts === 1 || changed || attempts % 5 === 0) {
      const where = `${pending.harnessID ?? 'unknown harness'}/${pending.harnessThreadID ?? 'unknown thread'}`
      this.options.log(
        `could not delete thread ${pending.publicID} on ${where} (${code}); Clara removed it and will retry: ${message}`,
        new Error(message)
      )
    }
  }

  private scheduleBackoff(publicID: string, attempts: number): void {
    const delay = Math.min(
      RETRY_MAX_BACKOFF_MS,
      RETRY_BACKOFF_MS * 2 ** Math.min(Math.max(attempts, 0), 4)
    )
    this.backoffUntil.set(publicID, this.now() + delay)
  }

  private now(): number {
    return (this.options.now ?? Date.now)()
  }
}

export function createThreadDeletionService(deps: ApiDependencies): ThreadDeletionService {
  return new ThreadDeletionService({
    harness: deps.harness,
    history: deps.history,
    cases: deps.cases,
    notes: deps.threadNotes,
    stars: deps.threadStars,
    events: deps.events,
    canAccess: deps.canAccess,
    log: deps.log,
  })
}

function parseFailure(body: string): { code?: string; message?: string } {
  if (!body.trim()) return {}
  try {
    const parsed = JSON.parse(body) as {
      error?: { code?: unknown; message?: unknown }
      code?: unknown
      message?: unknown
    }
    const code = parsed.error?.code ?? parsed.code
    const message = parsed.error?.message ?? parsed.message
    return {
      ...(typeof code === 'string' && code ? { code } : {}),
      ...(typeof message === 'string' && message ? { message } : {}),
    }
  } catch {
    return { message: body.trim().slice(0, 300) }
  }
}

function errorCode(cause: unknown): string | undefined {
  if (!cause || typeof cause !== 'object' || !('code' in cause)) return undefined
  const code = (cause as { code?: unknown }).code
  return typeof code === 'string' && code ? code : undefined
}

function errorMessage(cause: unknown): string {
  if (cause instanceof Error && cause.message) return cause.message
  return String(cause)
}
