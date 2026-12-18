import { join } from 'node:path'
import type { ClaraThreadMessage } from '@clara/api-contract'
import type { HarnessEvent } from '../harness/events.ts'
import type { HarnessManager } from '../harness/manager.ts'
import type { ClaraDatabase } from '../store/database.ts'
import type { SettingsStore } from '../store/settings.ts'
import { loadThreadMessageSnapshot, loadThreadMessageSuffix } from './harness.ts'
import {
  cleanupDeletedTranscriptLogs,
  deleteTranscriptLog,
  hashMessageContent,
  ThreadNotFoundError,
  TranscriptLogReader,
  TranscriptLogWriter,
  type TranscriptMessage,
  type TranscriptSnapshot,
} from './log/index.ts'
import {
  desiredRecords,
  planReconcile,
  replaceOperationID,
  type DesiredMessageRecord,
  type MessageAnchor,
} from './reconcile.ts'
import { HistoryMetadataStore, type HistoryCaptureStatus } from './store.ts'

const REQUEST_TIMEOUT_MS = 60_000
const MAX_CAPTURES = 4
const SETTLE_DEBOUNCE_MS = 250
const LIVE_DEBOUNCE_MS = 600

export type HistoryScheduler = {
  now: () => number
  setTimeout: (callback: () => void, ms: number) => unknown
  clearTimeout: (handle: unknown) => void
}

const systemScheduler: HistoryScheduler = {
  now: () => Date.now(),
  setTimeout: (callback, ms) => {
    const timer = setTimeout(callback, ms)
    timer.unref?.()
    return timer
  },
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
}

export type HistoryEventSource = {
  subscribe(listener: (frame: HarnessEvent) => void): () => void
}

export type HistoryServiceOptions = {
  db: ClaraDatabase
  harness: HarnessManager
  settings: SettingsStore
  events: HistoryEventSource
  /** Hub data directory; logs live under `<dataDir>/history`. */
  dataDir: string
  /** Override the derived log root, mainly for focused tests. */
  rootDir?: string
  canAccess?: () => boolean
  log?: (message: string, detail?: unknown) => void
  scheduler?: HistoryScheduler
  requestTimeoutMs?: number
  /** Cursor page bound for one complete adapter snapshot. Defaults to 100. */
  maxSnapshotPages?: number
  /** Newest-page bound before an incremental capture escalates to a full snapshot. */
  maxIncrementalPages?: number
}

export type HistoryCaptureReason = 'settle' | 'live' | 'backfill' | 'full' | 'manual'

/** Read result for the later transcript route integration. Never calls an adapter. */
export type HistoryReadResult =
  | {
      enabled: false
      source: 'adapter'
      threadID: string
    }
  | {
      enabled: true
      source: 'log'
      threadID: string
      /**
       * `pending` means no complete capture exists yet, `incomplete` means a
       * gap/error or unresolved log reference exists, and `ready` means the
       * log holds the last complete snapshot (which may be an empty thread).
       */
      status: HistoryCaptureStatus
      snapshot: TranscriptSnapshot | null
      /** Current visible resolved messages in log order. */
      messages: TranscriptMessage[]
      unresolvedRefs: string[]
      lastCaptureAt?: number
      lastError?: string
      gap?: string
      snapshotDigest?: string
    }

type CaptureRequest = {
  threadID: string
  harnessID: string
  harnessThreadID: string
  reason: HistoryCaptureReason
}

type PendingCapture = CaptureRequest & {
  handle: unknown
}

type KnownThread = {
  threadID: string
  harnessID: string
  harnessThreadID: string
}

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

/**
 * Coordinates opt-in captures of settled adapter messages into the append-only
 * transcript log. Capture is keyed by the hub public thread ID, serialized per
 * thread, and only derives reads from the log; the adapter is contacted solely
 * to refresh snapshots while the setting is enabled.
 */
