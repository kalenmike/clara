import { randomUUID } from 'node:crypto'
import type { ClaraCaseActor, ClaraCaseSourceThread } from '@clara/api-contract'
import type { ClaraDatabase } from '../store/database.ts'

export type CaseView = 'open' | 'archived'

export type CaseRecord = {
  id: string
  spaceID: string
  name: string
  description: string
  createdBy: ClaraCaseActor
  createdAt: number
  updatedAt: number
  archivedAt?: number
}

export type CaseThreadLink = {
  caseID: string
  harnessID: string
  threadID: string
  createdAt: number
}

export type CaseLogRecord = {
  id: string
  caseID: string
  body: string
  category: string
  createdBy: ClaraCaseActor
  sourceThread?: ClaraCaseSourceThread
  createdAt: number
  updatedAt: number
}

export type CreateCaseRecordInput = {
  spaceID: string
  name: string
  description: string
  createdBy: ClaraCaseActor
  threads?: readonly { harnessID: string; threadID: string }[]
  now?: number
}

export type UpdateCaseRecordInput = {
  name?: string
  description?: string
}

export type CreateCaseLogInput = {
  caseID: string
  body: string
  category: string
  createdBy: ClaraCaseActor
  sourceThread?: ClaraCaseSourceThread
  now?: number
}

export type UpdateCaseLogInput = {
  category?: string
  body?: string
}

type CaseRow = {
  id: string
  space_id: string
  name: string
  description: string
  created_by_kind: string
  created_by_id: string
  created_by_name: string
  created_at: number
  updated_at: number
  archived_at: number | null
}

type CaseThreadRow = {
  case_id: string
  harness_id: string
  thread_id: string
  created_at: number
}

type CaseLogRow = {
  id: string
  case_id: string
  body: string
  category: string
  author_kind: string
  author_id: string
  author_name: string
  source_harness_id: string | null
  source_thread_id: string | null
  source_thread_title: string | null
  source_thread_archived: number | null
  created_at: number
  updated_at: number
}

const CASE_COLUMNS = `
  id, space_id, name, description, created_by_kind, created_by_id, created_by_name,
  created_at, updated_at, archived_at
`

const CASE_THREAD_COLUMNS = `
  case_id, harness_id, thread_id, created_at
`

const CASE_LOG_COLUMNS = `
  id, case_id, body, category, author_kind, author_id, author_name,
  source_harness_id, source_thread_id, source_thread_title, source_thread_archived,
  created_at, updated_at
`

/** Durable, hub-owned Cases: explicit thread links and attributed log entries. */
export class CaseStore {
  private readonly db: ClaraDatabase

  constructor(db: ClaraDatabase) {
    this.db = db
  }

