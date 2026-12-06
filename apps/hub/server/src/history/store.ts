import {
  claraThreadMessageSchema,
  type ClaraThread,
  type ClaraThreadMessage,
} from '@clara/api-contract'
import type { HistoryDatabase } from './database.ts'

export type HistoryThreadStatus = 'live' | 'partial' | 'complete'
export type HistoryThreadSource =
  'live' | 'settle' | 'archive' | 'disconnect' | 'backfill' | 'delete'

export type HistoryThreadInput = {
  /** The public thread UUID from `clara_threads`. */
  thread: ClaraThread
  harnessID: string
  harnessThreadID: string
  harnessKind?: string
  harnessLabel?: string
  /** Public UUID of the parent thread, when the harness reports one. */
  parentID?: string
  /** Public UUID of the root thread in a sub-agent tree. */
  rootID?: string
  capturedAt: number
  source: HistoryThreadSource
  status: HistoryThreadStatus
  contentHash?: string
  truncated?: boolean
}

export type HistoryThreadRecord = {
  id: string
  harnessID: string
  harnessThreadID: string
  harnessKind?: string
  harnessLabel?: string
  spaceID?: string
  projectID?: string
  harnessProjectID?: string
  location?: ClaraThread['location']
  parentID?: string
  rootID?: string
  title?: string
  agent?: string
  model?: ClaraThread['model']
  outcome?: ClaraThread['outcome']
  createdAt?: number
  updatedAt?: number
  idleAt?: number
  archivedAt?: number
  capturedAt: number
  source: HistoryThreadSource
  status: HistoryThreadStatus
  messageCount: number
  truncated: boolean
  cost?: number
  tokens?: ClaraThread['tokens']
  contentHash?: string
  lastMessageID?: string
  lastMessageAt?: number
  exportedAt?: number
  lastExportID?: string
}

export type HistoryListFilter = {
  spaceID?: string
  projectID?: string
  harnessID?: string
  status?: HistoryThreadStatus
  /** Include only rows with a completed export. */
  exported?: boolean
  limit?: number
}

export type HistoryMessagePage = {
  data: ClaraThreadMessage[]
  cursor: { previous: string | null; next: string | null }
}

export type HistoryExportStatus = 'writing' | 'written' | 'cleared' | 'failed'

export type HistoryExportInput = {
  id: string
  createdAt: number
  status: HistoryExportStatus
  scope: Record<string, unknown>
}

export type HistoryExportRecord = {
  id: string
  createdAt: number
  completedAt?: number
  status: HistoryExportStatus
  scope: Record<string, unknown>
  path?: string
  bytes?: number
  sha256?: string
  threadCount: number
  messageCount: number
  error?: string
}

type ThreadRow = {
  id: string
  harness_id: string
  harness_thread_id: string
  harness_kind: string | null
  harness_label: string | null
  space_id: string | null
  project_id: string | null
  harness_project_id: string | null
  location_json: string | null
  parent_id: string | null
  root_id: string | null
  title: string | null
  agent: string | null
  model_json: string | null
  outcome: string | null
  created_at: number | null
  updated_at: number | null
  idle_at: number | null
  archived_at: number | null
  captured_at: number
  source: string
  status: string
  message_count: number
  truncated: number
  cost: number | null
  tokens_json: string | null
  content_hash: string | null
  last_message_id: string | null
  last_message_at: number | null
  exported_at: number | null
  last_export_id: string | null
}

type ExportRow = {
  id: string
  created_at: number
  completed_at: number | null
  status: string
  scope_json: string
  path: string | null
  bytes: number | null
  sha256: string | null
  thread_count: number
  message_count: number
  error: string | null
}

/** Durable thread history. No foreign keys point back at the hub database. */
export class HistoryStore {
  private readonly db: HistoryDatabase

  constructor(db: HistoryDatabase) {
    this.db = db
  }

