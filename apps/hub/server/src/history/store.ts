import type { ClaraDatabase } from '../store/database.ts'

export type HistoryCaptureStatus = 'pending' | 'ready' | 'incomplete'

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
}

const COLUMNS = `
  thread_id, harness_id, harness_thread_id, status, last_capture_at,
  last_error, gap, snapshot_digest, revision, message_count, deleting,
  created_at, updated_at
`

function statusValue(value: string): HistoryCaptureStatus {
  return value === 'ready' || value === 'incomplete' ? value : 'pending'
}

function fromRow(row: HistoryThreadRow): HistoryThreadMetadata {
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
    this.db
      .prepare(
        `INSERT INTO history_threads
           (thread_id, harness_id, harness_thread_id, status, last_capture_at,
            last_error, gap, snapshot_digest, revision, message_count,
            deleting, created_at, updated_at)
         VALUES (?, ?, ?, 'ready', ?, NULL, NULL, ?, ?, ?, 0, ?, ?)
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
           updated_at = excluded.updated_at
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
        input.capturedAt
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