  create(input: CreateCaseRecordInput): CaseRecord {
    const id = `case_${randomUUID().replaceAll('-', '')}`
    const now = input.now ?? Date.now()
    const write = this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO clara_cases
             (id, space_id, name, description, created_by_kind, created_by_id,
              created_by_name, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          id,
          input.spaceID,
          input.name,
          input.description,
          input.createdBy.kind,
          input.createdBy.id,
          input.createdBy.name,
          now,
          now
        )
      const insertLink = this.db.prepare(
        `INSERT INTO clara_case_threads (case_id, harness_id, thread_id, created_at)
         VALUES (?, ?, ?, ?)`
      )
      for (const thread of uniqueRefs(input.threads ?? [])) {
        insertLink.run(id, thread.harnessID, thread.threadID, now)
      }
    })
    write()
    const record = this.get(id)
    if (!record) throw new Error(`The Case ${id} was not saved`)
    return record
  }

  get(caseID: string): CaseRecord | undefined {
    const row = this.db
      .prepare(`SELECT ${CASE_COLUMNS} FROM clara_cases WHERE id = ?`)
      .get(caseID) as CaseRow | undefined
    return row ? caseFromRow(row) : undefined
  }

  list(options: { spaceID?: string; view?: CaseView; limit?: number } = {}): CaseRecord[] {
    const clauses: string[] = []
    const params: Array<string | number> = []
    if (options.spaceID !== undefined) {
      clauses.push('space_id = ?')
      params.push(options.spaceID)
    }
    if ((options.view ?? 'open') === 'archived') {
      clauses.push('archived_at IS NOT NULL')
    } else {
      clauses.push('archived_at IS NULL')
    }
    const where = `WHERE ${clauses.join(' AND ')}`
    const limit = options.limit !== undefined ? ' LIMIT ?' : ''
    if (options.limit !== undefined) {
      params.push(Math.max(0, Math.trunc(options.limit)))
    }
    const rows = this.db
      .prepare(
        `SELECT ${CASE_COLUMNS}
           FROM clara_cases
           ${where}
          ORDER BY updated_at DESC, created_at DESC, id ASC${limit}`
      )
      .all(...params) as CaseRow[]
    return rows.map(caseFromRow)
  }

  update(caseID: string, patch: UpdateCaseRecordInput): CaseRecord | undefined {
    const existing = this.get(caseID)
    if (!existing) return undefined
    const name = patch.name ?? existing.name
    const description = patch.description ?? existing.description
    this.db
      .prepare(
        `UPDATE clara_cases
            SET name = ?, description = ?, updated_at = ?
          WHERE id = ?`
      )
      .run(name, description, Date.now(), caseID)
    return this.get(caseID)
  }

  setArchived(caseID: string, archivedAt: number | null): CaseRecord | undefined {
    const existing = this.get(caseID)
    if (!existing) return undefined
    if ((existing.archivedAt ?? null) === archivedAt) return existing
    this.db
      .prepare(
        `UPDATE clara_cases
            SET archived_at = ?, updated_at = ?
          WHERE id = ?`
      )
      .run(archivedAt, Date.now(), caseID)
    return this.get(caseID)
  }

  remove(caseID: string): boolean {
    return this.db.prepare('DELETE FROM clara_cases WHERE id = ?').run(caseID).changes > 0
  }

  listThreadLinks(caseID: string): CaseThreadLink[] {
    const rows = this.db
      .prepare(
        `SELECT ${CASE_THREAD_COLUMNS}
           FROM clara_case_threads
          WHERE case_id = ?
          ORDER BY created_at ASC, harness_id ASC, thread_id ASC`
      )
      .all(caseID) as CaseThreadRow[]
    return rows.map((row) => ({
      caseID: row.case_id,
      harnessID: row.harness_id,
      threadID: row.thread_id,
      createdAt: row.created_at,
    }))
  }

  addThreadLinks(caseID: string, refs: readonly { harnessID: string; threadID: string }[]): number {
    const unique = uniqueRefs(refs)
    if (unique.length === 0) return 0
    const write = this.db.transaction(() => {
      const insert = this.db.prepare(
        `INSERT OR IGNORE INTO clara_case_threads (case_id, harness_id, thread_id, created_at)
         VALUES (?, ?, ?, ?)`
      )
      const now = Date.now()
      let added = 0
      for (const thread of unique) {
        added += insert.run(caseID, thread.harnessID, thread.threadID, now).changes
      }
      if (added > 0) {
        this.db.prepare('UPDATE clara_cases SET updated_at = ? WHERE id = ?').run(now, caseID)
      }
      return added
    })
    return write()
  }

  removeThreadLink(caseID: string, harnessID: string, threadID: string): boolean {
    const write = this.db.transaction(() => {
      const removed =
        this.db
          .prepare(
            `DELETE FROM clara_case_threads
              WHERE case_id = ? AND harness_id = ? AND thread_id = ?`
          )
          .run(caseID, harnessID, threadID).changes > 0
      if (removed) {
        this.db
          .prepare('UPDATE clara_cases SET updated_at = ? WHERE id = ?')
          .run(Date.now(), caseID)
      }
      return removed
    })
    return write()
  }

  /** Threads on one harness explicitly linked to an open Case. */
  openLinkedThreadIds(harnessID: string): string[] {
    const rows = this.db
      .prepare(
        `SELECT DISTINCT t.thread_id
           FROM clara_case_threads t
           JOIN clara_cases c ON c.id = t.case_id
          WHERE t.harness_id = ? AND c.archived_at IS NULL`
      )
      .all(harnessID) as Array<{ thread_id: string }>
    return rows.map((row) => row.thread_id)
  }

  isThreadLinked(harnessID: string, threadID: string): boolean {
    return (
      this.db
        .prepare('SELECT 1 FROM clara_case_threads WHERE harness_id = ? AND thread_id = ? LIMIT 1')
        .get(harnessID, threadID) !== undefined
    )
  }

  /** Remove every explicit link to a thread that was deleted from the hub. */
  removeLinksForThread(harnessID: string, threadID: string): number {
    return this.db
      .prepare('DELETE FROM clara_case_threads WHERE harness_id = ? AND thread_id = ?')
      .run(harnessID, threadID).changes
  }

  listLogs(caseID: string): CaseLogRecord[] {
    const rows = this.db
      .prepare(
        `SELECT ${CASE_LOG_COLUMNS}
           FROM clara_case_logs
          WHERE case_id = ?
          ORDER BY created_at ASC, rowid ASC`
      )
      .all(caseID) as CaseLogRow[]
    return rows.map(logFromRow)
  }

  countLogs(caseID: string): number {
    const row = this.db
      .prepare('SELECT COUNT(*) AS count FROM clara_case_logs WHERE case_id = ?')
      .get(caseID) as { count: number }
    return row.count
  }

  createLog(input: CreateCaseLogInput): CaseLogRecord {
    const id = `log_${randomUUID().replaceAll('-', '')}`
    const now = input.now ?? Date.now()
    const write = this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO clara_case_logs
             (id, case_id, body, category, author_kind, author_id, author_name,
              source_harness_id, source_thread_id, source_thread_title, source_thread_archived,
              created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          id,
          input.caseID,
          input.body,
          input.category,
          input.createdBy.kind,
          input.createdBy.id,
          input.createdBy.name,
          input.sourceThread?.harnessID ?? null,
          input.sourceThread?.threadID ?? null,
          input.sourceThread?.title ?? null,
          input.sourceThread?.archived === undefined ? null : input.sourceThread.archived ? 1 : 0,
          now,
          now
        )
      this.db.prepare('UPDATE clara_cases SET updated_at = ? WHERE id = ?').run(now, input.caseID)
    })
    write()
    const record = this.getLog(input.caseID, id)
    if (!record) throw new Error(`The Case log ${id} was not saved`)
    return record
  }

  getLog(caseID: string, logID: string): CaseLogRecord | undefined {
    const row = this.db
      .prepare(
        `SELECT ${CASE_LOG_COLUMNS}
           FROM clara_case_logs
          WHERE case_id = ? AND id = ?`
      )
      .get(caseID, logID) as CaseLogRow | undefined
    return row ? logFromRow(row) : undefined
  }

  updateLog(caseID: string, logID: string, patch: UpdateCaseLogInput): CaseLogRecord | undefined {
    const existing = this.getLog(caseID, logID)
    if (!existing) return undefined
    const category = patch.category ?? existing.category
    const body = patch.body ?? existing.body
    const now = Date.now()
    const write = this.db.transaction(() => {
      this.db
        .prepare(
          `UPDATE clara_case_logs
              SET category = ?, body = ?, updated_at = ?
            WHERE case_id = ? AND id = ?`
        )
        .run(category, body, now, caseID, logID)
      this.db.prepare('UPDATE clara_cases SET updated_at = ? WHERE id = ?').run(now, caseID)
    })
    write()
    return this.getLog(caseID, logID)
  }

  deleteLog(caseID: string, logID: string): boolean {
    const write = this.db.transaction(() => {
      const removed =
        this.db
          .prepare('DELETE FROM clara_case_logs WHERE case_id = ? AND id = ?')
          .run(caseID, logID).changes > 0
      if (removed) {
        this.db
          .prepare('UPDATE clara_cases SET updated_at = ? WHERE id = ?')
          .run(Date.now(), caseID)
      }
      return removed
    })
    return write()
  }
}