export class HistoryService {
  private readonly options: HistoryServiceOptions
  private readonly store: HistoryMetadataStore
  private readonly reader: TranscriptLogReader
  private readonly rootDir: string
  private readonly scheduler: HistoryScheduler
  private readonly pending = new Map<string, PendingCapture>()
  private readonly chains = new Map<string, Promise<void>>()
  private readonly deletedThreads = new Set<string>()
  private readonly slots: Array<() => void> = []
  private activeSlots = 0
  private online = new Set<string>()
  private enabledState = false
  private running = false
  private unsubscribeEvents?: () => void
  private unsubscribeHarness?: () => void

  constructor(options: HistoryServiceOptions) {
    this.options = options
    this.store = new HistoryMetadataStore(options.db)
    this.rootDir = options.rootDir ?? join(options.dataDir, 'history')
    this.reader = new TranscriptLogReader(this.rootDir)
    this.scheduler = options.scheduler ?? systemScheduler
  }

  get logRoot(): string {
    return this.rootDir
  }

  historyEnabled(): boolean {
    return this.options.settings.getHistoryEnabled()
  }

  start(): void {
    if (this.running) {
      this.refresh()
      return
    }
    this.running = true
    this.cleanupPendingDeletes()
    this.unsubscribeEvents = this.options.events.subscribe((frame) =>
      this.handleHarnessEvent(frame)
    )
    this.unsubscribeHarness = this.options.harness.subscribe(() => this.sync())
    this.refresh()
  }

  async stop(): Promise<void> {
    if (!this.running) return
    this.running = false
    this.enabledState = false
    this.online.clear()
    this.unsubscribeEvents?.()
    this.unsubscribeEvents = undefined
    this.unsubscribeHarness?.()
    this.unsubscribeHarness = undefined
    this.clearPending()
    await Promise.allSettled([...this.chains.values()])
  }

  /** Re-read the setting gate and reconcile enabled captures. */
  refresh(): void {
    if (!this.running) return
    if (!this.enabled()) {
      this.enabledState = false
      this.online.clear()
      this.clearPending()
      return
    }
    this.sync()
  }

  /** Reconcile online harnesses, backfilling every newly seen/reconnected one. */
  sync(): void {
    if (!this.running) return
    if (!this.enabled()) {
      this.enabledState = false
      this.online.clear()
      return
    }
    if (!this.enabledState) {
      this.enabledState = true
      this.online.clear()
    }
    const online = new Set(
      this.options.harness
        .list()
        .filter((connection) => connection.online)
        .map((connection) => connection.harnessId)
    )
    const reconnected = [...online].filter((harnessID) => !this.online.has(harnessID))
    this.online = online
    for (const harnessID of reconnected) {
      void this.reconcileHarness(harnessID).catch((cause) => {
        this.options.log?.(`could not reconcile history for ${harnessID}`, cause)
      })
    }
  }

  /**
   * Queue and await refreshes for every known thread on one online harness.
   * Per-thread serialization makes this safe to call while live events capture.
   */
  async reconcileHarness(harnessID: string): Promise<void> {
    if (!this.isActive()) return
    const connection = this.options.harness.connection(harnessID)
    if (!connection?.online) return
    const tasks = this.knownThreadsForHarness(harnessID).map((target) =>
      this.enqueueCapture({
        threadID: target.threadID,
        harnessID: target.harnessID,
        harnessThreadID: target.harnessThreadID,
        reason: 'backfill',
      })
    )
    await Promise.allSettled(tasks)
  }

  /** Capture one thread by its hub public ID on demand. */
  async captureThread(threadID: string): Promise<void> {
    if (!this.isActive() || this.deletedThreads.has(threadID)) return
    const target = this.options.harness.metadata.threadForPublicId(threadID)
    if (!target) {
      this.options.log?.(`history capture skipped for unknown thread ${threadID}`)
      return
    }
    await this.enqueueCapture({
      threadID,
      harnessID: target.harnessID,
      harnessThreadID: target.threadID,
      reason: 'manual',
    })
  }