  upsertThread(input: HistoryThreadInput): void {
    const thread = input.thread
    const now = input.capturedAt
    this.db
      .prepare(
        `INSERT INTO history_threads (
           id, harness_id, harness_thread_id, harness_kind, harness_label,
           space_id, project_id, harness_project_id, location_json,
           parent_id, root_id, title, agent, model_json,
           outcome, created_at, updated_at, idle_at, archived_at, captured_at,
           source, status, truncated, cost, tokens_json, content_hash, last_message_id,
           last_message_at, schema_version
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
         ON CONFLICT(id) DO UPDATE SET
           harness_id = excluded.harness_id,
           harness_thread_id = excluded.harness_thread_id,
           harness_kind = COALESCE(excluded.harness_kind, history_threads.harness_kind),
           harness_label = COALESCE(excluded.harness_label, history_threads.harness_label),
           space_id = COALESCE(excluded.space_id, history_threads.space_id),
           project_id = COALESCE(excluded.project_id, history_threads.project_id),
           harness_project_id = COALESCE(
             excluded.harness_project_id,
             history_threads.harness_project_id
           ),
           location_json = COALESCE(excluded.location_json, history_threads.location_json),
           parent_id = COALESCE(excluded.parent_id, history_threads.parent_id),
           root_id = COALESCE(excluded.root_id, history_threads.root_id),
           title = COALESCE(excluded.title, history_threads.title),
           agent = COALESCE(excluded.agent, history_threads.agent),
           model_json = COALESCE(excluded.model_json, history_threads.model_json),
           outcome = COALESCE(excluded.outcome, history_threads.outcome),
           created_at = COALESCE(history_threads.created_at, excluded.created_at),
           updated_at = MAX(
             COALESCE(history_threads.updated_at, 0),
             COALESCE(excluded.updated_at, 0)
           ),
           idle_at = COALESCE(excluded.idle_at, history_threads.idle_at),
           archived_at = COALESCE(excluded.archived_at, history_threads.archived_at),
           captured_at = MAX(history_threads.captured_at, excluded.captured_at),
           source = excluded.source,
           status = excluded.status,
           truncated = excluded.truncated,
           cost = COALESCE(excluded.cost, history_threads.cost),
           tokens_json = COALESCE(excluded.tokens_json, history_threads.tokens_json),
           content_hash = COALESCE(excluded.content_hash, history_threads.content_hash)`
      )
      .run(
        thread.id,
        input.harnessID,
        input.harnessThreadID,
        input.harnessKind ?? null,
        input.harnessLabel ?? null,
        thread.spaceID ?? null,
        thread.projectID ?? null,
        thread.harnessProjectID ?? null,
        thread.location ? JSON.stringify(thread.location) : null,
        input.parentID ?? null,
        input.rootID ?? null,
        thread.title ?? null,
        thread.agent ?? null,
        thread.model ? JSON.stringify(thread.model) : null,
        thread.outcome ?? null,
        thread.time.created ?? null,
        thread.time.updated ?? null,
        thread.time.idle ?? null,
        thread.time.archived ?? null,
        now,
        input.source,
        input.status,
        input.truncated ? 1 : 0,
        thread.cost ?? null,
        thread.tokens ? JSON.stringify(thread.tokens) : null,
        input.contentHash ?? null,
        null,
        null
      )
  }

  thread(id: string): HistoryThreadRecord | undefined {
    const row = this.db.prepare('SELECT * FROM history_threads WHERE id = ?').get(id) as
      ThreadRow | undefined
    return row ? toThreadRecord(row) : undefined
  }

  threadByHarness(harnessID: string, harnessThreadID: string): HistoryThreadRecord | undefined {
    const row = this.db
      .prepare('SELECT * FROM history_threads WHERE harness_id = ? AND harness_thread_id = ?')
      .get(harnessID, harnessThreadID) as ThreadRow | undefined
    return row ? toThreadRecord(row) : undefined
  }

  /** Every complete thread with messages, bounded for one export pass. */
  listForExport(filter: Omit<HistoryListFilter, 'status' | 'limit'> = {}): HistoryThreadRecord[] {
    const clauses: string[] = ["status = 'complete'", 'message_count > 0']
    const values: unknown[] = []
    if (filter.spaceID) {
      clauses.push('space_id = ?')
      values.push(filter.spaceID)
    }
    if (filter.projectID) {
      clauses.push('project_id = ?')
      values.push(filter.projectID)
    }
    if (filter.harnessID) {
      clauses.push('harness_id = ?')
      values.push(filter.harnessID)
    }
    const rows = this.db
      .prepare(
        `SELECT * FROM history_threads
          WHERE ${clauses.join(' AND ')}
          ORDER BY COALESCE(updated_at, captured_at) ASC, id ASC
          LIMIT 10000`
      )
      .all(...values) as ThreadRow[]
    return rows.map(toThreadRecord)
  }

