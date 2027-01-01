import { join } from 'node:path'
import { claraThreadMessageSchema, type ClaraThreadMessage } from '@clara/api-contract'
import { messageOrigin } from '@clara/shared-types'
import type { HarnessEvent } from '../harness/events.ts'
import type { StoredThreadInfo } from '../harness/metadata.ts'
import type { HarnessManager } from '../harness/manager.ts'
import { HarnessOfflineError } from '../harness/types.ts'
import type { ClaraDatabase } from '../store/database.ts'
import type { SettingsStore } from '../store/settings.ts'
import { loadThreadMessageSnapshot, loadThreadMessageSuffix } from './harness.ts'
import {
  cleanupDeletedTranscriptLogs,
  deleteTranscriptLog,
  hasTranscriptLog,
  hashMessageContent,
  listTranscriptThreadIDs,
  ThreadNotFoundError,
  TranscriptLogReader,
  TranscriptLogWriter,
  type ThreadManifest,
  type ThreadSummary,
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
import {
  EMPTY_MAINTENANCE_DETAILS,
  HistoryMaintenanceStore,
  HistoryMetadataStore,
  type HistoryCaptureStatus,
  type HistoryMaintenanceDetails,
  type HistoryMaintenanceStatus,
  type HistoryThreadMetadata,
  type HistoryThreadProjection,
  type SavedThreadCursor,
  type SavedThreadIndexOptions,
} from './store.ts'
import * as p from './pending.ts'

const REQUEST_TIMEOUT_MS = 60_000
const MAX_CAPTURES = 4
const SETTLE_DEBOUNCE_MS = 250
const LIVE_DEBOUNCE_MS = 600
const FORK_SEED_RETRY_MS = 1_000
const FORK_SEED_MAX_RETRY_MS = 30_000
const DAY_MS = 24 * 60 * 60 * 1000
const HISTORY_MAINTENANCE_INTERVAL_MS = DAY_MS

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
  /** Delay between scheduled archive-sealing and retention passes. */
  maintenanceIntervalMs?: number
  /**
   * Reconcile every known online thread on start/reconnect. Off in production
   * so listing and app startup never load all saved transcripts; tests and
   * explicit maintenance callers opt in.
   */
  backfillOnStart?: boolean
}

export type HistoryCaptureReason =
  'settle' | 'live' | 'backfill' | 'full' | 'manual' | 'fork' | 'created'

/** Inputs to seed a newly forked child log from its parent's committed view. */
export type SeedForkedThreadInput = {
  /** Parent hub public thread ID. */
  parentThreadID: string
  /** Child hub public thread ID. */
  childThreadID: string
  harnessID: string
  /** Child harness thread ID. */
  harnessThreadID: string
  /** Exclusive fork boundary message ID from the parent current view. */
  before?: string
  /** Inclusive fork boundary message ID from the parent current view. */
  through?: string
  now?: number
  capturedAt?: number
}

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

export type HistoryThreadListOptions = {
  harnessID?: string
  spaceID?: string
  projectID?: string
  status?: HistoryCaptureStatus
  archived?: boolean
  search?: string
}

