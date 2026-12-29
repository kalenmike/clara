import type { ClaraDatabase } from '../store/database.ts'

export type HistoryCaptureStatus = 'pending' | 'ready' | 'incomplete'

type HistoryMessagePreview = { preview: string; author?: string }

/** Small persisted list projection derived from a complete transcript view. */
export type HistoryThreadProjection = {
  fallbackTitle?: string
  latestMessage?: HistoryMessagePreview
}

/** Capture coordination metadata only; message bodies live in the log core. */
export type HistoryThreadMetadata = {
  threadID: string
  harnessID?: string
  harnessThreadID?: string
  status: HistoryCaptureStatus
  lastCaptureAt?: number
  lastError?: string
  gap?: string
  snapshotDigest?: string
  revision?: number
  messageCount: number
  deleting: boolean
  createdAt: number
  updatedAt: number
  spaceID?: string
  projectID?: string
  locationID?: string
  directory?: string
  harnessProjectID?: string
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
  fallbackTitle?: string
  latestMessage?: HistoryMessagePreview
  /** False for legacy rows captured before the list projection columns existed. */
  projectionPresent: boolean
}

/** Display/routing snapshot copied from the hub thread registry; never message bodies. */
export type HistoryDisplaySnapshot = {
  spaceID?: string
  projectID?: string
  locationID?: string
  directory?: string
  harnessProjectID?: string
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
}

export type HistoryPendingInput = {
  threadID: string
  harnessID?: string
  harnessThreadID?: string
  now?: number
}

export type HistoryReadyInput = {
  threadID: string
  harnessID: string
  harnessThreadID: string
  capturedAt: number
  snapshotDigest: string
  revision: number
  messageCount: number
  /** Persisted list projection for this complete view; omitted preserves an older one. */
  projection?: HistoryThreadProjection
}

export type HistoryIncompleteInput = {
  threadID: string
  harnessID: string
  harnessThreadID: string
  capturedAt: number
  lastError?: string
  gap?: string
  snapshotDigest?: string
}

type HistoryThreadRow = {
  thread_id: string
  harness_id: string | null
  harness_thread_id: string | null
  status: string
  last_capture_at: number | null
  last_error: string | null
  gap: string | null
  snapshot_digest: string | null
  revision: number | null
  message_count: number
  deleting: number
  created_at: number
  updated_at: number
  space_id: string | null
  project_id: string | null
  location_id: string | null
  location_directory: string | null
  harness_project_id: string | null
  adapter_title: string | null
  title_override: string | null
  thread_created_at: number | null
  thread_updated_at: number | null
  archived_at: number | null
  snoozed_at: number | null
  inbox_at: number | null
  viewed_at: number | null
  unread_at: number | null
  thread_metadata_json: string
  fallback_title: string | null
  latest_message_preview: string | null
  latest_message_author: string | null
}

const COLUMNS = `
  thread_id, harness_id, harness_thread_id, status, last_capture_at,
  last_error, gap, snapshot_digest, revision, message_count, deleting,
  created_at, updated_at, space_id, project_id, location_id, location_directory,
  harness_project_id, adapter_title, title_override, thread_created_at,
  thread_updated_at, archived_at, snoozed_at, inbox_at, viewed_at, unread_at,
  thread_metadata_json, fallback_title, latest_message_preview, latest_message_author
`

function statusValue(value: string): HistoryCaptureStatus {
  return value === 'ready' || value === 'incomplete' ? value : 'pending'
}