  exportThread(
    exportID: string,
    threadID: string
  ): { path: string; messageCount: number; lastSeq: number } | undefined {
    const row = this.db
      .prepare(
        `SELECT path, message_count, last_seq FROM history_export_threads
          WHERE export_id = ? AND thread_id = ?`
      )
      .get(exportID, threadID) as
      { path: string; message_count: number; last_seq: number } | undefined
    return row
      ? { path: row.path, messageCount: row.message_count, lastSeq: row.last_seq }
      : undefined
  }

  listExportThreads(
    exportID: string
  ): Array<{ threadID: string; path: string; messageCount: number; lastSeq: number }> {
    const rows = this.db
      .prepare(
        `SELECT thread_id, path, message_count, last_seq FROM history_export_threads
          WHERE export_id = ? ORDER BY thread_id ASC`
      )
      .all(exportID) as Array<{
      thread_id: string
      path: string
      message_count: number
      last_seq: number
    }>
    return rows.map((row) => ({
      threadID: row.thread_id,
      path: row.path,
      messageCount: row.message_count,
      lastSeq: row.last_seq,
    }))
  }

  list(filter: HistoryListFilter = {}): HistoryThreadRecord[] {
    const clauses: string[] = []
    const values: unknown[] = []
    if (filter.spaceID) {
      clauses.push('space_id = ?')
      values.push(filter.spaceID)
    }
    if (filter.projectID) {
      clauses.push('project_id = ?')
      values.push(filter.projectID)
    }
    if (filter.harnessID) {
      clauses.push('harness_id = ?')
      values.push(filter.harnessID)
    }
    if (filter.status) {
      clauses.push('status = ?')
      values.push(filter.status)
    }
    if (filter.exported !== undefined) {
      clauses.push(filter.exported ? 'exported_at IS NOT NULL' : 'exported_at IS NULL')
    }
    const limit = Math.max(1, Math.min(500, Math.trunc(filter.limit ?? 200)))
    values.push(limit)
    const rows = this.db
      .prepare(
        `SELECT * FROM history_threads
          ${clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : ''}
          ORDER BY COALESCE(updated_at, captured_at) DESC, id ASC
          LIMIT ?`
      )
      .all(...values) as ThreadRow[]
    return rows.map(toThreadRecord)
  }

  upsertMessages(
    threadID: string,
    messages: readonly ClaraThreadMessage[],
    updatedAt = Date.now()
  ): void {
    if (messages.length === 0) {
      this.refreshMessageStats(threadID)
      return
    }
    const insert = this.db.prepare(
      `INSERT INTO history_messages (
         thread_id, message_id, type, created_at, text, message_json, cost, tokens_json, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(thread_id, message_id) DO UPDATE SET
         type = excluded.type,
         created_at = excluded.created_at,
         text = excluded.text,
         message_json = excluded.message_json,
         cost = excluded.cost,
         tokens_json = excluded.tokens_json,
         updated_at = excluded.updated_at`
    )
    const run = this.db.transaction(() => {
      for (const message of messages) {
        const assistant = message.type === 'assistant' ? message : undefined
        insert.run(
          threadID,
          message.id,
          message.type,
          message.time.created,
          messageText(message),
          JSON.stringify(message),
          assistant?.cost ?? null,
          assistant?.tokens ? JSON.stringify(assistant.tokens) : null,
          updatedAt
        )
      }
      this.refreshMessageStats(threadID)
    })
    run()
  }

  messages(
    threadID: string,
    options: { order?: 'asc' | 'desc'; limit?: number; cursor?: string } = {}
  ): HistoryMessagePage {
    const order = options.order ?? 'desc'
    const limit = Math.max(1, Math.min(500, Math.trunc(options.limit ?? 100)))
    const cursor = parseCursor(options.cursor)
    const rows = this.db
      .prepare(
        order === 'desc'
          ? `SELECT seq, message_json FROM history_messages
              WHERE thread_id = ? ${cursor === undefined ? '' : 'AND seq < ?'}
              ORDER BY seq DESC LIMIT ?`
          : `SELECT seq, message_json FROM history_messages
              WHERE thread_id = ? ${cursor === undefined ? '' : 'AND seq > ?'}
              ORDER BY seq ASC LIMIT ?`
      )
      .all(...(cursor === undefined ? [threadID, limit] : [threadID, cursor, limit])) as Array<{
      seq: number
      message_json: string
    }>
    const data = rows.map((row) => parseMessage(row.message_json))
    const next = rows.length >= limit ? String(rows[rows.length - 1]?.seq) : null
    return { data, cursor: { previous: null, next } }
  }