  /** Capture one adapter thread after ensuring its stable public ID exists. */
  async captureHarnessThread(
    harnessID: string,
    harnessThreadID: string
  ): Promise<string | undefined> {
    if (!this.isActive()) return undefined
    const threadID = this.options.harness.metadata.ensureThread(harnessID, harnessThreadID)
    if (this.deletedThreads.has(threadID)) return threadID
    await this.enqueueCapture({
      threadID,
      harnessID,
      harnessThreadID,
      reason: 'manual',
    })
    return threadID
  }

  /**
   * Read a transcript from the log only. Disabled means the caller should use
   * the adapter path; enabled always answers from capture metadata plus disk.
   */
  readThread(threadID: string): HistoryReadResult {
    if (!this.options.settings.getHistoryEnabled()) {
      return { enabled: false, source: 'adapter', threadID }
    }
    const metadata = this.store.get(threadID)
    if (metadata?.deleting) {
      return {
        enabled: true,
        source: 'log',
        threadID,
        status: 'pending',
        snapshot: null,
        messages: [],
        unresolvedRefs: [],
        ...(metadata.lastCaptureAt !== undefined ? { lastCaptureAt: metadata.lastCaptureAt } : {}),
        ...(metadata.snapshotDigest ? { snapshotDigest: metadata.snapshotDigest } : {}),
      }
    }
    let snapshot: TranscriptSnapshot | null = null
    let logError: string | undefined
    try {
      snapshot = this.reader.read(threadID)
    } catch (cause) {
      if (!(cause instanceof ThreadNotFoundError)) logError = errorMessage(cause)
    }

    let status: HistoryCaptureStatus
    let gap = metadata?.gap
    let lastError = metadata?.lastError
    if (logError) {
      status = 'incomplete'
      gap ??= 'log_error'
      lastError ??= logError
    } else if (snapshot?.status === 'incomplete' || metadata?.status === 'incomplete') {
      status = 'incomplete'
    } else if (snapshot) {
      status = 'ready'
    } else if (metadata?.status === 'ready') {
      status = 'incomplete'
      gap ??= 'log_missing'
      lastError ??= 'The captured transcript log is missing from disk.'
    } else {
      status = 'pending'
    }

    const messages = snapshot ? currentMessages(snapshot) : []
    return {
      enabled: true,
      source: 'log',
      threadID,
      status,
      snapshot,
      messages,
      unresolvedRefs: snapshot?.unresolvedRefs ?? [],
      ...(metadata?.lastCaptureAt !== undefined ? { lastCaptureAt: metadata.lastCaptureAt } : {}),
      ...(lastError ? { lastError } : {}),
      ...(gap ? { gap } : {}),
      ...(metadata?.snapshotDigest ? { snapshotDigest: metadata.snapshotDigest } : {}),
    }
  }

  /**
   * Remove one thread's log and metadata regardless of the capture setting.
   * The metadata tombstone is written first and the log is renamed into hidden
   * trash before removal, so a crash at any step finishes on the next start.
   */
  async deleteThread(
    threadID: string,
    target?: { harnessID?: string; harnessThreadID?: string }
  ): Promise<void> {
    this.deletedThreads.add(threadID)
    const scheduled = this.pending.get(threadID)
    if (scheduled) {
      this.scheduler.clearTimeout(scheduled.handle)
      this.pending.delete(threadID)
    }
    await this.runExclusive(threadID, async () => {
      const found = target ? undefined : this.options.harness.metadata.threadForPublicId(threadID)
      const mapping = target
        ? {
            ...(target.harnessID ? { harnessID: target.harnessID } : {}),
            ...(target.harnessThreadID ? { harnessThreadID: target.harnessThreadID } : {}),
          }
        : found
          ? { harnessID: found.harnessID, harnessThreadID: found.threadID }
          : undefined
      this.markAndRemoveThread(threadID, mapping)
    })
  }

  async deleteHarnessThread(harnessID: string, harnessThreadID: string): Promise<void> {
    const publicID = this.options.harness.metadata.publicIdForThread(harnessID, harnessThreadID)
    if (!publicID) return
    await this.deleteThread(publicID, { harnessID, harnessThreadID })
  }