function fromRow(row: HistoryThreadRow): HistoryThreadMetadata {
  const latestMessage =
    row.latest_message_preview !== null && row.latest_message_preview.length > 0
      ? {
          preview: row.latest_message_preview,
          ...(row.latest_message_author ? { author: row.latest_message_author } : {}),
        }
      : undefined
  const projectionPresent =
    row.fallback_title !== null ||
    row.latest_message_preview !== null ||
    row.latest_message_author !== null
  return {
    threadID: row.thread_id,
    ...(row.harness_id ? { harnessID: row.harness_id } : {}),
    ...(row.harness_thread_id ? { harnessThreadID: row.harness_thread_id } : {}),
    status: statusValue(row.status),
    ...(row.last_capture_at !== null ? { lastCaptureAt: row.last_capture_at } : {}),
    ...(row.last_error ? { lastError: row.last_error } : {}),
    ...(row.gap ? { gap: row.gap } : {}),
    ...(row.snapshot_digest ? { snapshotDigest: row.snapshot_digest } : {}),
    ...(row.revision !== null ? { revision: row.revision } : {}),
    messageCount: row.message_count,
    deleting: row.deleting !== 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(row.space_id ? { spaceID: row.space_id } : {}),
    ...(row.project_id ? { projectID: row.project_id } : {}),
    ...(row.location_id ? { locationID: row.location_id } : {}),
    ...(row.location_directory ? { directory: row.location_directory } : {}),
    ...(row.harness_project_id ? { harnessProjectID: row.harness_project_id } : {}),
    ...(row.adapter_title ? { adapterTitle: row.adapter_title } : {}),
    ...(row.title_override ? { titleOverride: row.title_override } : {}),
    ...(row.thread_created_at !== null ? { threadCreatedAt: row.thread_created_at } : {}),
    ...(row.thread_updated_at !== null ? { threadUpdatedAt: row.thread_updated_at } : {}),
    ...(row.archived_at !== null ? { archivedAt: row.archived_at } : {}),
    ...(row.snoozed_at !== null ? { snoozedAt: row.snoozed_at } : {}),
    ...(row.inbox_at !== null ? { inboxAt: row.inbox_at } : {}),
    ...(row.viewed_at !== null ? { viewedAt: row.viewed_at } : {}),
    ...(row.unread_at !== null ? { unreadAt: row.unread_at } : {}),
    metadata: parseMetadata(row.thread_metadata_json),
    ...(row.fallback_title ? { fallbackTitle: row.fallback_title } : {}),
    ...(latestMessage ? { latestMessage } : {}),
    projectionPresent,
  }
}

/**
 * SQLite capture metadata for log-backed thread history. The append-only log
 * directory owns every message record; this store only tracks which public
 * thread IDs have a capture, its readiness/gap state, and delete tombstones.
 */
export class HistoryMetadataStore {
  private readonly db: ClaraDatabase

  constructor(db: ClaraDatabase) {
    this.db = db
  }

  get(threadID: string): HistoryThreadMetadata | undefined {
    const row = this.db
      .prepare(`SELECT ${COLUMNS} FROM history_threads WHERE thread_id = ?`)
      .get(threadID) as HistoryThreadRow | undefined
    return row ? fromRow(row) : undefined
  }

  list(): HistoryThreadMetadata[] {
    const rows = this.db
      .prepare(`SELECT ${COLUMNS} FROM history_threads ORDER BY updated_at DESC, thread_id ASC`)
      .all() as HistoryThreadRow[]
    return rows.map(fromRow)
  }

  listForHarness(harnessID: string): HistoryThreadMetadata[] {
    const rows = this.db
      .prepare(
        `SELECT ${COLUMNS} FROM history_threads
          WHERE harness_id = ?
          ORDER BY updated_at DESC, thread_id ASC`
      )
      .all(harnessID) as HistoryThreadRow[]
    return rows.map(fromRow)
  }

  listDeleting(): HistoryThreadMetadata[] {
    const rows = this.db
      .prepare(`SELECT ${COLUMNS} FROM history_threads WHERE deleting = 1`)
      .all() as HistoryThreadRow[]
    return rows.map(fromRow)
  }

  /** Persist the latest display/routing snapshot without touching capture state. */
  setDisplayMetadata(threadID: string, snapshot: HistoryDisplaySnapshot): void {
    this.db
      .prepare(
        `UPDATE history_threads SET
           space_id = ?,
           project_id = ?,
           location_id = ?,
           location_directory = ?,
           harness_project_id = ?,
           adapter_title = ?,
           title_override = ?,
           thread_created_at = ?,
           thread_updated_at = ?,
           archived_at = ?,
           snoozed_at = ?,
           inbox_at = ?,
           viewed_at = ?,
           unread_at = ?,
           thread_metadata_json = ?
         WHERE thread_id = ? AND deleting = 0`
      )
      .run(
        snapshot.spaceID ?? null,
        snapshot.projectID ?? null,
        snapshot.locationID ?? null,
        snapshot.directory ?? null,
        snapshot.harnessProjectID ?? null,
        snapshot.adapterTitle ?? null,
        snapshot.titleOverride ?? null,
        snapshot.threadCreatedAt ?? null,
        snapshot.threadUpdatedAt ?? null,
        snapshot.archivedAt ?? null,
        snapshot.snoozedAt ?? null,
        snapshot.inboxAt ?? null,
        snapshot.viewedAt ?? null,
        snapshot.unreadAt ?? null,
        JSON.stringify(snapshot.metadata ?? {}),
        threadID
      )
  }