  /** Every stored message for one thread, oldest first, for an export. */
  allMessages(threadID: string): Array<{ seq: number; message: ClaraThreadMessage }> {
    const rows = this.db
      .prepare(
        `SELECT seq, message_json FROM history_messages
          WHERE thread_id = ? ORDER BY seq ASC`
      )
      .all(threadID) as Array<{ seq: number; message_json: string }>
    return rows.map((row) => ({ seq: row.seq, message: parseMessage(row.message_json) }))
  }

  maxSeq(threadID: string): number {
    const row = this.db
      .prepare('SELECT COALESCE(MAX(seq), 0) AS value FROM history_messages WHERE thread_id = ?')
      .get(threadID) as { value: number }
    return row.value
  }

  deleteMessages(threadID: string): void {
    this.db.prepare('DELETE FROM history_messages WHERE thread_id = ?').run(threadID)
    this.refreshMessageStats(threadID)
  }

  /** Replace the transcript after a retraction or compaction rewrote it. */
  replaceMessages(
    threadID: string,
    messages: readonly ClaraThreadMessage[],
    updatedAt = Date.now()
  ): void {
    this.db.transaction(() => {
      this.db.prepare('DELETE FROM history_messages WHERE thread_id = ?').run(threadID)
      this.upsertMessages(threadID, messages, updatedAt)
    })()
  }

  /** Move every still-live capture for one harness to partial on disconnect. */
  markHarnessPartial(harnessID: string): void {
    this.db
      .prepare(
        `UPDATE history_threads
            SET status = 'partial', source = 'disconnect'
          WHERE harness_id = ? AND status = 'live'`
      )
      .run(harnessID)
  }

  /** The hub restarted, so no in-memory capture is still live. */
  markLivePartial(): void {
    this.db
      .prepare(
        `UPDATE history_threads
            SET status = 'partial', source = 'disconnect'
          WHERE status = 'live'`
      )
      .run()
  }

  deleteThread(threadID: string): void {
    this.db.prepare('DELETE FROM history_threads WHERE id = ?').run(threadID)
  }

  /** Delete one retained thread and every retained descendant. */
  deleteTree(threadID: string): void {
    this.db.transaction(() => {
      this.db
        .prepare(
          `WITH RECURSIVE tree(id) AS (
             SELECT id FROM history_threads WHERE id = ?
             UNION ALL
             SELECT child.id FROM history_threads child JOIN tree ON child.parent_id = tree.id
           )
           DELETE FROM history_threads WHERE id IN (SELECT id FROM tree)`
        )
        .run(threadID)
    })()
  }

  deleteForSpace(spaceID: string): void {
    this.db.prepare('DELETE FROM history_threads WHERE space_id = ?').run(spaceID)
  }

  deleteForProject(projectID: string): void {
    this.db.prepare('DELETE FROM history_threads WHERE project_id = ?').run(projectID)
  }

  deleteForHarness(harnessID: string): void {
    this.db.prepare('DELETE FROM history_threads WHERE harness_id = ?').run(harnessID)
  }

  markExported(
    threadID: string,
    exportID: string,
    exportedAt: number,
    watermark?: { lastMessageID?: string; lastMessageAt?: number }
  ): void {
    this.db
      .prepare(
        `UPDATE history_threads
            SET exported_at = ?, last_export_id = ?,
                last_message_id = COALESCE(?, last_message_id),
                last_message_at = COALESCE(?, last_message_at)
          WHERE id = ?`
      )
      .run(
        exportedAt,
        exportID,
        watermark?.lastMessageID ?? null,
        watermark?.lastMessageAt ?? null,
        threadID
      )
  }

  /** Clear the messages after a verified export but keep the tombstone and watermark. */
  /** Clear every exported transcript in one transaction after the files verify. */
  clearExported(
    exportID: string,
    exportedAt: number,
    threads: ReadonlyArray<{
      threadID: string
      lastMessageID?: string
      lastMessageAt?: number
    }>
  ): void {
    const clear = this.db.prepare('DELETE FROM history_messages WHERE thread_id = ?')
    const update = this.db.prepare(
      `UPDATE history_threads
          SET message_count = 0, exported_at = ?, last_export_id = ?,
              last_message_id = COALESCE(?, last_message_id),
              last_message_at = COALESCE(?, last_message_at)
        WHERE id = ?`
    )
    this.db.transaction(() => {
      for (const item of threads) {
        clear.run(item.threadID)
        update.run(
          exportedAt,
          exportID,
          item.lastMessageID ?? null,
          item.lastMessageAt ?? null,
          item.threadID
        )
      }
    })()
  }

