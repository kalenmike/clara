import type { ClaraThreadMessage } from '@clara/api-contract'
import { isAutomationThread } from '../cases/hygiene.ts'
import { loadThread } from '../cases/harness.ts'
import type { HarnessEvent } from '../harness/events.ts'
import type { HarnessManager } from '../harness/manager.ts'
import type { SettingsStore } from '../store/settings.ts'
import { HistoryExporter, type HistoryExportInput } from './export.ts'
import { loadThreadMessagesSince } from './harness.ts'
import type {
  HistoryExportRecord,
  HistoryListFilter,
  HistoryMessagePage,
  HistoryStore,
  HistoryThreadRecord,
  HistoryThreadSource,
  HistoryThreadStatus,
} from './store.ts'

const REQUEST_TIMEOUT_MS = 60_000
const MAX_CAPTURES = 4
const LIVE_DEBOUNCE_MS = 1_200
const SETTLE_DEBOUNCE_MS = 600
const ARCHIVE_DEBOUNCE_MS = 200
const BACKFILL_LIMIT = 50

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
  subscribe: (listener: (frame: HarnessEvent) => void) => () => void
}

export type HistoryServiceOptions = {
  harness: HarnessManager
  settings: SettingsStore
  store: HistoryStore
  events: HistoryEventSource
  canAccess?: () => boolean
  log?: (message: string, detail?: unknown) => void
  scheduler?: HistoryScheduler
  requestTimeoutMs?: number
  /** Enables the export API; the hub data directory owns the export files. */
  dataDir?: string
}

type PendingCapture = {
  harnessID: string
  harnessThreadID: string
  source: HistoryThreadSource
  full: boolean
  handle: unknown
}

/**
 * Capture thread history from the shared harness event stream. Settles and
 * archives read incrementally from the adapter, a running step keeps a partial
 * copy current, and a disconnect leaves the last captured state marked partial.
 */
export class HistoryService {
  private readonly options: HistoryServiceOptions
  private readonly scheduler: HistoryScheduler
  private readonly exporter?: HistoryExporter
  private readonly pending = new Map<string, PendingCapture>()
  private readonly running = new Set<string>()
  private readonly tasks = new Set<Promise<void>>()
  private readonly queue: Array<() => Promise<void>> = []
  private online = new Set<string>()
  private active = 0
  private stopped = true
  private unsubscribe?: () => void
  private unsubscribeHarness?: () => void

  constructor(options: HistoryServiceOptions) {
    this.options = options
    this.scheduler = options.scheduler ?? systemScheduler
    if (options.dataDir) {
      this.exporter = new HistoryExporter({
        store: options.store,
        dataDir: options.dataDir,
        ...(options.log ? { log: options.log } : {}),
      })
    }
  }

  start(): void {
    if (!this.stopped) return
    this.stopped = false
    this.options.store.markLivePartial()
    this.unsubscribe = this.options.events.subscribe((frame) => this.handleEvent(frame))
    this.unsubscribeHarness = this.options.harness.subscribe(() => this.sync())
    this.sync()
  }

  async stop(): Promise<void> {
    this.stopped = true
    this.unsubscribe?.()
    this.unsubscribe = undefined
    this.unsubscribeHarness?.()
    this.unsubscribeHarness = undefined
    for (const capture of this.pending.values()) {
      this.scheduler.clearTimeout(capture.handle)
    }
    this.pending.clear()
    this.queue.length = 0
    this.options.store.markLivePartial()
    await Promise.allSettled([...this.tasks])
    await this.exporter?.stop()
  }

  list(filter: HistoryListFilter = {}): HistoryThreadRecord[] {
    return this.options.store.list(filter)
  }

  thread(id: string): HistoryThreadRecord | undefined {
    return this.options.store.thread(id)
  }

  messages(
    id: string,
    options: { order?: 'asc' | 'desc'; limit?: number; cursor?: string } = {}
  ): HistoryMessagePage {
    return this.options.store.messages(id, options)
  }

  deleteThread(id: string): void {
    this.options.store.deleteThread(id)
  }

  historyEnabled(): boolean {
    return this.options.settings.getHistoryEnabled()
  }

  exportAvailable(): boolean {
    return this.exporter !== undefined
  }

  startExport(input: HistoryExportInput = {}): HistoryExportRecord {
    return this.requireExporter().start(input)
  }

  listExports(limit?: number): HistoryExportRecord[] {
    return this.requireExporter().list(limit)
  }

  exportRecord(id: string): HistoryExportRecord | undefined {
    return this.requireExporter().get(id)
  }

  exportThreadFile(exportID: string, threadID: string): string | undefined {
    return this.requireExporter().threadFile(exportID, threadID)
  }