  /** Record a known thread as awaiting its first capture without clobbering state. */
  ensurePending(input: HistoryPendingInput): void {
    const now = input.now ?? Date.now()
    this.db
      .prepare(
        `INSERT INTO history_threads
           (thread_id, harness_id, harness_thread_id, status, created_at, updated_at)
         VALUES (?, ?, ?, 'pending', ?, ?)
         ON CONFLICT(thread_id) DO UPDATE SET
           harness_id = COALESCE(history_threads.harness_id, excluded.harness_id),
           harness_thread_id = COALESCE(history_threads.harness_thread_id, excluded.harness_thread_id)
         WHERE history_threads.deleting = 0`
      )
      .run(input.threadID, input.harnessID ?? null, input.harnessThreadID ?? null, now, now)
  }

  markReady(input: HistoryReadyInput): void {
    const projection = input.projection
    const fallbackTitle = projection ? (projection.fallbackTitle ?? '') : null
    const latestPreview = projection ? (projection.latestMessage?.preview ?? '') : null
    const latestAuthor = projection ? (projection.latestMessage?.author ?? '') : null
    this.db
      .prepare(
        `INSERT INTO history_threads
           (thread_id, harness_id, harness_thread_id, status, last_capture_at,
            last_error, gap, snapshot_digest, revision, message_count,
            deleting, created_at, updated_at,
            fallback_title, latest_message_preview, latest_message_author)
         VALUES (?, ?, ?, 'ready', ?, NULL, NULL, ?, ?, ?, 0, ?, ?, ?, ?, ?)
         ON CONFLICT(thread_id) DO UPDATE SET
           harness_id = excluded.harness_id,
           harness_thread_id = excluded.harness_thread_id,
           status = 'ready',
           last_capture_at = excluded.last_capture_at,
           last_error = NULL,
           gap = NULL,
           snapshot_digest = excluded.snapshot_digest,
           revision = excluded.revision,
           message_count = excluded.message_count,
           updated_at = excluded.updated_at,
           fallback_title = COALESCE(excluded.fallback_title, history_threads.fallback_title),
           latest_message_preview = COALESCE(
             excluded.latest_message_preview,
             history_threads.latest_message_preview
           ),
           latest_message_author = COALESCE(
             excluded.latest_message_author,
             history_threads.latest_message_author
           )
         WHERE history_threads.deleting = 0`
      )
      .run(
        input.threadID,
        input.harnessID,
        input.harnessThreadID,
        input.capturedAt,
        input.snapshotDigest,
        input.revision,
        input.messageCount,
        input.capturedAt,
        input.capturedAt,
        fallbackTitle,
        latestPreview,
        latestAuthor
      )
  }

  markIncomplete(input: HistoryIncompleteInput): void {
    this.db
      .prepare(
        `INSERT INTO history_threads
           (thread_id, harness_id, harness_thread_id, status, last_capture_at,
            last_error, gap, snapshot_digest, deleting, created_at, updated_at)
         VALUES (?, ?, ?, 'incomplete', ?, ?, ?, ?, 0, ?, ?)
         ON CONFLICT(thread_id) DO UPDATE SET
           harness_id = excluded.harness_id,
           harness_thread_id = excluded.harness_thread_id,
           status = 'incomplete',
           last_capture_at = excluded.last_capture_at,
           last_error = excluded.last_error,
           gap = excluded.gap,
           snapshot_digest = COALESCE(excluded.snapshot_digest, history_threads.snapshot_digest),
           updated_at = excluded.updated_at
         WHERE history_threads.deleting = 0`
      )
      .run(
        input.threadID,
        input.harnessID,
        input.harnessThreadID,
        input.capturedAt,
        input.lastError ?? null,
        input.gap ?? null,
        input.snapshotDigest ?? null,
        input.capturedAt,
        input.capturedAt
      )
  }

  /** Mark a delete before removing files so a crash can finish on startup. */
  markDeleting(input: HistoryPendingInput): void {
    const now = input.now ?? Date.now()
    this.db
      .prepare(
        `INSERT INTO history_threads
           (thread_id, harness_id, harness_thread_id, status, deleting, created_at, updated_at)
         VALUES (?, ?, ?, 'pending', 1, ?, ?)
         ON CONFLICT(thread_id) DO UPDATE SET
           deleting = 1,
           harness_id = COALESCE(history_threads.harness_id, excluded.harness_id),
           harness_thread_id = COALESCE(history_threads.harness_thread_id, excluded.harness_thread_id),
           updated_at = excluded.updated_at`
      )
      .run(input.threadID, input.harnessID ?? null, input.harnessThreadID ?? null, now, now)
  }