  clearMessages(
    threadID: string,
    exportID: string,
    exportedAt: number,
    watermark?: { lastMessageID?: string; lastMessageAt?: number }
  ): void {
    this.db.transaction(() => {
      this.db.prepare('DELETE FROM history_messages WHERE thread_id = ?').run(threadID)
      this.db
        .prepare(
          `UPDATE history_threads
              SET message_count = 0, exported_at = ?, last_export_id = ?,
                  last_message_id = COALESCE(?, last_message_id),
                  last_message_at = COALESCE(?, last_message_at)
            WHERE id = ?`
        )
        .run(
          exportedAt,
          exportID,
          watermark?.lastMessageID ?? null,
          watermark?.lastMessageAt ?? null,
          threadID
        )
    })()
  }

  vacuum(): void {
    this.db.exec('VACUUM')
  }

  createExport(input: HistoryExportInput): HistoryExportRecord {
    this.db
      .prepare(
        `INSERT INTO history_exports (
           id, created_at, status, scope_json, thread_count, message_count
         ) VALUES (?, ?, ?, ?, 0, 0)`
      )
      .run(input.id, input.createdAt, input.status, JSON.stringify(input.scope))
    return this.export(input.id) as HistoryExportRecord
  }

  updateExport(
    id: string,
    patch: {
      status?: HistoryExportStatus
      completedAt?: number
      path?: string
      bytes?: number
      sha256?: string
      threadCount?: number
      messageCount?: number
      error?: string
    }
  ): void {
    const current = this.export(id)
    if (!current) throw new Error(`Unknown history export ${id}`)
    this.db
      .prepare(
        `UPDATE history_exports
            SET status = ?, completed_at = ?, path = ?, bytes = ?, sha256 = ?,
                thread_count = ?, message_count = ?, error = ?
          WHERE id = ?`
      )
      .run(
        patch.status ?? current.status,
        patch.completedAt ?? current.completedAt ?? null,
        patch.path ?? current.path ?? null,
        patch.bytes ?? current.bytes ?? null,
        patch.sha256 ?? current.sha256 ?? null,
        patch.threadCount ?? current.threadCount,
        patch.messageCount ?? current.messageCount,
        patch.error ?? current.error ?? null,
        id
      )
  }

  export(id: string): HistoryExportRecord | undefined {
    const row = this.db.prepare('SELECT * FROM history_exports WHERE id = ?').get(id) as
      ExportRow | undefined
    return row ? toExportRecord(row) : undefined
  }

  listExports(limit = 50): HistoryExportRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM history_exports ORDER BY created_at DESC LIMIT ?')
      .all(Math.max(1, Math.min(500, Math.trunc(limit)))) as ExportRow[]
    return rows.map(toExportRecord)
  }

  deleteExportThreads(exportID: string): void {
    this.db.prepare('DELETE FROM history_export_threads WHERE export_id = ?').run(exportID)
  }

  addExportThread(input: {
    exportID: string
    threadID: string
    path: string
    messageCount: number
    lastSeq: number
    createdAt: number
  }): void {
    this.db
      .prepare(
        `INSERT INTO history_export_threads (
           export_id, thread_id, path, message_count, last_seq, created_at
         ) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(export_id, thread_id) DO UPDATE SET
           path = excluded.path,
           message_count = excluded.message_count,
           last_seq = excluded.last_seq`
      )
      .run(
        input.exportID,
        input.threadID,
        input.path,
        input.messageCount,
        input.lastSeq,
        input.createdAt
      )
  }

  private refreshMessageStats(threadID: string): void {
    const count = this.db
      .prepare('SELECT COUNT(*) AS value FROM history_messages WHERE thread_id = ?')
      .get(threadID) as { value: number }
    const last = this.db
      .prepare(
        `SELECT message_id, created_at FROM history_messages
          WHERE thread_id = ? ORDER BY created_at DESC, seq DESC LIMIT 1`
      )
      .get(threadID) as { message_id: string; created_at: number } | undefined
    this.db
      .prepare(
        `UPDATE history_threads
            SET message_count = ?, last_message_id = ?, last_message_at = ?
          WHERE id = ?`
      )
      .run(count.value, last?.message_id ?? null, last?.created_at ?? null, threadID)
  }
}