  /** Run pending debounces and wait for every capture/delete to finish. */
  async flush(): Promise<void> {
    for (let pass = 0; pass < 25; pass += 1) {
      for (const [threadID, capture] of [...this.pending]) {
        this.scheduler.clearTimeout(capture.handle)
        this.pending.delete(threadID)
        this.enqueueCapture(capture)
      }
      const chains = [...this.chains.values()]
      if (chains.length > 0) await Promise.allSettled(chains)
      if (this.pending.size === 0 && this.chains.size === 0) return
    }
  }

  handleHarnessEvent(frame: HarnessEvent): void {
    if (!this.running) return
    const { harnessID, event } = frame
    if (!('threadID' in event.data) || typeof event.data.threadID !== 'string') return
    const harnessThreadID = event.data.threadID

    if (event.type === 'thread.deleted') {
      void this.deleteHarnessThread(harnessID, harnessThreadID)
      return
    }
    if (!this.isActive()) return

    const reason = eventReason(event.type)
    if (!reason && event.type !== 'thread.created') return

    const threadID =
      this.options.harness.metadata.publicIdForThread(harnessID, harnessThreadID) ??
      this.options.harness.metadata.ensureThread(harnessID, harnessThreadID)
    if (this.deletedThreads.has(threadID)) return
    if (event.type === 'thread.created') {
      this.store.ensurePending({ threadID, harnessID, harnessThreadID, now: this.scheduler.now() })
      return
    }
    if (!reason) return
    this.scheduleCapture(
      { threadID, harnessID, harnessThreadID },
      reason,
      reason === 'full'
        ? SETTLE_DEBOUNCE_MS
        : reason === 'settle'
          ? SETTLE_DEBOUNCE_MS
          : LIVE_DEBOUNCE_MS
    )
  }

  private enabled(): boolean {
    return this.options.settings.getHistoryEnabled() && (this.options.canAccess?.() ?? true)
  }

  private isActive(): boolean {
    return this.running && this.enabled()
  }

  private knownThreadsForHarness(harnessID: string): KnownThread[] {
    const targets = new Map<string, KnownThread>()
    const metadata = this.options.harness.metadata as {
      listThreads?: () => Array<{ publicID: string; harnessID: string; threadID: string }>
    }
    const rows = typeof metadata.listThreads === 'function' ? metadata.listThreads() : []
    for (const row of rows) {
      if (row.harnessID !== harnessID) continue
      targets.set(row.publicID, {
        threadID: row.publicID,
        harnessID: row.harnessID,
        harnessThreadID: row.threadID,
      })
    }
    for (const metadata of this.store.listForHarness(harnessID)) {
      if (!metadata.harnessThreadID || targets.has(metadata.threadID)) continue
      targets.set(metadata.threadID, {
        threadID: metadata.threadID,
        harnessID,
        harnessThreadID: metadata.harnessThreadID,
      })
    }
    return [...targets.values()].filter((target) => !this.deletedThreads.has(target.threadID))
  }

  private scheduleCapture(
    target: Pick<KnownThread, 'threadID' | 'harnessID' | 'harnessThreadID'>,
    reason: HistoryCaptureReason,
    delay: number
  ): void {
    if (!this.isActive()) return
    const existing = this.pending.get(target.threadID)
    if (existing) this.scheduler.clearTimeout(existing.handle)
    const capture: PendingCapture = {
      ...target,
      reason: mergeReason(existing?.reason, reason),
      handle: undefined,
    }
    capture.handle = this.scheduler.setTimeout(() => {
      if (this.pending.get(target.threadID) !== capture) return
      this.pending.delete(target.threadID)
      this.enqueueCapture(capture)
    }, delay)
    this.pending.set(target.threadID, capture)
  }