  listExportThreads(
    exportID: string
  ): Array<{ threadID: string; path: string; messageCount: number; lastSeq: number }> {
    return this.options.store.listExportThreads(exportID)
  }

  exportThreadMessages(
    exportID: string,
    threadID: string
  ): Promise<ClaraThreadMessage[] | undefined> {
    return this.requireExporter().threadMessages(exportID, threadID)
  }

  private requireExporter(): HistoryExporter {
    if (!this.exporter) throw new Error('History export is not available on this hub.')
    return this.exporter
  }

  /** Re-read the gate and reconcile after a settings or harness change. */
  refresh(): void {
    if (this.stopped) return
    if (!this.enabled()) {
      this.options.store.markLivePartial()
      return
    }
    this.sync()
  }

  /** Run pending debounces and wait for every capture. Tests and shutdown use this. */
  async flush(): Promise<void> {
    for (let pass = 0; pass < 10; pass += 1) {
      for (const [key, capture] of [...this.pending]) {
        this.scheduler.clearTimeout(capture.handle)
        this.pending.delete(key)
        this.enqueue(capture)
      }
      await Promise.allSettled([...this.tasks])
      if (this.pending.size === 0 && this.tasks.size === 0 && this.active === 0) return
    }
  }

  handleEvent(frame: HarnessEvent): void {
    if (this.stopped || !this.enabled()) return
    const { harnessID, event } = frame
    if (!('threadID' in event.data) || typeof event.data.threadID !== 'string') return
    const threadID = event.data.threadID

    switch (event.type) {
      case 'thread.created':
        this.options.harness.metadata.ensureThread(harnessID, threadID)
        return
      case 'thread.deleted':
        this.deleteHarnessThread(harnessID, threadID)
        return
      case 'thread.execution.started':
        return
      case 'thread.idle':
      case 'thread.execution.succeeded':
      case 'thread.execution.failed':
      case 'thread.execution.interrupted':
        this.schedule(harnessID, threadID, 'settle', false)
        return
      case 'thread.archived':
        this.schedule(harnessID, threadID, 'archive', false)
        return
      case 'thread.inbox.delivered':
      case 'thread.step.ended':
      case 'thread.text.ended':
      case 'thread.tool.success':
      case 'thread.tool.failed':
        this.schedule(harnessID, threadID, 'live', false)
        return
      case 'thread.compaction.ended':
      case 'thread.revert.committed':
        this.schedule(harnessID, threadID, 'settle', true)
        return
      default:
        return
    }
  }

  private schedule(
    harnessID: string,
    harnessThreadID: string,
    source: HistoryThreadSource,
    full: boolean
  ): void {
    if (this.stopped || !this.enabled()) return
    const key = threadKey(harnessID, harnessThreadID)
    const existing = this.pending.get(key)
    if (existing) {
      this.scheduler.clearTimeout(existing.handle)
      this.pending.delete(key)
    }
    const merged = mergeSource(existing?.source, source)
    const delay =
      merged === 'archive'
        ? ARCHIVE_DEBOUNCE_MS
        : merged === 'live'
          ? LIVE_DEBOUNCE_MS
          : SETTLE_DEBOUNCE_MS
    const capture: PendingCapture = {
      harnessID,
      harnessThreadID,
      source: merged,
      full: full || existing?.full === true,
      handle: undefined,
    }
    capture.handle = this.scheduler.setTimeout(() => {
      this.pending.delete(key)
      this.enqueue(capture)
    }, delay)
    this.pending.set(key, capture)
  }

  private enqueue(capture: PendingCapture): void {
    this.queue.push(() => this.capture(capture))
    this.drain()
  }

  private drain(): void {
    while (!this.stopped && this.active < MAX_CAPTURES && this.queue.length > 0) {
      const job = this.queue.shift()
      if (!job) return
      this.active += 1
      const task = job()
        .catch((cause) => {
          this.options.log?.('thread history capture failed', cause)
        })
        .finally(() => {
          this.active -= 1
          this.tasks.delete(task)
          this.drain()
        })
      this.tasks.add(task)
    }
  }