function toThreadRecord(row: ThreadRow): HistoryThreadRecord {
  return {
    id: row.id,
    harnessID: row.harness_id,
    harnessThreadID: row.harness_thread_id,
    ...(row.harness_kind ? { harnessKind: row.harness_kind } : {}),
    ...(row.harness_label ? { harnessLabel: row.harness_label } : {}),
    ...(row.space_id ? { spaceID: row.space_id } : {}),
    ...(row.project_id ? { projectID: row.project_id } : {}),
    ...(row.harness_project_id ? { harnessProjectID: row.harness_project_id } : {}),
    ...(row.location_json
      ? { location: parseObject(row.location_json) as ClaraThread['location'] }
      : {}),
    ...(row.parent_id ? { parentID: row.parent_id } : {}),
    ...(row.root_id ? { rootID: row.root_id } : {}),
    ...(row.title ? { title: row.title } : {}),
    ...(row.agent ? { agent: row.agent } : {}),
    ...(row.model_json ? { model: parseObject(row.model_json) as ClaraThread['model'] } : {}),
    ...(isOutcome(row.outcome) ? { outcome: row.outcome } : {}),
    ...(row.created_at !== null ? { createdAt: row.created_at } : {}),
    ...(row.updated_at !== null ? { updatedAt: row.updated_at } : {}),
    ...(row.idle_at !== null ? { idleAt: row.idle_at } : {}),
    ...(row.archived_at !== null ? { archivedAt: row.archived_at } : {}),
    capturedAt: row.captured_at,
    source: isSource(row.source) ? row.source : 'settle',
    status: isStatus(row.status) ? row.status : 'partial',
    messageCount: row.message_count,
    truncated: row.truncated === 1,
    ...(row.cost !== null ? { cost: row.cost } : {}),
    ...(row.tokens_json ? { tokens: parseObject(row.tokens_json) as ClaraThread['tokens'] } : {}),
    ...(row.content_hash ? { contentHash: row.content_hash } : {}),
    ...(row.last_message_id ? { lastMessageID: row.last_message_id } : {}),
    ...(row.last_message_at !== null ? { lastMessageAt: row.last_message_at } : {}),
    ...(row.exported_at !== null ? { exportedAt: row.exported_at } : {}),
    ...(row.last_export_id ? { lastExportID: row.last_export_id } : {}),
  }
}

function toExportRecord(row: ExportRow): HistoryExportRecord {
  return {
    id: row.id,
    createdAt: row.created_at,
    ...(row.completed_at !== null ? { completedAt: row.completed_at } : {}),
    status: isExportStatus(row.status) ? row.status : 'failed',
    scope: parseObject(row.scope_json),
    ...(row.path ? { path: row.path } : {}),
    ...(row.bytes !== null ? { bytes: row.bytes } : {}),
    ...(row.sha256 ? { sha256: row.sha256 } : {}),
    threadCount: row.thread_count,
    messageCount: row.message_count,
    ...(row.error ? { error: row.error } : {}),
  }
}

function parseMessage(value: string): ClaraThreadMessage {
  const result = claraThreadMessageSchema.safeParse(JSON.parse(value) as unknown)
  if (!result.success) throw new Error('Stored history message is invalid')
  return result.data
}

function messageText(message: ClaraThreadMessage): string {
  if (message.type === 'user' || message.type === 'synthetic' || message.type === 'system') {
    return message.text
  }
  if (message.type !== 'assistant') return ''
  return message.content
    .map((part) => (part.type === 'text' || part.type === 'reasoning' ? part.text : ''))
    .filter(Boolean)
    .join('\n')
}

function parseCursor(value: string | undefined): number | undefined {
  if (!value) return undefined
  const parsed = Number.parseInt(value, 10)
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined
}

function parseObject(value: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(value) as unknown
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {}
  } catch {
    return {}
  }
}

function isStatus(value: string): value is HistoryThreadStatus {
  return value === 'live' || value === 'partial' || value === 'complete'
}

function isSource(value: string): value is HistoryThreadSource {
  return (
    value === 'live' ||
    value === 'settle' ||
    value === 'archive' ||
    value === 'disconnect' ||
    value === 'backfill' ||
    value === 'delete'
  )
}

function isOutcome(value: string | null): value is NonNullable<ClaraThread['outcome']> {
  return value === 'succeeded' || value === 'failed' || value === 'interrupted'
}

function isExportStatus(value: string): value is HistoryExportStatus {
  return value === 'writing' || value === 'written' || value === 'cleared' || value === 'failed'
}