  private enqueueCapture(capture: CaptureRequest): Promise<void> {
    if (!this.isActive()) return Promise.resolve()
    if (this.deletedThreads.has(capture.threadID)) return Promise.resolve()
    const scheduled = this.pending.get(capture.threadID)
    if (scheduled && scheduled !== capture) {
      this.scheduler.clearTimeout(scheduled.handle)
      this.pending.delete(capture.threadID)
    }
    return this.runExclusive(capture.threadID, () => this.capture(capture))
  }

  private runExclusive(threadID: string, task: () => Promise<void>): Promise<void> {
    const previous = this.chains.get(threadID) ?? Promise.resolve()
    const next = previous.catch(() => undefined).then(task)
    const tracked = next.finally(() => {
      if (this.chains.get(threadID) === tracked) this.chains.delete(threadID)
    })
    this.chains.set(threadID, tracked)
    return tracked
  }

  private async withCaptureSlot<T>(task: () => Promise<T>): Promise<T> {
    if (this.activeSlots >= MAX_CAPTURES) {
      await new Promise<void>((resolve) => this.slots.push(resolve))
    }
    this.activeSlots += 1
    try {
      return await task()
    } finally {
      this.activeSlots -= 1
      const next = this.slots.shift()
      next?.()
    }
  }

  private async capture(capture: CaptureRequest): Promise<void> {
    if (!this.isActive() || this.deletedThreads.has(capture.threadID)) return
    const { threadID, harnessID, harnessThreadID } = capture
    const current = this.store.get(threadID)
    if (current?.deleting) return
    const now = this.scheduler.now()
    this.store.ensurePending({ threadID, harnessID, harnessThreadID, now })
    const connection = this.options.harness.connection(harnessID)
    if (!connection?.online) return

    try {
      await this.withCaptureSlot(async () => {
        if (!this.isActive() || this.deletedThreads.has(threadID)) return
        const signal = AbortSignal.timeout(this.options.requestTimeoutMs ?? REQUEST_TIMEOUT_MS)
        if (capture.reason === 'live' || capture.reason === 'settle') {
          const incremental = await this.tryIncrementalCapture(
            threadID,
            harnessID,
            harnessThreadID,
            signal
          )
          if (!this.isActive() || this.deletedThreads.has(threadID)) return
          if (this.store.get(threadID)?.deleting) return
          if (incremental) {
            this.store.markReady({
              threadID,
              harnessID,
              harnessThreadID,
              capturedAt: this.scheduler.now(),
              snapshotDigest: incremental.digest,
              revision: incremental.revision,
              messageCount: incremental.messageCount,
            })
            return
          }
        }
        const snapshot = await loadThreadMessageSnapshot(
          this.options.harness,
          harnessID,
          harnessThreadID,
          signal,
          {
            ...(this.options.maxSnapshotPages !== undefined
              ? { maxPages: this.options.maxSnapshotPages }
              : {}),
          }
        )
        if (!this.isActive() || this.deletedThreads.has(threadID)) return
        if (this.store.get(threadID)?.deleting) return
        const capturedAt = this.scheduler.now()
        if (!snapshot.complete) {
          this.store.markIncomplete({
            threadID,
            harnessID,
            harnessThreadID,
            capturedAt,
            gap: 'snapshot_truncated',
            lastError: `The adapter message snapshot was still truncated after ${snapshot.pages} page(s).`,
            snapshotDigest: snapshot.digest,
          })
          return
        }
        const desired = desiredRecords(snapshot.messages)
        const applied = this.applySnapshot(threadID, desired)
        this.store.markReady({
          threadID,
          harnessID,
          harnessThreadID,
          capturedAt,
          snapshotDigest: snapshot.digest,
          revision: applied.revision,
          messageCount: applied.messageCount,
        })
      })
    } catch (cause) {
      if (!this.isActive() || this.deletedThreads.has(threadID)) return
      if (this.store.get(threadID)?.deleting) return
      if (isMissingThreadError(cause)) {
        this.deletedThreads.add(threadID)
        this.markAndRemoveThread(threadID, { harnessID, harnessThreadID })
        return
      }
      this.store.markIncomplete({
        threadID,
        harnessID,
        harnessThreadID,
        capturedAt: this.scheduler.now(),
        gap: 'capture_failed',
        lastError: errorMessage(cause),
      })
      this.options.log?.(`thread history capture failed (${threadID})`, cause)
    }
  }