function uniqueRefs(
  refs: readonly { harnessID: string; threadID: string }[]
): Array<{ harnessID: string; threadID: string }> {
  const seen = new Set<string>()
  const unique: Array<{ harnessID: string; threadID: string }> = []
  for (const ref of refs) {
    const key = `${ref.harnessID}\u0000${ref.threadID}`
    if (seen.has(key)) continue
    seen.add(key)
    unique.push({ harnessID: ref.harnessID, threadID: ref.threadID })
  }
  return unique
}

function caseFromRow(row: CaseRow): CaseRecord {
  return {
    id: row.id,
    spaceID: row.space_id,
    name: row.name,
    description: row.description,
    createdBy: actorFromColumns(row.created_by_kind, row.created_by_id, row.created_by_name),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(row.archived_at === null ? {} : { archivedAt: row.archived_at }),
  }
}

function logFromRow(row: CaseLogRow): CaseLogRecord {
  const sourceThread =
    row.source_harness_id !== null && row.source_thread_id !== null
      ? {
          harnessID: row.source_harness_id,
          threadID: row.source_thread_id,
          ...(row.source_thread_title ? { title: row.source_thread_title } : {}),
          ...(row.source_thread_archived === null
            ? {}
            : { archived: row.source_thread_archived === 1 }),
        }
      : undefined
  return {
    id: row.id,
    caseID: row.case_id,
    body: row.body,
    category: row.category,
    createdBy: actorFromColumns(row.author_kind, row.author_id, row.author_name),
    ...(sourceThread ? { sourceThread } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function actorFromColumns(kind: string, id: string, name: string): ClaraCaseActor {
  return {
    kind: kind === 'agent' ? 'agent' : 'human',
    id,
    name,
  }
}