  remove(threadID: string): void {
    this.db.prepare('DELETE FROM history_threads WHERE thread_id = ?').run(threadID)
  }
}

function parseMetadata(value: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(value) as unknown
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {}
  } catch {
    return {}
  }
}

type HistoryMaintenanceJobStatus = 'running' | 'succeeded' | 'failed'

export type HistoryMaintenanceDetails = {
  archiveSealDays: number
  retentionDays: number
  sealed: number
  archiveSkipped: number
  archiveFailed: number
  retentionRemoved: number
  retentionFailed: number
}

export type HistoryMaintenanceStatus = {
  status: HistoryMaintenanceJobStatus
  lastRunAt: number
  lastFinishedAt?: number
  lastError?: string
  details: HistoryMaintenanceDetails
}

type HistoryMaintenanceRow = {
  status: string
  last_run_at: number
  last_finished_at: number | null
  last_error: string | null
  details_json: string
}

export const EMPTY_MAINTENANCE_DETAILS: HistoryMaintenanceDetails = {
  archiveSealDays: 0,
  retentionDays: 0,
  sealed: 0,
  archiveSkipped: 0,
  archiveFailed: 0,
  retentionRemoved: 0,
  retentionFailed: 0,
}

function maintenanceStatusValue(value: string): HistoryMaintenanceJobStatus {
  return value === 'succeeded' || value === 'failed' ? value : 'running'
}

function parseMaintenanceDetails(raw: string): HistoryMaintenanceDetails {
  try {
    const parsed = JSON.parse(raw) as unknown
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return { ...EMPTY_MAINTENANCE_DETAILS }
    }
    const record = parsed as Record<string, unknown>
    const integer = (key: keyof HistoryMaintenanceDetails): number => {
      const value = record[key]
      return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : 0
    }
    return {
      archiveSealDays: integer('archiveSealDays'),
      retentionDays: integer('retentionDays'),
      sealed: integer('sealed'),
      archiveSkipped: integer('archiveSkipped'),
      archiveFailed: integer('archiveFailed'),
      retentionRemoved: integer('retentionRemoved'),
      retentionFailed: integer('retentionFailed'),
    }
  } catch {
    return { ...EMPTY_MAINTENANCE_DETAILS }
  }
}

/** Last-run status for scheduled history maintenance; never stores message bodies. */
export class HistoryMaintenanceStore {
  private readonly db: ClaraDatabase

  constructor(db: ClaraDatabase) {
    this.db = db
  }

  get(): HistoryMaintenanceStatus | undefined {
    const row = this.db
      .prepare(
        `SELECT status, last_run_at, last_finished_at, last_error, details_json
           FROM history_maintenance WHERE id = 1`
      )
      .get() as HistoryMaintenanceRow | undefined
    if (!row) return undefined
    return {
      status: maintenanceStatusValue(row.status),
      lastRunAt: row.last_run_at,
      ...(row.last_finished_at !== null ? { lastFinishedAt: row.last_finished_at } : {}),
      ...(row.last_error ? { lastError: row.last_error } : {}),
      details: parseMaintenanceDetails(row.details_json),
    }
  }

  markRunning(now: number, details: HistoryMaintenanceDetails): void {
    this.db
      .prepare(
        `INSERT INTO history_maintenance
           (id, status, last_run_at, last_finished_at, last_error, details_json)
         VALUES (1, 'running', ?, NULL, NULL, ?)
         ON CONFLICT(id) DO UPDATE SET
           status = 'running',
           last_run_at = excluded.last_run_at,
           last_finished_at = NULL,
           last_error = NULL,
           details_json = excluded.details_json`
      )
      .run(now, JSON.stringify(details))
  }

  markFinished(
    status: 'succeeded' | 'failed',
    lastRunAt: number,
    finishedAt: number,
    details: HistoryMaintenanceDetails,
    lastError?: string
  ): void {
    this.db
      .prepare(
        `INSERT INTO history_maintenance
           (id, status, last_run_at, last_finished_at, last_error, details_json)
         VALUES (1, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           status = excluded.status,
           last_run_at = excluded.last_run_at,
           last_finished_at = excluded.last_finished_at,
           last_error = excluded.last_error,
           details_json = excluded.details_json`
      )
      .run(status, lastRunAt, finishedAt, lastError ?? null, JSON.stringify(details))
  }
}