  private async tryIncrementalCapture(
    threadID: string,
    harnessID: string,
    harnessThreadID: string,
    signal: AbortSignal
  ): Promise<{ revision: number; messageCount: number; digest: string } | undefined> {
    let existing: TranscriptSnapshot
    try {
      existing = this.reader.read(threadID)
    } catch (cause) {
      if (cause instanceof ThreadNotFoundError) return undefined
      throw cause
    }
    if (existing.status !== 'complete' || existing.current.length === 0) return undefined
    const last = existing.current[existing.current.length - 1]
    if (!last || last.state !== 'resolved') return undefined
    const payload = last.message
    const messageID =
      typeof payload === 'object' &&
      payload !== null &&
      !Array.isArray(payload) &&
      typeof payload.id === 'string'
        ? payload.id
        : undefined
    if (!messageID) return undefined
    const anchor: MessageAnchor = {
      messageID,
      contentHash: last.contentHash,
      recordID: last.recordID,
    }
    const suffix = await loadThreadMessageSuffix(
      this.options.harness,
      harnessID,
      harnessThreadID,
      anchor,
      signal,
      {
        ...(this.options.maxIncrementalPages !== undefined
          ? { maxPages: this.options.maxIncrementalPages }
          : {}),
      }
    )
    if (!this.isActive() || this.deletedThreads.has(threadID)) return undefined
    if (this.store.get(threadID)?.deleting) return undefined
    if (suffix.status !== 'suffix') return undefined
    return this.applySuffix(threadID, anchor, suffix.messages)
  }

  private applySuffix(
    threadID: string,
    anchor: MessageAnchor,
    suffixMessages: readonly ClaraThreadMessage[]
  ): { revision: number; messageCount: number; digest: string } | undefined {
    let writer: TranscriptLogWriter
    try {
      writer = TranscriptLogWriter.open({ rootDir: this.rootDir, threadID })
    } catch (cause) {
      if (cause instanceof ThreadNotFoundError) return undefined
      throw cause
    }
    try {
      const snapshot = writer.snapshot()
      if (snapshot.status !== 'complete') return undefined
      const last = snapshot.current[snapshot.current.length - 1]
      if (
        !last ||
        last.state !== 'resolved' ||
        last.recordID !== anchor.recordID ||
        last.contentHash !== anchor.contentHash
      ) {
        return undefined
      }
      if (suffixMessages.length === 0) {
        return {
          revision: snapshot.revision,
          messageCount: snapshot.current.length,
          digest: currentDigest(snapshot),
        }
      }
      const existingByID = new Set(snapshot.messages.map((message) => message.recordID))
      const records = desiredRecords(suffixMessages)
      if (records.some((record) => existingByID.has(record.recordID))) return undefined
      for (const record of records) {
        writer.appendMessage({ id: record.recordID, message: record.message })
      }
      const next = writer.snapshot()
      if (next.current.length !== snapshot.current.length + records.length) return undefined
      return {
        revision: next.revision,
        messageCount: next.current.length,
        digest: currentDigest(next),
      }
    } finally {
      writer.close()
    }
  }

