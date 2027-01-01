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
}

export type SavedThreadCursor = {
  updatedAt: number
  threadID: string
}

export type SavedThreadIndexOptions = {
  spaceID?: string
  projectID?: string
  harnessID?: string
  status?: HistoryCaptureStatus
  archived?: boolean
  search?: string
  order?: 'asc' | 'desc'
  limit?: number
  cursor?: SavedThreadCursor
}

type SavedThreadIndexRow = {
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

export type SavedThreadIndexPage = {
  data: SavedThreadIndexRow[]
  nextCursor: SavedThreadCursor | null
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

type SavedThreadIndexSqlRow = {
  thread_id: string
  harness_id: string | null
  harness_thread_id: string | null
  space_id: string | null
  project_id: string | null
  location_id: string | null
  directory: string | null
  harness_project_id: string | null
  parent_id: string | null
  is_fork: number
  title_override: string | null
  adapter_title: string | null
  fallback_title: string | null
  latest_message_preview: string | null
  status: string
  created_at: number
  updated_at: number
  last_capture_at: number | null
  last_error: string | null
  gap: string | null
  archived_at: number | null
  snoozed_at: number | null
  inbox_at: number | null
  viewed_at: number | null
  unread_at: number | null
  metadata_json: string
  message_count: number
  latest_message_author: string | null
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
  parent_id: string | null
  is_fork: number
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
  thread_metadata_json, parent_id, is_fork, fallback_title, latest_message_preview, latest_message_author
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
    ...(row.parent_id ? { parentID: row.parent_id } : {}),
    ...(row.is_fork ? { isFork: true } : {}),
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

function cleanIndexTitle(value: string | null): string | undefined {
  const title = value?.trim()
  return title ? title : undefined
}

function indexRowFromSql(row: SavedThreadIndexSqlRow): SavedThreadIndexRow {
  const title =
    cleanIndexTitle(row.title_override) ??
    cleanIndexTitle(row.adapter_title) ??
    cleanIndexTitle(row.fallback_title)
  const latestMessagePreview =
    row.latest_message_preview !== null && row.latest_message_preview.length > 0
      ? row.latest_message_preview
      : undefined
  const latestMessage =
    latestMessagePreview !== undefined
      ? {
          preview: latestMessagePreview,
          ...(row.latest_message_author ? { author: row.latest_message_author } : {}),
        }
      : undefined
  const metadata = parseMetadata(row.metadata_json ?? '{}')
  return {
    threadID: row.thread_id,
    ...(title ? { title } : {}),
    ...(row.harness_id ? { harnessID: row.harness_id } : {}),
    ...(row.harness_thread_id ? { harnessThreadID: row.harness_thread_id } : {}),
    ...(row.space_id ? { spaceID: row.space_id } : {}),
    ...(row.project_id ? { projectID: row.project_id } : {}),
    ...(row.location_id ? { locationID: row.location_id } : {}),
    ...(row.directory ? { directory: row.directory } : {}),
    ...(row.harness_project_id ? { harnessProjectID: row.harness_project_id } : {}),
    ...(row.parent_id ? { parentID: row.parent_id } : {}),
    ...(row.is_fork ? { isFork: true } : {}),
    status: statusValue(row.status),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(row.last_capture_at !== null ? { lastCaptureAt: row.last_capture_at } : {}),
    ...(row.last_error ? { lastError: row.last_error } : {}),
    ...(row.gap ? { gap: row.gap } : {}),
    ...(row.archived_at !== null ? { archivedAt: row.archived_at } : {}),
    ...(row.snoozed_at !== null ? { snoozedAt: row.snoozed_at } : {}),
    ...(row.inbox_at !== null ? { inboxAt: row.inbox_at } : {}),
    ...(row.viewed_at !== null ? { viewedAt: row.viewed_at } : {}),
    ...(row.unread_at !== null ? { unreadAt: row.unread_at } : {}),
    ...(Object.keys(metadata).length > 0 ? { metadata } : {}),
    messageCount: row.message_count ?? 0,
    ...(latestMessage ? { latestMessage } : {}),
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

  /**
   * One keyset page of the hub's saved-thread index. Membership is the union of
   * registered `clara_threads` rows and `history_threads` display metadata; no
   * transcript log or manifest is read. Display/state columns prefer the
   * registered row, while capture status always comes from history metadata.
   */
  listIndexedThreads(options: SavedThreadIndexOptions = {}): SavedThreadIndexPage {
    const order = options.order === 'asc' ? 'asc' : 'desc'
    const conditions: string[] = []
    const params: unknown[] = []

    if (options.spaceID) {
      conditions.push('space_id = ?')
      params.push(options.spaceID)
    }
    if (options.projectID) {
      conditions.push('project_id = ?')
      params.push(options.projectID)
    }
    if (options.harnessID) {
      conditions.push('harness_id = ?')
      params.push(options.harnessID)
    }
    if (options.status) {
      conditions.push('status = ?')
      params.push(options.status)
    }
    if (options.archived === true) {
      conditions.push('archived_at IS NOT NULL')
    } else if (options.archived === false) {
      conditions.push('archived_at IS NULL')
    }
    const search = options.search?.trim().toLowerCase()
    if (search) {
      conditions.push(`(
        instr(lower(COALESCE(title_override, '')), ?) > 0 OR
        instr(lower(COALESCE(adapter_title, '')), ?) > 0 OR
        instr(lower(COALESCE(fallback_title, '')), ?) > 0 OR
        instr(lower(COALESCE(latest_message_preview, '')), ?) > 0 OR
        instr(lower(thread_id), ?) > 0 OR
        instr(lower(COALESCE(harness_thread_id, '')), ?) > 0
      )`)
      for (let index = 0; index < 6; index += 1) params.push(search)
    }
    if (options.cursor) {
      if (order === 'asc') {
        conditions.push('(updated_at > ? OR (updated_at = ? AND thread_id > ?))')
      } else {
        conditions.push('(updated_at < ? OR (updated_at = ? AND thread_id > ?))')
      }
      params.push(options.cursor.updatedAt, options.cursor.updatedAt, options.cursor.threadID)
    }

    const limit =
      options.limit !== undefined && options.limit > 0 ? Math.floor(options.limit) : undefined
    if (options.limit !== undefined && limit === undefined) {
      return { data: [], nextCursor: null }
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''
    const orderBy =
      order === 'asc'
        ? 'ORDER BY updated_at ASC, thread_id ASC'
        : 'ORDER BY updated_at DESC, thread_id ASC'
    const limitClause = limit !== undefined ? 'LIMIT ?' : ''
    if (limit !== undefined) params.push(limit + 1)

    const rows = this.db
      .prepare(
        `WITH saved AS (
           SELECT
             c.id AS thread_id,
             COALESCE(c.harness_id, h.harness_id) AS harness_id,
             COALESCE(c.thread_id, h.harness_thread_id) AS harness_thread_id,
             COALESCE(c.space_id, h.space_id) AS space_id,
             COALESCE(c.project_id, h.project_id) AS project_id,
             COALESCE(c.location_id, h.location_id) AS location_id,
             CASE
               WHEN c.id IS NOT NULL THEN COALESCE(
                 NULLIF(TRIM(loc.directory), ''),
                 NULLIF(TRIM(loc.canonical), ''),
                 NULLIF(TRIM(proj.canonical), ''),
                 h.location_directory
               )
               ELSE h.location_directory
             END AS directory,
             COALESCE(c.harness_project_id, h.harness_project_id) AS harness_project_id,
             COALESCE(c.title_override, h.title_override) AS title_override,
             COALESCE(c.adapter_title, h.adapter_title) AS adapter_title,
             h.fallback_title AS fallback_title,
             COALESCE(c.thread_created_at, h.thread_created_at, h.created_at, 0) AS created_at,
             COALESCE(
               c.thread_updated_at,
               h.thread_updated_at,
               c.thread_created_at,
               h.thread_created_at,
               h.created_at,
               0
             ) AS updated_at,
             COALESCE(c.archived_at, h.archived_at) AS archived_at,
             COALESCE(c.snoozed_at, h.snoozed_at) AS snoozed_at,
             COALESCE(c.inbox_at, h.inbox_at) AS inbox_at,
             COALESCE(c.viewed_at, h.viewed_at) AS viewed_at,
             COALESCE(c.unread_at, h.unread_at) AS unread_at,
             CASE
               WHEN c.id IS NOT NULL THEN c.metadata_json
               ELSE h.thread_metadata_json
             END AS metadata_json,
             COALESCE(h.status, 'pending') AS status,
             h.last_capture_at AS last_capture_at,
             h.last_error AS last_error,
             h.gap AS gap,
             h.message_count AS message_count,
             h.latest_message_preview AS latest_message_preview,
             h.latest_message_author AS latest_message_author,
             COALESCE(c.parent_public_id, p.id, h.parent_id) AS parent_id,
             CASE
               WHEN COALESCE(c.is_fork, 0) = 1 OR COALESCE(h.is_fork, 0) = 1 THEN 1
               ELSE 0
             END AS is_fork
           FROM clara_threads c
           LEFT JOIN history_threads h
             ON h.thread_id = c.id AND h.deleting = 0
           LEFT JOIN clara_threads p
             ON c.parent_thread_id IS NOT NULL
            AND p.harness_id = c.harness_id
            AND p.thread_id = c.parent_thread_id
           LEFT JOIN clara_project_locations loc ON loc.id = c.location_id
           LEFT JOIN clara_projects proj ON proj.id = c.project_id
           WHERE c.id IS NOT NULL
             AND NOT EXISTS (SELECT 1 FROM thread_deletions d WHERE d.public_id = c.id)
           UNION ALL
           SELECT
             h.thread_id,
             h.harness_id,
             h.harness_thread_id,
             h.space_id,
             h.project_id,
             h.location_id,
             h.location_directory,
             h.harness_project_id,
             h.title_override,
             h.adapter_title,
             h.fallback_title,
             COALESCE(h.thread_created_at, h.created_at, 0),
             COALESCE(h.thread_updated_at, h.thread_created_at, h.created_at, 0),
             h.archived_at,
             h.snoozed_at,
             h.inbox_at,
             h.viewed_at,
             h.unread_at,
             h.thread_metadata_json,
             h.status,
             h.last_capture_at,
             h.last_error,
             h.gap,
             h.message_count,
             h.latest_message_preview,
             h.latest_message_author,
             h.parent_id,
             h.is_fork
           FROM history_threads h
           WHERE h.deleting = 0
             AND NOT EXISTS (
               SELECT 1 FROM clara_threads c WHERE c.id = h.thread_id
             )
             AND NOT EXISTS (
               SELECT 1 FROM thread_deletions d WHERE d.public_id = h.thread_id
             )
         )
         SELECT * FROM saved
         ${where}
         ${orderBy}
         ${limitClause}`
      )
      .all(...params) as SavedThreadIndexSqlRow[]

    const hasMore = limit !== undefined && rows.length > limit
    const selected = hasMore && limit !== undefined ? rows.slice(0, limit) : rows
    const last = selected[selected.length - 1]
    const nextCursor =
      hasMore && last ? { updatedAt: last.updated_at, threadID: last.thread_id } : null
    return {
      data: selected.map(indexRowFromSql),
      nextCursor,
    }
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
           parent_id = COALESCE(?, parent_id),
           is_fork = CASE WHEN ? = 1 THEN 1 ELSE is_fork END,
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
        snapshot.parentID ?? null,
        snapshot.isFork ? 1 : 0,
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