  private async capture(capture: PendingCapture): Promise<void> {
    if (this.stopped || !this.enabled()) return
    const { harnessID, harnessThreadID } = capture
    const key = threadKey(harnessID, harnessThreadID)
    if (this.running.has(key)) return
    this.running.add(key)
    try {
      const connection = this.options.harness.connection(harnessID)
      if (!connection?.online) {
        this.options.store.markHarnessPartial(harnessID)
        return
      }
      const signal = AbortSignal.timeout(
        this.options.requestTimeoutMs ?? REQUEST_TIMEOUT_MS
      )
      const loaded = await loadThread(
        this.options.harness,
        harnessID,
        harnessThreadID,
        signal
      )
      const overlaid = this.options.harness.overlayThread(harnessID, loaded)
      if (isAutomationThread(overlaid)) return
      const thread = this.options.harness.publicThread(harnessID, overlaid)
      const record = this.options.store.thread(thread.id)
      const parentID = thread.parentID
        ? this.publicID(harnessID, thread.parentID)
        : undefined
      const rootID = this.rootID(parentID, thread.id)
      const delta = await loadThreadMessagesSince(
        this.options.harness,
        harnessID,
        harnessThreadID,
        signal,
        {
          ...(capture.full
            ? {}
            : {
                ...(record?.lastMessageID ? { stopAtMessageID: record.lastMessageID } : {}),
                ...(record?.lastMessageAt !== undefined
                  ? { stopAtCreatedAt: record.lastMessageAt }
                  : {}),
              }),
        }
      )
      if (!record && delta.messages.length === 0) return

      const status = captureStatus(capture.source, delta.truncated)
      this.options.store.upsertThread({
        thread,
        harnessID,
        harnessThreadID,
        harnessKind: connection.kind,
        harnessLabel: connection.label,
        ...(parentID ? { parentID } : {}),
        ...(rootID ? { rootID } : {}),
        capturedAt: this.scheduler.now(),
        source: capture.source,
        status,
        ...(delta.truncated ? { truncated: true } : {}),
      })
      if (capture.full && !delta.truncated) {
        this.options.store.replaceMessages(thread.id, delta.messages)
      } else if (delta.messages.length > 0) {
        this.options.store.upsertMessages(thread.id, delta.messages)
      }
    } finally {
      this.running.delete(key)
    }
  }

  private publicID(harnessID: string, harnessThreadID: string): string {
    return this.options.harness.metadata.ensureThread(harnessID, harnessThreadID)
  }

  private rootID(parentID: string | undefined, threadID: string): string {
    if (!parentID) return threadID
    const parent = this.options.store.thread(parentID)
    return parent?.rootID ?? parent?.id ?? parentID
  }

  private deleteHarnessThread(harnessID: string, harnessThreadID: string): void {
    const publicID = this.options.harness.metadata.publicIdForThread(harnessID, harnessThreadID)
    if (publicID) this.options.store.deleteThread(publicID)
    const key = threadKey(harnessID, harnessThreadID)
    const pending = this.pending.get(key)
    if (pending) {
      this.scheduler.clearTimeout(pending.handle)
      this.pending.delete(key)
    }
  }

  /**
   * Reconcile online/offline state. A disconnect marks live rows partial; a
   * reconnect schedules a bounded backfill of the rows that were left behind.
   */
  private sync(): void {
    if (this.stopped) return
    const online = new Set(
      this.options.harness
        .list()
        .filter((connection) => connection.online)
        .map((connection) => connection.harnessId)
    )
    const reconnected = [...online].filter((harnessID) => !this.online.has(harnessID))
    for (const harnessID of this.online) {
      if (!online.has(harnessID)) this.options.store.markHarnessPartial(harnessID)
    }
    this.online = online
    for (const harnessID of reconnected) void this.backfill(harnessID)
  }

  private async backfill(harnessID: string): Promise<void> {
    if (!this.enabled()) return
    const records = this.options.store.list({
      harnessID,
      status: 'partial',
      limit: BACKFILL_LIMIT,
    })
    for (const record of records) {
      this.schedule(harnessID, record.harnessThreadID, 'backfill', false)
    }
  }

  private enabled(): boolean {
    return (
      this.options.settings.getHistoryEnabled() &&
      (this.options.canAccess?.() ?? true)
    )
  }
}

function threadKey(harnessID: string, harnessThreadID: string): string {
  return `${harnessID}:${harnessThreadID}`
}

function mergeSource(
  previous: HistoryThreadSource | undefined,
  next: HistoryThreadSource
): HistoryThreadSource {
  if (previous === 'archive' || next === 'archive') return 'archive'
  if (previous === 'settle' || next === 'settle') return 'settle'
  if (previous === 'backfill' || next === 'backfill') return 'backfill'
  if (previous === 'disconnect' || next === 'disconnect') return 'disconnect'
  return 'live'
}

function captureStatus(
  source: HistoryThreadSource,
  truncated: boolean
): HistoryThreadStatus {
  if (source === 'live') return 'live'
  if (source === 'disconnect') return 'partial'
  return truncated ? 'partial' : 'complete'
}