  private applySnapshot(
    threadID: string,
    desired: DesiredMessageRecord[]
  ): { revision: number; messageCount: number } {
    let writer: TranscriptLogWriter
    try {
      writer = TranscriptLogWriter.open({ rootDir: this.rootDir, threadID })
    } catch (cause) {
      if (!(cause instanceof ThreadNotFoundError)) throw cause
      writer = TranscriptLogWriter.create({ rootDir: this.rootDir, threadID })
    }
    try {
      const snapshot = writer.snapshot()
      const plan = planReconcile(snapshot, desired)
      if (plan.kind === 'unchanged') {
        return { revision: snapshot.revision, messageCount: snapshot.current.length }
      }
      if (plan.kind === 'append-suffix') {
        for (const entry of plan.append) {
          writer.appendMessage({ id: entry.recordID, message: entry.message })
        }
        const next = writer.snapshot()
        return { revision: next.revision, messageCount: next.current.length }
      }
      for (const entry of plan.append) {
        writer.appendMessage({ id: entry.recordID, message: entry.message })
      }
      const baseRevision = writer.snapshot().revision
      writer.appendReplaceOperation({
        id: replaceOperationID(baseRevision, desired),
        baseRevision,
        visible: plan.visible,
      })
      const next = writer.snapshot()
      return { revision: next.revision, messageCount: next.current.length }
    } finally {
      writer.close()
    }
  }

  private markAndRemoveThread(
    threadID: string,
    mapping?: { harnessID?: string; harnessThreadID?: string }
  ): void {
    this.store.markDeleting({
      threadID,
      ...(mapping?.harnessID ? { harnessID: mapping.harnessID } : {}),
      ...(mapping?.harnessThreadID ? { harnessThreadID: mapping.harnessThreadID } : {}),
    })
    try {
      deleteTranscriptLog(this.rootDir, threadID)
      this.store.remove(threadID)
    } catch (cause) {
      this.options.log?.(`could not delete history for thread ${threadID}`, cause)
    }
  }

  private cleanupPendingDeletes(): void {
    cleanupDeletedTranscriptLogs(this.rootDir)
    for (const metadata of this.store.listDeleting()) {
      try {
        deleteTranscriptLog(this.rootDir, metadata.threadID)
        this.store.remove(metadata.threadID)
        this.deletedThreads.add(metadata.threadID)
      } catch (cause) {
        this.options.log?.(`could not finish history delete for thread ${metadata.threadID}`, cause)
      }
    }
  }

  private clearPending(): void {
    for (const capture of this.pending.values()) {
      this.scheduler.clearTimeout(capture.handle)
    }
    this.pending.clear()
  }
}

function currentDigest(snapshot: TranscriptSnapshot): string {
  const messages: unknown[] = []
  for (const entry of snapshot.current) {
    if (entry.state === 'resolved') messages.push(entry.message)
  }
  return hashMessageContent(messages)
}

function currentMessages(snapshot: TranscriptSnapshot): TranscriptMessage[] {
  const byID = new Map(snapshot.messages.map((message) => [message.recordID, message]))
  const result: TranscriptMessage[] = []
  for (const entry of snapshot.current) {
    if (entry.state !== 'resolved') continue
    const message = byID.get(entry.recordID)
    if (message) result.push(message)
  }
  return result
}

function isMissingThreadError(cause: unknown): boolean {
  if (typeof cause !== 'object' || cause === null) return false
  const status = (cause as { status?: unknown }).status
  return status === 404 || status === 410
}

function eventReason(type: HarnessEvent['event']['type']): HistoryCaptureReason | undefined {
  switch (type) {
    case 'thread.idle':
    case 'thread.execution.succeeded':
    case 'thread.execution.failed':
    case 'thread.execution.interrupted':
      return 'settle'
    case 'thread.compaction.ended':
    case 'thread.revert.committed':
      return 'full'
    case 'thread.inbox.delivered':
    case 'thread.synthetic':
    case 'thread.skill.activated':
    case 'thread.shell.ended':
    case 'thread.step.ended':
    case 'thread.step.failed':
    case 'thread.text.ended':
    case 'thread.reasoning.ended':
    case 'thread.tool.success':
    case 'thread.tool.failed':
      return 'live'
    default:
      return undefined
  }
}

function mergeReason(
  previous: HistoryCaptureReason | undefined,
  next: HistoryCaptureReason
): HistoryCaptureReason {
  if (previous === 'full' || next === 'full') return 'full'
  if (previous === 'settle' || next === 'settle') return 'settle'
  if (previous === 'manual' || next === 'manual') return 'manual'
  if (previous === 'backfill' || next === 'backfill') return 'backfill'
  return 'live'
}