/** One captured thread listed from hub metadata and logs without an adapter. */
export type HistoryThreadListing = {
  threadID: string
  title?: string
  harnessID?: string
  harnessThreadID?: string
  spaceID?: string
  projectID?: string
  locationID?: string
  directory?: string
  harnessProjectID?: string
  parentID?: string
  isFork?: boolean
  status: HistoryCaptureStatus
  createdAt: number
  updatedAt: number
  lastCaptureAt?: number
  lastError?: string
  gap?: string
  archivedAt?: number
  snoozedAt?: number
  inboxAt?: number
  viewedAt?: number
  unreadAt?: number
  metadata?: Record<string, unknown>
  messageCount: number
  latestMessage?: { preview: string; author?: string }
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

type SeededThreadState = {
  /** Immutable records the seed wrote as the child's current prefix. */
  records: DesiredMessageRecord[]
  /** Parent records after an exclusive boundary; trimmed if a lagging copy includes them. */
  excludedRecords: DesiredMessageRecord[]
  attempts: number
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
  private readonly maintenanceStore: HistoryMaintenanceStore
  private readonly reader: TranscriptLogReader
  private readonly rootDir: string
  private readonly scheduler: HistoryScheduler
  private readonly pending = new Map<string, PendingCapture>()
  private readonly chains = new Map<string, Promise<void>>()
  private readonly reconcileRuns = new Map<string, Promise<void>>()
  private readonly deletedThreads = new Set<string>()
  private readonly seededThreads = new Map<string, SeededThreadState>()
  private readonly highSlots: Array<() => void> = []
  private readonly lowSlots: Array<() => void> = []
  private activeSlots = 0
  private backfillOnline = new Set<string>()
  private running = false
  private maintenanceTimer?: unknown
  private maintenanceRun?: Promise<HistoryMaintenanceStatus>
  private unsubscribeEvents?: () => void
  private unsubscribeHarness?: () => void

  constructor(options: HistoryServiceOptions) {
    this.options = options
    this.store = new HistoryMetadataStore(options.db)
    this.maintenanceStore = new HistoryMaintenanceStore(options.db)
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
    this.options.harness.metadata.pruneEmptyDraftThreads()
    this.unsubscribeEvents = this.options.events.subscribe((frame) =>
      this.handleHarnessEvent(frame)
    )
    this.unsubscribeHarness = this.options.harness.subscribe(() => this.sync())
    this.refresh()
    this.scheduleMaintenance(true)
  }

  async stop(): Promise<void> {
    if (!this.running) return
    this.running = false
    this.backfillOnline.clear()
    if (this.maintenanceTimer !== undefined) {
      this.scheduler.clearTimeout(this.maintenanceTimer)
      this.maintenanceTimer = undefined
    }
    this.unsubscribeEvents?.()
    this.unsubscribeEvents = undefined
    this.unsubscribeHarness?.()
    this.unsubscribeHarness = undefined
    this.clearPending()
    await Promise.allSettled([
      ...this.chains.values(),
      ...this.reconcileRuns.values(),
      ...(this.maintenanceRun ? [this.maintenanceRun.catch(() => undefined)] : []),
    ])
  }

  /** Re-read the setting gate without starting automatic history backfills. */
  refresh(): void {
    if (!this.running) return
    if (!this.enabled()) {
      this.backfillOnline.clear()
      this.clearPending()
      return
    }
    this.sync()
  }

  /**
   * Automatic global backfill is opt-in (`backfillOnStart`). Normal startup,
   * reconnect, and list reads never request every known transcript.
   */
  sync(): void {
    if (!this.running) return
    if (!this.enabled()) {
      this.backfillOnline.clear()
      this.clearPending()
      return
    }
    if (!this.options.backfillOnStart) return
    const online = new Set(
      this.options.harness
        .list()
        .filter((connection) => connection.online)
        .map((connection) => connection.harnessId)
    )
    const reconnected = [...online].filter((harnessID) => !this.backfillOnline.has(harnessID))
    this.backfillOnline = online
    for (const harnessID of reconnected) {
      void this.reconcileHarness(harnessID).catch((cause) => {
        this.options.log?.(`could not reconcile history for ${harnessID}`, cause)
      })
    }
  }

  /**
   * Queue and await refreshes for every known thread on one online harness.
   * Per-thread serialization makes this safe to call while live events capture,
   * and concurrent calls for the same harness share one in-flight backfill.
   */
  reconcileHarness(harnessID: string): Promise<void> {
    if (!this.isActive()) return Promise.resolve()
    const running = this.reconcileRuns.get(harnessID)
    if (running) return running
    const connection = this.options.harness.connection(harnessID)
    if (!connection?.online) return Promise.resolve()
    const run = this.runReconcileHarness(harnessID)
    const tracked = run.finally(() => {
      if (this.reconcileRuns.get(harnessID) === tracked) this.reconcileRuns.delete(harnessID)
    })
    this.reconcileRuns.set(harnessID, tracked)
    return tracked
  }

  private async runReconcileHarness(harnessID: string): Promise<void> {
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
    harnessThreadID: string,
    reason: HistoryCaptureReason = 'manual'
  ): Promise<string | undefined> {
    if (!this.isActive()) return undefined
    const threadID = this.options.harness.metadata.ensureThread(harnessID, harnessThreadID)
    if (this.deletedThreads.has(threadID)) return threadID
    await this.enqueueCapture({
      threadID,
      harnessID,
      harnessThreadID,
      reason,
    })
    return threadID
  }

  /**
   * Seed a forked child's log from its parent's committed visible transcript.
   * The seed is written under the child's exclusive chain before any child
   * capture and never touches the parent log. Returns false when the parent
   * is not ready, the exclusive boundary is missing/changed, the child already
   * has a log, or a seed write fails; callers then fall back to adapter capture.
   */
  async seedForkedThread(input: SeedForkedThreadInput): Promise<boolean> {
    if (!this.isActive()) return false
    const { parentThreadID, childThreadID, harnessID, harnessThreadID, before, through } = input
    if (this.deletedThreads.has(childThreadID) || this.deletedThreads.has(parentThreadID)) {
      return false
    }
    let seeded = false
    try {
      await this.runExclusive(childThreadID, async () => {
        if (!this.isActive() || this.deletedThreads.has(childThreadID)) return
        if (this.deletedThreads.has(parentThreadID)) return
        if (this.store.get(childThreadID)?.deleting) return
        if (this.store.get(parentThreadID)?.deleting) return
        // Never rewrite a child log that already exists (for example a capture
        // raced ahead of this seed or a newer adapter copy has landed).
        if (this.readSnapshotIfPresent(childThreadID)) return
        const parentSnapshot = this.readSnapshotIfPresent(parentThreadID)
        if (!parentSnapshot || parentSnapshot.status !== 'complete') return
        const parentCurrent = currentMessages(parentSnapshot)
        const currentDesired = desiredRecords(
          parentCurrent.map((entry) => entry.message as unknown as ClaraThreadMessage)
        )
        let selectedDesired = currentDesired
        let excludedDesired: DesiredMessageRecord[] = []
        let selectedCurrent = parentCurrent
        if (before !== undefined) {
          const boundaryIndex = parentCurrent.findIndex(
            (entry) => messageIDOf(entry.message) === before
          )
          if (boundaryIndex < 0) return
          selectedCurrent = parentCurrent.slice(0, boundaryIndex)
          selectedDesired = currentDesired.slice(0, boundaryIndex)
          excludedDesired = currentDesired.slice(boundaryIndex)
        } else if (through !== undefined) {
          const boundaryIndex = parentCurrent.findIndex(
            (entry) => messageIDOf(entry.message) === through
          )
          if (boundaryIndex < 0) return
          selectedCurrent = parentCurrent.slice(0, boundaryIndex + 1)
          selectedDesired = currentDesired.slice(0, boundaryIndex + 1)
          excludedDesired = currentDesired.slice(boundaryIndex + 1)
        }
        const digest = hashMessageContent(selectedCurrent.map((entry) => entry.message))
        const applied = this.applySnapshot(childThreadID, selectedDesired)
        if (!this.isActive() || this.deletedThreads.has(childThreadID)) return
        if (this.store.get(childThreadID)?.deleting) return
        const now = input.now ?? this.scheduler.now()
        const capturedAt = input.capturedAt ?? now
        this.store.markReady({
          threadID: childThreadID,
          harnessID,
          harnessThreadID,
          capturedAt,
          snapshotDigest: digest,
          revision: applied.revision,
          messageCount: applied.messageCount,
          projection: projectionFromMessages(selectedCurrent),
        })
        this.seededThreads.set(childThreadID, {
          records: selectedDesired,
          excludedRecords: excludedDesired,
          attempts: 0,
        })
        seeded = true
      })
    } catch (cause) {
      this.options.log?.(`could not seed fork history for ${childThreadID}`, cause)
      return false
    }
    return seeded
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

    const state = settleEmptyThread(
      resolveCaptureState(metadata, snapshot, logError),
      this.options.harness.metadata.threadInfoForPublicId(threadID)
    )

    const messages = snapshot ? currentMessages(snapshot) : []
    return {
      enabled: true,
      source: 'log',
      threadID,
      status: state.status,
      snapshot,
      messages,
      unresolvedRefs: snapshot?.unresolvedRefs ?? [],
      ...(metadata?.lastCaptureAt !== undefined ? { lastCaptureAt: metadata.lastCaptureAt } : {}),
      ...(state.lastError ? { lastError: state.lastError } : {}),
      ...(state.gap ? { gap: state.gap } : {}),
      ...(metadata?.snapshotDigest ? { snapshotDigest: metadata.snapshotDigest } : {}),
    }
  }

  /**
   * One keyset page of the hub's saved-thread index from SQLite metadata only.
   * It never reads transcript logs or manifests and works while capture is off.
   */
  listIndexedThreads(options: SavedThreadIndexOptions = {}): {
    data: HistoryThreadListing[]
    nextCursor: SavedThreadCursor | null
  } {
    return this.store.listIndexedThreads(options)
  }

  /**
   * List every captured thread from SQLite metadata, clara_threads ownership,
   * and cheap manifest presence. Adapters and transcript folds are never
   * touched, so offline harnesses stay discoverable without log scans.
   */
  listCapturedThreads(options: HistoryThreadListOptions = {}): HistoryThreadListing[] {
    const search = options.search?.trim().toLowerCase()
    const metadataRows = p.visible(this.options.harness.metadata, this.store.list())
    const metadataByID = new Map<string, HistoryThreadMetadata>()
    const results: HistoryThreadListing[] = []
    for (const metadata of metadataRows) {
      metadataByID.set(metadata.threadID, metadata)
      const threadID = metadata.threadID
      const liveInfo = this.options.harness.metadata.threadInfoForPublicId(threadID)
      const projection = metadataProjection(metadata)
      if (!matchesListingFilters(threadID, metadata, liveInfo, projection, options, search)) {
        continue
      }
      const { manifest, logError } = this.readListingManifest(threadID)
      const listing = this.listingForThread(threadID, metadata, manifest, {
        liveInfo,
        ...(logError ? { logError } : {}),
      })
      if (options.status && listing.status !== options.status) continue
      results.push(listing)
    }
    const includeLogOnly =
      !options.harnessID && !options.spaceID && !options.projectID && options.archived !== true
    if (includeLogOnly) {
      for (const threadID of listTranscriptThreadIDs(this.rootDir)) {
        if (metadataByID.has(threadID)) continue
        if (p.hidden(this.options.harness.metadata, threadID)) continue
        if (search && !threadID.toLowerCase().includes(search)) continue
        const { manifest, logError } = this.readListingManifest(threadID)
        if (!manifest && !logError) continue
        const listing = this.listingForThread(threadID, undefined, manifest, {
          ...(logError ? { logError } : {}),
        })
        if (options.status && listing.status !== options.status) continue
        results.push(listing)
      }
    }
    return results.sort(
      (left, right) =>
        right.updatedAt - left.updatedAt || left.threadID.localeCompare(right.threadID)
    )
  }

  /** Read one saved thread listing by public ID without calling an adapter. */
  getCapturedThread(threadID: string): HistoryThreadListing | undefined {
    const metadata = this.store.get(threadID)
    if (metadata?.deleting || p.hidden(this.options.harness.metadata, threadID)) return undefined
    let manifest: ThreadManifest | undefined
    let logError: string | undefined
    try {
      manifest = this.reader.readManifest(threadID)
    } catch (cause) {
      logError = errorMessage(cause)
    }
    if (!metadata && !manifest && !logError && !hasTranscriptLog(this.rootDir, threadID)) {
      return undefined
    }
    let derivedProjection: HistoryThreadProjection | undefined
    if (!metadata?.projectionPresent && manifest && !logError) {
      try {
        derivedProjection = projectionFromSnapshot(this.reader.read(threadID))
      } catch (cause) {
        if (!(cause instanceof ThreadNotFoundError)) logError = errorMessage(cause)
      }
    }
    return this.listingForThread(threadID, metadata, manifest, {
      ...(logError ? { logError } : {}),
      ...(derivedProjection ? { derivedProjection } : {}),
    })
  }

  private readListingManifest(threadID: string): {
    manifest?: ThreadManifest
    logError?: string
  } {
    try {
      const manifest = this.reader.readManifest(threadID)
      return manifest ? { manifest } : {}
    } catch (cause) {
      return { logError: errorMessage(cause) }
    }
  }

  /** Whether this hub owns any saved metadata or log for a public thread ID. */
  threadKnown(threadID: string): boolean {
    if (this.store.get(threadID)) return true
    return hasTranscriptLog(this.rootDir, threadID)
  }

  /** Mirror the current hub thread registry snapshot into saved history metadata. */
  recordThreadDisplay(threadID: string): void {
    const info = this.options.harness.metadata.threadInfoForPublicId(threadID)
    if (!info) return
    this.store.setDisplayMetadata(threadID, displaySnapshotFromInfo(info))
  }

  private listingForThread(
    threadID: string,
    metadata: HistoryThreadMetadata | undefined,
    manifest: ThreadManifest | undefined,
    options: {
      liveInfo?: StoredThreadInfo
      logError?: string
      derivedProjection?: HistoryThreadProjection
    } = {}
  ): HistoryThreadListing {
    const liveInfo =
      options.liveInfo ?? this.options.harness.metadata.threadInfoForPublicId(threadID)
    const state = settleEmptyThread(
      resolveListingCaptureState(metadata, manifest, options.logError),
      liveInfo
    )
    const projection = metadataProjection(metadata) ?? options.derivedProjection
    const harnessID = liveInfo?.harnessID ?? metadata?.harnessID
    const harnessThreadID = liveInfo?.threadID ?? metadata?.harnessThreadID
    const spaceID = liveInfo?.spaceID ?? metadata?.spaceID
    const projectID = liveInfo?.projectID ?? metadata?.projectID
    const locationID = liveInfo?.locationID ?? metadata?.locationID
    const directory = liveInfo?.directory ?? metadata?.directory
    const harnessProjectID = liveInfo?.harnessProjectID ?? metadata?.harnessProjectID
    const parentID = liveInfo?.parentID ?? metadata?.parentID
    const isFork = liveInfo?.isFork ?? metadata?.isFork
    const titleOverride = cleanTitle(liveInfo?.titleOverride ?? metadata?.titleOverride)
    const adapterTitle = cleanTitle(liveInfo?.adapterTitle ?? metadata?.adapterTitle)
    const title = titleOverride ?? adapterTitle ?? projection?.fallbackTitle
    const createdAt =
      liveInfo?.createdAt ??
      metadata?.threadCreatedAt ??
      manifest?.createdAt ??
      metadata?.createdAt ??
      0
    const updatedAt =
      liveInfo?.updatedAt ?? metadata?.threadUpdatedAt ?? manifest?.updatedAt ?? createdAt
    const lastCaptureAt = metadata?.lastCaptureAt ?? manifest?.updatedAt
    const archivedAt = liveInfo?.archivedAt ?? metadata?.archivedAt
    const snoozedAt = liveInfo?.snoozedAt ?? metadata?.snoozedAt
    const inboxAt = liveInfo?.inboxAt ?? metadata?.inboxAt
    const viewedAt = liveInfo?.viewedAt ?? metadata?.viewedAt
    const unreadAt = liveInfo?.unreadAt ?? metadata?.unreadAt
    const threadMetadata = liveInfo?.metadata ?? metadata?.metadata
    const hasMetadata = Boolean(threadMetadata && Object.keys(threadMetadata).length > 0)
    const latestMessage = projection?.latestMessage
    return {
      threadID,
      ...(title ? { title } : {}),
      ...(harnessID ? { harnessID } : {}),
      ...(harnessThreadID ? { harnessThreadID } : {}),
      ...(spaceID ? { spaceID } : {}),
      ...(projectID ? { projectID } : {}),
      ...(locationID ? { locationID } : {}),
      ...(directory ? { directory } : {}),
      ...(harnessProjectID ? { harnessProjectID } : {}),
      ...(parentID ? { parentID } : {}),
      ...(isFork ? { isFork: true } : {}),
      status: state.status,
      createdAt,
      updatedAt,
      ...(lastCaptureAt !== undefined ? { lastCaptureAt } : {}),
      ...(state.lastError ? { lastError: state.lastError } : {}),
      ...(state.gap ? { gap: state.gap } : {}),
      ...(archivedAt !== undefined ? { archivedAt } : {}),
      ...(snoozedAt !== undefined ? { snoozedAt } : {}),
      ...(inboxAt !== undefined ? { inboxAt } : {}),
      ...(viewedAt !== undefined ? { viewedAt } : {}),
      ...(unreadAt !== undefined ? { unreadAt } : {}),
      ...(hasMetadata && threadMetadata ? { metadata: threadMetadata } : {}),
      messageCount: metadata?.messageCount ?? manifest?.messageCount ?? 0,
      ...(latestMessage ? { latestMessage } : {}),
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
    this.cancelPendingCapture(threadID)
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
    const publicID = p.publicID(this.options.harness.metadata, harnessID, harnessThreadID)
    if (!publicID) return
    this.options.harness.metadata.removeThread(publicID, harnessID, harnessThreadID)
    await this.deleteThread(publicID, { harnessID, harnessThreadID })
    if (!this.threadKnown(publicID)) this.options.harness.metadata.clearThreadDeletion(publicID)
  }

  /**
   * Clear one thread's saved transcript and metadata without touching the live
   * Clara thread. The existing tombstone is written first and the log is moved
   * into hidden trash before removal, so a crash finishes on the next start.
   */
  async clearThread(threadID: string): Promise<boolean> {
    this.cancelPendingCapture(threadID)
    let cleared = false
    await this.runExclusive(threadID, async () => {
      const metadata = this.store.get(threadID)
      if (!metadata && !hasTranscriptLog(this.rootDir, threadID)) return
      const mapping = metadata ? mappingFromMetadata(metadata) : undefined
      if (this.markAndRemoveThread(threadID, mapping)) cleared = true
    })
    return cleared
  }

  /**
   * Clear several threads' saved history. `failed` counts threads whose files
   * could not be removed yet; their tombstones finish the delete on next start.
   */
  async clearThreads(threadIDs: readonly string[]): Promise<{ cleared: number; failed: number }> {
    let cleared = 0
    let failed = 0
    for (const threadID of threadIDs) {
      if (await this.clearThread(threadID)) cleared += 1
      else if (this.threadKnown(threadID)) failed += 1
    }
    return { cleared, failed }
  }

  /** Clear every saved transcript and metadata row, leaving live threads alone. */
  async clearAll(): Promise<number> {
    this.clearPending()
    await Promise.allSettled([...this.chains.values()])
    const ids = new Set<string>()
    for (const metadata of this.store.list()) ids.add(metadata.threadID)
    for (const threadID of listTranscriptThreadIDs(this.rootDir)) ids.add(threadID)
    let cleared = 0
    for (const threadID of ids) {
      await this.runExclusive(threadID, async () => {
        this.cancelPendingCapture(threadID)
        const metadata = this.store.get(threadID)
        if (!metadata && !hasTranscriptLog(this.rootDir, threadID)) return
        const mapping = metadata ? mappingFromMetadata(metadata) : undefined
        if (this.markAndRemoveThread(threadID, mapping)) cleared += 1
      })
    }
    cleanupDeletedTranscriptLogs(this.rootDir)
    return cleared
  }

  /** Last persisted archive-sealing and retention pass, without message bodies. */
  maintenanceStatus(): HistoryMaintenanceStatus | undefined {
    try {
      return this.maintenanceStore.get()
    } catch {
      return undefined
    }
  }

  /**
   * Seal active segments on old archived threads and remove history older than
   * the retention age. Both policies are idempotent and independent of the
   * capture switch; zero disables the corresponding step.
   */
  async runMaintenance(options: { now?: number } = {}): Promise<HistoryMaintenanceStatus> {
    if (this.maintenanceRun) return this.maintenanceRun
    const run = this.executeMaintenance(options.now)
    const tracked = run.finally(() => {
      if (this.maintenanceRun === tracked) this.maintenanceRun = undefined
    })
    this.maintenanceRun = tracked
    return tracked
  }

  /** Run a fresh maintenance pass now, for example after a policy edit. */
  refreshMaintenance(): void {
    if (!this.running) return
    if (this.maintenanceTimer !== undefined) {
      this.scheduler.clearTimeout(this.maintenanceTimer)
      this.maintenanceTimer = undefined
    }
    this.scheduleMaintenance(true)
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
    if (p.harness(this.options.harness.metadata, harnessID, harnessThreadID)) return
    if (!this.isActive()) return

    const created = event.type === 'thread.created'
    const forked = event.type === 'thread.forked'
    const reason = eventReason(event.type)
    if (!reason && !created && !forked) return

    const threadID =
      this.options.harness.metadata.publicIdForThread(harnessID, harnessThreadID) ??
      this.options.harness.metadata.ensureThread(harnessID, harnessThreadID)
    if (this.deletedThreads.has(threadID)) return
    if (created) {
      this.store.ensurePending({ threadID, harnessID, harnessThreadID, now: this.scheduler.now() })
      this.recordThreadDisplay(threadID)
      // New harness threads can already contain a transcript (forks and
      // imports), so schedule a prioritized snapshot capture even without a
      // later event.
      this.scheduleCapture({ threadID, harnessID, harnessThreadID }, 'created', SETTLE_DEBOUNCE_MS)
      return
    }
    if (forked) {
      this.store.ensurePending({ threadID, harnessID, harnessThreadID, now: this.scheduler.now() })
      const parentID =
        'parentID' in event.data && typeof event.data.parentID === 'string'
          ? event.data.parentID
          : undefined
      const boundary = 'boundary' in event.data ? event.data.boundary : undefined
      const boundaryMessageID =
        boundary &&
        typeof boundary === 'object' &&
        'type' in boundary &&
        (boundary.type === 'before' || boundary.type === 'through') &&
        'messageID' in boundary &&
        typeof boundary.messageID === 'string' &&
        boundary.messageID.length > 0
          ? { type: boundary.type, messageID: boundary.messageID }
          : undefined
      void this.handleForkedHarnessEvent({
        threadID,
        harnessID,
        harnessThreadID,
        ...(parentID ? { parentHarnessThreadID: parentID } : {}),
        ...(boundaryMessageID ? { boundary: boundaryMessageID } : {}),
      }).catch((cause) => {
        this.options.log?.(`could not seed fork history for ${threadID}`, cause)
      })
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

  private async handleForkedHarnessEvent(input: {
    threadID: string
    harnessID: string
    harnessThreadID: string
    parentHarnessThreadID?: string
    boundary?: { type: 'before' | 'through'; messageID: string }
  }): Promise<void> {
    const { threadID, harnessID, harnessThreadID } = input
    if (!this.isActive() || this.deletedThreads.has(threadID)) return
    if (input.parentHarnessThreadID && input.boundary) {
      const parentThreadID = this.options.harness.metadata.publicIdForThread(
        harnessID,
        input.parentHarnessThreadID
      )
      if (parentThreadID) {
        await this.seedForkedThread({
          parentThreadID,
          childThreadID: threadID,
          harnessID,
          harnessThreadID,
          ...(input.boundary.type === 'before'
            ? { before: input.boundary.messageID }
            : { through: input.boundary.messageID }),
        })
      }
    }
    if (!this.isActive() || this.deletedThreads.has(threadID)) return
    // Whether seeded or not, reconcile the child against the adapter so later
    // activity and boundary copy differences converge.
    this.scheduleCapture({ threadID, harnessID, harnessThreadID }, 'fork', SETTLE_DEBOUNCE_MS)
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
    if (p.capture(this.options.harness.metadata, capture)) return Promise.resolve()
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

  private acquireSlot(highPriority: boolean): Promise<() => void> {
    if (this.activeSlots < MAX_CAPTURES) {
      this.activeSlots += 1
      return Promise.resolve(() => this.releaseSlot())
    }
    return new Promise<() => void>((resolve) => {
      const lane = highPriority ? this.highSlots : this.lowSlots
      lane.push(() => resolve(() => this.releaseSlot()))
    })
  }

  private releaseSlot(): void {
    const next = this.highSlots.shift() ?? this.lowSlots.shift()
    if (next) next()
    else this.activeSlots -= 1
  }

  private async withCaptureSlot<T>(highPriority: boolean, task: () => Promise<T>): Promise<T> {
    const release = await this.acquireSlot(highPriority)
    try {
      return await task()
    } finally {
      release()
    }
  }

  private async capture(capture: CaptureRequest): Promise<void> {
    if (!this.isActive() || this.deletedThreads.has(capture.threadID)) return
    const { threadID, harnessID, harnessThreadID } = capture
    const current = this.store.get(threadID)
    if (current?.deleting) return
    const now = this.scheduler.now()
    this.store.ensurePending({ threadID, harnessID, harnessThreadID, now })
    this.recordThreadDisplay(threadID)
    const connection = this.options.harness.connection(harnessID)
    if (!connection?.online) return

    try {
      await this.withCaptureSlot(capture.reason !== 'backfill', async () => {
        if (!this.isActive() || this.deletedThreads.has(threadID)) return
        const signal = AbortSignal.timeout(this.options.requestTimeoutMs ?? REQUEST_TIMEOUT_MS)
        if (
          (capture.reason === 'live' || capture.reason === 'settle') &&
          !this.seededThreads.has(threadID)
        ) {
          const incremental = await this.tryIncrementalCapture(
            threadID,
            harnessID,
            harnessThreadID,
            signal
          )
          if (!this.isActive() || this.deletedThreads.has(threadID)) return
          if (this.store.get(threadID)?.deleting) return
          if (incremental) {
            this.seededThreads.delete(threadID)
            this.store.markReady({
              threadID,
              harnessID,
              harnessThreadID,
              capturedAt: this.scheduler.now(),
              snapshotDigest: incremental.digest,
              revision: incremental.revision,
              messageCount: incremental.messageCount,
              projection: incremental.projection,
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
        const checked = this.checkSeededSnapshot(threadID, desired, snapshot.digest)
        if (!checked.apply) {
          this.deferSeededReconcile(threadID, harnessID, harnessThreadID)
          return
        }
        const applied = this.applySnapshot(threadID, checked.desired)
        this.seededThreads.delete(threadID)
        this.store.markReady({
          threadID,
          harnessID,
          harnessThreadID,
          capturedAt,
          snapshotDigest: checked.digest,
          revision: applied.revision,
          messageCount: applied.messageCount,
          projection: projectionFromMessages(checked.desired),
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
      const connection = this.options.harness.connection(harnessID)
      if (!connection?.online || isOfflineHarnessError(cause)) {
        this.store.ensurePending({
          threadID,
          harnessID,
          harnessThreadID,
          now: this.scheduler.now(),
        })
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

  private checkSeededSnapshot(
    threadID: string,
    desired: DesiredMessageRecord[],
    adapterDigest: string
  ): { apply: false } | { apply: true; desired: DesiredMessageRecord[]; digest: string } {
    const seeded = this.seededThreads.get(threadID)
    if (!seeded) return { apply: true, desired, digest: adapterDigest }
    const hasSeededPrefix =
      desired.length >= seeded.records.length &&
      seeded.records.every((record, index) => {
        const candidate = desired[index]
        return (
          candidate !== undefined &&
          candidate.recordID === record.recordID &&
          candidate.contentHash === record.contentHash
        )
      })
    if (!hasSeededPrefix) {
      return { apply: false }
    }
    let trimmed = desired
    if (seeded.excludedRecords.length > 0 && desired.length > seeded.records.length) {
      const tail = desired.slice(seeded.records.length)
      let skipped = 0
      while (skipped < seeded.excludedRecords.length && skipped < tail.length) {
        const excluded = seeded.excludedRecords[skipped]!
        const candidate = tail[skipped]!
        if (
          candidate.recordID === excluded.recordID &&
          candidate.contentHash === excluded.contentHash
        ) {
          skipped += 1
        } else {
          break
        }
      }
      if (skipped > 0) {
        trimmed = [...seeded.records, ...tail.slice(skipped)]
      }
    }
    if (trimmed === desired) {
      return { apply: true, desired, digest: adapterDigest }
    }
    return {
      apply: true,
      desired: trimmed,
      digest: hashMessageContent(trimmed.map((entry) => entry.message)),
    }
  }

  private deferSeededReconcile(threadID: string, harnessID: string, harnessThreadID: string): void {
    const seeded = this.seededThreads.get(threadID)
    if (!seeded) return
    seeded.attempts += 1
    this.options.log?.(
      `adapter snapshot for forked thread ${threadID} does not include seeded history yet`
    )
    const delay = Math.min(
      FORK_SEED_RETRY_MS * 2 ** Math.min(seeded.attempts - 1, 6),
      FORK_SEED_MAX_RETRY_MS
    )
    this.scheduleCapture({ threadID, harnessID, harnessThreadID }, 'fork', delay)
  }

  private async tryIncrementalCapture(
    threadID: string,
    harnessID: string,
    harnessThreadID: string,
    signal: AbortSignal
  ): Promise<
    | {
        revision: number
        messageCount: number
        digest: string
        projection: HistoryThreadProjection
      }
    | undefined
  > {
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
  ):
    | {
        revision: number
        messageCount: number
        digest: string
        projection: HistoryThreadProjection
      }
    | undefined {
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
          projection: projectionFromSnapshot(snapshot),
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
        projection: projectionFromSnapshot(next),
      }
    } finally {
      writer.close()
    }
  }

  private readSnapshotIfPresent(threadID: string): TranscriptSnapshot | undefined {
    try {
      return this.reader.read(threadID)
    } catch (cause) {
      if (cause instanceof ThreadNotFoundError) return undefined
      throw cause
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
  ): boolean {
    try {
      this.store.markDeleting({
        threadID,
        ...(mapping?.harnessID ? { harnessID: mapping.harnessID } : {}),
        ...(mapping?.harnessThreadID ? { harnessThreadID: mapping.harnessThreadID } : {}),
      })
      deleteTranscriptLog(this.rootDir, threadID)
      this.store.remove(threadID)
      this.seededThreads.delete(threadID)
      return true
    } catch (cause) {
      this.options.log?.(`could not delete history for thread ${threadID}`, cause)
      return false
    }
  }

  private cancelPendingCapture(threadID: string): void {
    const scheduled = this.pending.get(threadID)
    if (!scheduled) return
    this.scheduler.clearTimeout(scheduled.handle)
    this.pending.delete(threadID)
  }

  private scheduleMaintenance(runSoon = false): void {
    if (!this.running || this.maintenanceTimer !== undefined) return
    const interval = this.options.maintenanceIntervalMs ?? HISTORY_MAINTENANCE_INTERVAL_MS
    const delay = runSoon ? 0 : interval
    this.maintenanceTimer = this.scheduler.setTimeout(() => {
      this.maintenanceTimer = undefined
      if (!this.running) return
      void this.runMaintenance()
        .catch((cause) => {
          this.options.log?.('history maintenance failed', cause)
        })
        .finally(() => {
          if (this.running) this.scheduleMaintenance()
        })
    }, delay)
  }

  private async executeMaintenance(nowOption?: number): Promise<HistoryMaintenanceStatus> {
    const policy = this.options.settings.getHistoryPolicy()
    const startedAt = nowOption ?? this.scheduler.now()
    const details: HistoryMaintenanceDetails = {
      ...EMPTY_MAINTENANCE_DETAILS,
      archiveSealDays: policy.archiveSealDays,
      retentionDays: policy.retentionDays,
    }
    this.maintenanceStore.markRunning(startedAt, details)
    const errors: string[] = []
    try {
      await this.sealArchivedThreads(startedAt, policy.archiveSealDays, details, errors)
      await this.removeExpiredHistory(startedAt, policy.retentionDays, details, errors)
    } catch (cause) {
      errors.push(errorMessage(cause))
      this.options.log?.('history maintenance failed', cause)
    }
    const finishedAt =
      nowOption !== undefined ? startedAt : Math.max(startedAt, this.scheduler.now())
    const failed = details.archiveFailed + details.retentionFailed > 0 || errors.length > 0
    const lastError = errors[0]
    try {
      this.maintenanceStore.markFinished(
        failed ? 'failed' : 'succeeded',
        startedAt,
        finishedAt,
        details,
        lastError
      )
    } catch (cause) {
      this.options.log?.('could not persist history maintenance status', cause)
    }
    return (
      this.maintenanceStatus() ?? {
        status: failed ? 'failed' : 'succeeded',
        lastRunAt: startedAt,
        lastFinishedAt: finishedAt,
        ...(lastError ? { lastError } : {}),
        details,
      }
    )
  }

  private async sealArchivedThreads(
    now: number,
    days: number,
    details: HistoryMaintenanceDetails,
    errors: string[]
  ): Promise<void> {
    if (days <= 0) return
    const cutoff = now - days * DAY_MS
    const archived = this.options.harness.metadata.archivedThreads(cutoff)
    for (const entry of archived) {
      if (this.deletedThreads.has(entry.publicID)) continue
      await this.runExclusive(entry.publicID, async () => {
        let writer: TranscriptLogWriter | undefined
        try {
          writer = TranscriptLogWriter.open({ rootDir: this.rootDir, threadID: entry.publicID })
          const result = writer.sealActiveSegment()
          if (result) details.sealed += 1
          else details.archiveSkipped += 1
        } catch (cause) {
          if (cause instanceof ThreadNotFoundError) {
            details.archiveSkipped += 1
            return
          }
          details.archiveFailed += 1
          const message = `archive seal failed for ${entry.publicID}: ${errorMessage(cause)}`
          errors.push(message)
          this.options.log?.(message, cause)
        } finally {
          writer?.close()
        }
      })
    }
  }

  private async removeExpiredHistory(
    now: number,
    days: number,
    details: HistoryMaintenanceDetails,
    errors: string[]
  ): Promise<void> {
    if (days <= 0) return
    const cutoff = now - days * DAY_MS
    const metadataByID = new Map<string, HistoryThreadMetadata>()
    for (const metadata of this.store.list()) metadataByID.set(metadata.threadID, metadata)
    const summaries = new Map<string, ThreadSummary>()
    try {
      for (const summary of this.reader.listThreads()) summaries.set(summary.threadID, summary)
    } catch (cause) {
      this.options.log?.('could not list transcript manifests for retention', cause)
    }
    const ids = new Set([...metadataByID.keys(), ...summaries.keys()])
    for (const threadID of ids) {
      const metadata = metadataByID.get(threadID)
      const summary = summaries.get(threadID)
      const updatedAt = Math.max(
        metadata?.updatedAt ?? 0,
        metadata?.lastCaptureAt ?? 0,
        summary?.updatedAt ?? 0
      )
      if (updatedAt > cutoff) continue
      await this.runExclusive(threadID, async () => {
        this.cancelPendingCapture(threadID)
        const current = this.store.get(threadID)
        if (!current && !hasTranscriptLog(this.rootDir, threadID)) return
        const mapping = current ? mappingFromMetadata(current) : undefined
        if (this.markAndRemoveThread(threadID, mapping)) details.retentionRemoved += 1
        else {
          details.retentionFailed += 1
          const message = `retention cleanup failed for ${threadID}`
          errors.push(message)
          this.options.log?.(message)
        }
      })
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

function isOfflineHarnessError(cause: unknown): boolean {
  if (cause instanceof HarnessOfflineError) return true
  if (typeof cause !== 'object' || cause === null) return false
  return (cause as { code?: unknown }).code === 'harness_offline'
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

function messageIDOf(message: unknown): string | undefined {
  if (typeof message !== 'object' || message === null || Array.isArray(message)) {
    return undefined
  }
  const id = (message as Record<string, unknown>).id
  return typeof id === 'string' ? id : undefined
}

function mergeReason(
  previous: HistoryCaptureReason | undefined,
  next: HistoryCaptureReason
): HistoryCaptureReason {
  if (previous === 'full' || next === 'full') return 'full'
  if (previous === 'settle' || next === 'settle') return 'settle'
  if (previous === 'manual' || next === 'manual') return 'manual'
  if (previous === 'fork' || next === 'fork') return 'fork'
  if (previous === 'created' || next === 'created') return 'created'
  if (previous === 'live' || next === 'live') return 'live'
  return 'backfill'
}

function mappingFromMetadata(
  metadata: HistoryThreadMetadata
): { harnessID?: string; harnessThreadID?: string } | undefined {
  if (!metadata.harnessID && !metadata.harnessThreadID) return undefined
  return {
    ...(metadata.harnessID ? { harnessID: metadata.harnessID } : {}),
    ...(metadata.harnessThreadID ? { harnessThreadID: metadata.harnessThreadID } : {}),
  }
}

type CaptureState = { status: HistoryCaptureStatus; gap?: string; lastError?: string }

/**
 * A new thread has nothing to import until its first message, so an uncaptured
 * draft is empty rather than pending. Threads without a summary stay pending
 * because the hub cannot tell whether they hold messages.
 */
function settleEmptyThread(state: CaptureState, info: StoredThreadInfo | undefined): CaptureState {
  if (state.status !== 'pending' || state.gap || state.lastError) return state
  return info?.signals?.last === 'none' ? { status: 'ready' } : state
}

function resolveCaptureState(
  metadata: HistoryThreadMetadata | undefined,
  snapshot: TranscriptSnapshot | null,
  logError: string | undefined
): CaptureState {
  let gap = metadata?.gap
  let lastError = metadata?.lastError
  let status: HistoryCaptureStatus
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
  return {
    status,
    ...(gap ? { gap } : {}),
    ...(lastError ? { lastError } : {}),
  }
}

/** Resolve list status from metadata and manifest presence without folding logs. */
function resolveListingCaptureState(
  metadata: HistoryThreadMetadata | undefined,
  manifest: ThreadManifest | undefined,
  logError: string | undefined
): CaptureState {
  let gap = metadata?.gap
  let lastError = metadata?.lastError
  let status: HistoryCaptureStatus
  if (logError) {
    status = 'incomplete'
    gap ??= 'log_error'
    lastError ??= logError
  } else if (metadata?.status === 'incomplete') {
    status = 'incomplete'
  } else if (manifest) {
    status = 'ready'
  } else if (metadata?.status === 'ready') {
    status = 'incomplete'
    gap ??= 'log_missing'
    lastError ??= 'The captured transcript log is missing from disk.'
  } else {
    status = 'pending'
  }
  return {
    status,
    ...(gap ? { gap } : {}),
    ...(lastError ? { lastError } : {}),
  }
}

function metadataProjection(
  metadata: HistoryThreadMetadata | undefined
): HistoryThreadProjection | undefined {
  if (!metadata?.projectionPresent) return undefined
  return {
    ...(metadata.fallbackTitle ? { fallbackTitle: metadata.fallbackTitle } : {}),
    ...(metadata.latestMessage ? { latestMessage: metadata.latestMessage } : {}),
  }
}

function matchesListingFilters(
  threadID: string,
  metadata: HistoryThreadMetadata | undefined,
  liveInfo: StoredThreadInfo | undefined,
  projection: HistoryThreadProjection | undefined,
  options: HistoryThreadListOptions,
  search: string | undefined
): boolean {
  const harnessID = liveInfo?.harnessID ?? metadata?.harnessID
  const harnessThreadID = liveInfo?.threadID ?? metadata?.harnessThreadID
  const spaceID = liveInfo?.spaceID ?? metadata?.spaceID
  const projectID = liveInfo?.projectID ?? metadata?.projectID
  if (options.harnessID && harnessID !== options.harnessID) return false
  if (options.spaceID && spaceID !== options.spaceID) return false
  if (options.projectID && projectID !== options.projectID) return false
  const archivedAt = liveInfo?.archivedAt ?? metadata?.archivedAt
  if (options.archived !== undefined && Boolean(archivedAt) !== options.archived) return false
  if (!search) return true
  const titleOverride = cleanTitle(liveInfo?.titleOverride ?? metadata?.titleOverride)
  const adapterTitle = cleanTitle(liveInfo?.adapterTitle ?? metadata?.adapterTitle)
  const title = titleOverride ?? adapterTitle ?? projection?.fallbackTitle
  return [title, projection?.latestMessage?.preview, threadID, harnessThreadID].some((value) =>
    value?.toLowerCase().includes(search)
  )
}

function displaySnapshotFromInfo(info: StoredThreadInfo): {
  spaceID?: string
  projectID?: string
  locationID?: string
  directory?: string
  harnessProjectID?: string
  parentID?: string
  isFork?: boolean
  adapterTitle?: string
  titleOverride?: string
  threadCreatedAt?: number
  threadUpdatedAt?: number
  archivedAt?: number
  snoozedAt?: number
  inboxAt?: number
  viewedAt?: number
  unreadAt?: number
  metadata?: Record<string, unknown>
} {
  return {
    ...(info.spaceID ? { spaceID: info.spaceID } : {}),
    ...(info.projectID ? { projectID: info.projectID } : {}),
    ...(info.locationID ? { locationID: info.locationID } : {}),
    ...(info.directory ? { directory: info.directory } : {}),
    ...(info.harnessProjectID ? { harnessProjectID: info.harnessProjectID } : {}),
    ...(info.parentID ? { parentID: info.parentID } : {}),
    ...(info.isFork ? { isFork: true } : {}),
    ...(info.adapterTitle ? { adapterTitle: info.adapterTitle } : {}),
    ...(info.titleOverride ? { titleOverride: info.titleOverride } : {}),
    ...(info.createdAt !== undefined ? { threadCreatedAt: info.createdAt } : {}),
    ...(info.updatedAt !== undefined ? { threadUpdatedAt: info.updatedAt } : {}),
    ...(info.archivedAt !== undefined ? { archivedAt: info.archivedAt } : {}),
    ...(info.snoozedAt !== undefined ? { snoozedAt: info.snoozedAt } : {}),
    ...(info.inboxAt !== undefined ? { inboxAt: info.inboxAt } : {}),
    ...(info.viewedAt !== undefined ? { viewedAt: info.viewedAt } : {}),
    ...(info.unreadAt !== undefined ? { unreadAt: info.unreadAt } : {}),
    metadata: info.metadata,
  }
}

function cleanTitle(value: string | undefined): string | undefined {
  const title = value?.trim()
  return title ? title : undefined
}

const MAX_FALLBACK_TITLE_LENGTH = 120

function projectionFromMessages(
  messages: readonly { message: unknown }[]
): HistoryThreadProjection {
  const fallbackTitle = firstUserMessageTitle(messages)
  const latestMessage = latestMessagePreview(messages)
  return {
    ...(fallbackTitle ? { fallbackTitle } : {}),
    ...(latestMessage ? { latestMessage } : {}),
  }
}

function projectionFromSnapshot(snapshot: TranscriptSnapshot): HistoryThreadProjection {
  return projectionFromMessages(currentMessages(snapshot))
}

/** Derive a readable fallback from the first non-empty user message, if any. */
function firstUserMessageTitle(messages: readonly { message: unknown }[]): string | undefined {
  for (const entry of messages) {
    const parsed = claraThreadMessageSchema.safeParse(entry.message)
    if (!parsed.success || parsed.data.type !== 'user') continue
    const title = previewLine(parsed.data.text, MAX_FALLBACK_TITLE_LENGTH)
    if (title) return title
  }
  return undefined
}

const MAX_PREVIEW_LENGTH = 200

function latestMessagePreview(
  messages: readonly { message: unknown }[]
): { preview: string; author?: string } | undefined {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const parsed = claraThreadMessageSchema.safeParse(messages[index]!.message)
    if (!parsed.success) continue
    const preview = messagePreview(parsed.data)
    if (!preview) continue
    return {
      preview,
      author: messageAuthor(parsed.data),
    }
  }
  return undefined
}

function messagePreview(message: ClaraThreadMessage): string | undefined {
  switch (message.type) {
    case 'user':
    case 'synthetic':
    case 'system':
    case 'skill':
      return previewLine(message.text)
    case 'assistant': {
      const text = message.content
        .filter((part): part is Extract<typeof part, { type: 'text' }> => part.type === 'text')
        .map((part) => part.text)
        .join('\n')
      if (text.trim()) return previewLine(text)
      const reasoning = message.content
        .filter(
          (part): part is Extract<typeof part, { type: 'reasoning' }> => part.type === 'reasoning'
        )
        .map((part) => part.text)
        .join('\n')
      if (reasoning.trim()) return previewLine(reasoning)
      const tool = message.content.find((part) => part.type === 'tool')
      return tool && tool.type === 'tool' ? previewLine(`Tool: ${tool.name}`) : undefined
    }
    case 'compaction':
      return typeof message.summary === 'string' ? previewLine(message.summary) : undefined
    case 'shell':
      return typeof message.command === 'string' ? previewLine(message.command) : undefined
    default:
      return undefined
  }
}

function messageAuthor(message: ClaraThreadMessage): string {
  if (message.type === 'user') return messageOrigin(message)?.kind ?? 'user'
  if (message.type === 'assistant') return message.agent || 'assistant'
  if (message.type === 'synthetic') return 'system'
  return message.type
}

function previewLine(text: string, maxLength = MAX_PREVIEW_LENGTH): string | undefined {
  const line = text
    .split(/\r?\n/)
    .map((value) => value.trim())
    .find((value) => value.length > 0)
  if (!line) return undefined
  return line.length > maxLength ? `${line.slice(0, maxLength - 1).trimEnd()}…` : line
}
