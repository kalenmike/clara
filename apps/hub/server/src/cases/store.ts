import { createHash, randomUUID } from 'node:crypto'
import type { ClaraPlanTodo, ClaraPlanTodoStatus } from '@clara/api-contract'
import type { ClaraDatabase } from '../store/database.ts'

export type CaseStatus = 'draft' | 'active' | 'closed'
export type CaseStage = 'created' | 'tracking' | 'summarizing' | 'closed'
export type CaseRevisionKind = 'intent' | 'current' | 'outcome'
export type CaseThreadRole = 'root' | 'subthread' | 'related'

export type CaseCompletion = {
  completed: number
  total: number
  rate?: number
}

export type CaseRecord = {
  id: string
  /** Absent until a manual draft Case is attached to a primary thread. */
  harnessID?: string
  threadID?: string
  spaceID?: string
  projectID?: string
  title?: string
  status: CaseStatus
  stage: CaseStage
  request: string
  notes: string
  summary?: string
  summaryError?: string
  intentSummary?: string
  outcomeSummary?: string
  completion: CaseCompletion
  plan?: ClaraPlanTodo[]
  planUpdatedAt?: number
  subthreadCount: number
  createdAt: number
  updatedAt: number
  closedAt?: number
  /** The status to restore when a closed Case is reopened. */
  preCloseStatus?: CaseStatus
}

export type CaseThreadRecord = {
  caseID: string
  harnessID: string
  threadID: string
  role: CaseThreadRole
  title?: string
  agent?: string
  status?: string
  completion: CaseCompletion
  todos?: ClaraPlanTodo[]
  todosUnavailable: boolean
  archived: boolean
  createdAt: number
  updatedAt: number
}

export type CaseRevision = {
  id: string
  caseID: string
  kind: CaseRevisionKind
  schemaVersion: number
  summary: string
  intent?: string
  outcome?: string
  comparison?: string
  scope?: string[]
  nonGoals?: string[]
  completed?: string[]
  incomplete?: string[]
  model?: string
  provider?: string
  runID?: string
  state: string
  error?: string
  createdAt: number
}

export type CaseStep = {
  caseID: string
  step: string
  status: string
  error?: string
  startedAt?: number
  finishedAt?: number
}

export type EnsureCaseInput = {
  harnessID: string
  /** The primary (root) thread that owns the Case. */
  threadID: string
  spaceID?: string | null
  projectID?: string | null
  title?: string | null
  request?: string | null
  status?: CaseStatus
  stage?: CaseStage
}

export type CaseIdentityInput = {
  spaceID?: string | null
  projectID?: string | null
  title?: string | null
  request?: string | null
}

export type CaseLifecycleInput = {
  status?: CaseStatus
  stage?: CaseStage
  closedAt?: number | null
}

export type CaseSummaryInput = {
  summary?: string | null
  summaryError?: string | null
  intentSummary?: string | null
  outcomeSummary?: string | null
}

export type EnsureCaseThreadInput = {
  caseID: string
  harnessID: string
  threadID: string
  role: CaseThreadRole
  title?: string | null
  agent?: string | null
  status?: string | null
  completion?: CaseCompletion
  /** `null` clears the stored plan; omit to keep the existing snapshot. */
  todos?: ClaraPlanTodo[] | null
  todosUnavailable?: boolean
  archived?: boolean
  updatedAt?: number
}

export type CaseRevisionInput = {
  id?: string
  caseID: string
  kind: CaseRevisionKind
  schemaVersion: number
  summary: string
  intent?: string | null
  outcome?: string | null
  comparison?: string | null
  scope?: string[] | null
  nonGoals?: string[] | null
  completed?: string[] | null
  incomplete?: string[] | null
  model?: string | null
  provider?: string | null
  runID?: string | null
  state?: string
  error?: string | null
  createdAt?: number
}

export type CaseStepInput = {
  caseID: string
  step: string
  status: string
  error?: string | null
  startedAt?: number | null
  finishedAt?: number | null
}

export type CaseListOptions = {
  spaceID?: string
  status?: CaseStatus
  limit?: number
}

export type CaseDraftInput = {
  title?: string
  notes?: string
  spaceID: string
  projectID: string
}

export type AttachCaseThreadInput = {
  caseID: string
  harnessID: string
  threadID: string
  spaceID?: string
  projectID?: string
}

type CaseRow = {
  id: string
  harness_id: string | null
  thread_id: string | null
  space_id: string | null
  project_id: string | null
  title: string | null
  status: string
  stage: string
  request: string
  notes: string
  summary: string | null
  summary_error: string | null
  intent_summary: string | null
  outcome_summary: string | null
  completion_json: string
  plan_json: string | null
  plan_updated_at: number | null
  subthread_count: number
  created_at: number
  updated_at: number
  closed_at: number | null
  pre_close_status: string | null
}

type CaseThreadRow = {
  case_id: string
  harness_id: string
  thread_id: string
  role: string
  title: string | null
  agent: string | null
  status: string | null
  completion_json: string
  todos_json: string | null
  todos_unavailable: number
  archived: number
  created_at: number
  updated_at: number
}

type CaseRevisionRow = {
  id: string
  case_id: string
  kind: string
  schema_version: number
  summary: string
  intent: string | null
  outcome: string | null
  comparison: string | null
  scope_json: string | null
  non_goals_json: string | null
  completed_json: string | null
  incomplete_json: string | null
  model: string | null
  provider: string | null
  run_id: string | null
  state: string
  error: string | null
  created_at: number
}

type CaseStepRow = {
  case_id: string
  step: string
  status: string
  error: string | null
  started_at: number | null
  finished_at: number | null
}

const CASE_COLUMNS = `
  id, harness_id, thread_id, space_id, project_id, title, status, stage,
  request, notes, summary, summary_error, intent_summary, outcome_summary,
  completion_json, plan_json, plan_updated_at, subthread_count,
  created_at, updated_at, closed_at, pre_close_status
`

const CASE_THREAD_COLUMNS = `
  case_id, harness_id, thread_id, role, title, agent, status,
  completion_json, todos_json, todos_unavailable, archived,
  created_at, updated_at
`

const CASE_REVISION_COLUMNS = `
  id, case_id, kind, schema_version, summary, intent, outcome, comparison,
  scope_json, non_goals_json, completed_json, incomplete_json, model, provider,
  run_id, state, error, created_at
`

const CASE_STEP_COLUMNS = `
  case_id, step, status, error, started_at, finished_at
`

const EMPTY_COMPLETION: CaseCompletion = { completed: 0, total: 0 }

const PLAN_STATUSES = new Set<ClaraPlanTodoStatus>([
  'pending',
  'in_progress',
  'completed',
  'cancelled',
])

/** A Case ID is stable for the primary (harness, thread) pair. */
export function caseIDFor(harnessID: string, threadID: string): string {
  const digest = createHash('sha256').update(`${harnessID}\u0000${threadID}`).digest('hex')
  return `case_${digest.slice(0, 32)}`
}

/**
 * Durable, hub-owned Case records. Lifecycle policy, summarization, and plan
 * aggregation live above this store; it only persists what those services
 * decide and keeps every write idempotent.
 */
export class CaseStore {
  private readonly db: ClaraDatabase

  constructor(db: ClaraDatabase) {
    this.db = db
  }

  ensureForThread(input: EnsureCaseInput): { case: CaseRecord; created: boolean } {
    const id = caseIDFor(input.harnessID, input.threadID)
    const now = Date.now()
    const result = this.db
      .prepare(
        `INSERT INTO clara_cases
           (id, harness_id, thread_id, space_id, project_id, title, status, stage,
            request, notes, completion_json, subthread_count, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, 0, ?, ?)
         ON CONFLICT(harness_id, thread_id) DO NOTHING`
      )
      .run(
        id,
        input.harnessID,
        input.threadID,
        optionalString(input.spaceID),
        optionalString(input.projectID),
        optionalString(input.title),
        input.status ?? 'draft',
        input.stage ?? 'created',
        input.request ?? '',
        JSON.stringify(EMPTY_COMPLETION),
        now,
        now
      )
    const record = this.getByThread(input.harnessID, input.threadID)
    if (!record) {
      throw new Error(
        `The Case for harness ${input.harnessID} thread ${input.threadID} was not saved`
      )
    }
    return { case: record, created: result.changes > 0 }
  }

  /**
   * Create a Case with no harness/thread yet. The user can add notes and attach
   * a primary thread later; the Case becomes active on the thread's first work.
   */
  createDraft(input: CaseDraftInput): CaseRecord {
    const id = `case_${randomUUID().replaceAll('-', '')}`
    const now = Date.now()
    this.db
      .prepare(
        `INSERT INTO clara_cases
           (id, space_id, project_id, title, status, stage,
            request, notes, completion_json, subthread_count, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'draft', 'created', '', ?, ?, 0, ?, ?)`
      )
      .run(
        id,
        optionalString(input.spaceID) ?? null,
        optionalString(input.projectID) ?? null,
        optionalString(input.title) ?? null,
        input.notes ?? '',
        JSON.stringify(EMPTY_COMPLETION),
        now,
        now
      )
    const record = this.get(id)
    if (!record) {
      throw new Error(`The draft Case ${id} was not saved`)
    }
    return record
  }

  /**
   * Link a manual draft Case to its primary thread. An auto-created Case for
   * that thread is merged in and removed, so the manual Case keeps its ID and
   * notes. A Case can only ever hold one primary thread.
   */
  attachThread(input: AttachCaseThreadInput): CaseRecord | undefined {
    return this.db.transaction(() => {
      const manual = this.get(input.caseID)
      if (!manual) return undefined

      if (manual.harnessID !== undefined || manual.threadID !== undefined) {
        if (manual.harnessID === input.harnessID && manual.threadID === input.threadID) {
          return manual
        }
        throw new Error(
          `case_linked: Case ${input.caseID} is already linked to harness ` +
            `${manual.harnessID ?? ''} thread ${manual.threadID ?? ''}`
        )
      }

      const auto = this.getByThread(input.harnessID, input.threadID)
      if (auto && auto.id !== manual.id) {
        this.mergeCase(auto.id, manual.id)
      }

      const spaceID =
        input.spaceID === undefined
          ? (manual.spaceID ?? null)
          : (optionalString(input.spaceID) ?? null)
      const projectID =
        input.projectID === undefined
          ? (manual.projectID ?? null)
          : (optionalString(input.projectID) ?? null)

      this.db
        .prepare(
          `UPDATE clara_cases
              SET harness_id = ?, thread_id = ?, space_id = ?, project_id = ?, updated_at = ?
            WHERE id = ?`
        )
        .run(input.harnessID, input.threadID, spaceID, projectID, Date.now(), manual.id)
      return this.get(manual.id)
    })()
  }

  /** Move a just-auto-created Case's rows onto the manual Case, keeping manual data. */
  private mergeCase(fromCaseID: string, intoCaseID: string): void {
    this.db
      .prepare('UPDATE OR IGNORE clara_case_revisions SET case_id = ? WHERE case_id = ?')
      .run(intoCaseID, fromCaseID)

    this.db
      .prepare(
        `INSERT OR IGNORE INTO clara_case_steps
           (case_id, step, status, error, started_at, finished_at)
         SELECT ?, step, status, error, started_at, finished_at
           FROM clara_case_steps
          WHERE case_id = ?`
      )
      .run(intoCaseID, fromCaseID)

    this.db
      .prepare(
        `INSERT OR IGNORE INTO clara_case_threads
           (case_id, harness_id, thread_id, role, title, agent, status,
            completion_json, todos_json, todos_unavailable, archived,
            created_at, updated_at)
         SELECT ?, harness_id, thread_id, role, title, agent, status,
                completion_json, todos_json, todos_unavailable, archived,
                created_at, updated_at
           FROM clara_case_threads
          WHERE case_id = ?`
      )
      .run(intoCaseID, fromCaseID)

    // Delete the source rows after copying so foreign keys stay satisfied.
    this.db.prepare('DELETE FROM clara_case_threads WHERE case_id = ?').run(fromCaseID)
    this.db.prepare('DELETE FROM clara_case_steps WHERE case_id = ?').run(fromCaseID)
    this.db.prepare('DELETE FROM clara_cases WHERE id = ?').run(fromCaseID)

    this.refreshThreadCount(intoCaseID)
  }

  get(caseID: string): CaseRecord | undefined {
    const row = this.db
      .prepare(`SELECT ${CASE_COLUMNS} FROM clara_cases WHERE id = ?`)
      .get(caseID) as CaseRow | undefined
    return row ? caseFromRow(row) : undefined
  }

  getByThread(harnessID: string, threadID: string): CaseRecord | undefined {
    const row = this.db
      .prepare(`SELECT ${CASE_COLUMNS} FROM clara_cases WHERE harness_id = ? AND thread_id = ?`)
      .get(harnessID, threadID) as CaseRow | undefined
    return row ? caseFromRow(row) : undefined
  }

  list(options: CaseListOptions = {}): CaseRecord[] {
    const clauses: string[] = []
    const params: Array<string | number> = []
    if (options.spaceID !== undefined) {
      clauses.push('space_id = ?')
      params.push(options.spaceID)
    }
    if (options.status !== undefined) {
      clauses.push('status = ?')
      params.push(options.status)
    }
    if (options.limit !== undefined) {
      params.push(Math.max(0, Math.trunc(options.limit)))
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : ''
    const limit = options.limit !== undefined ? ' LIMIT ?' : ''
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

  /** Apply deterministic identity updates without touching notes or summaries. */
  updateIdentity(caseID: string, input: CaseIdentityInput): CaseRecord | undefined {
    const existing = this.get(caseID)
    if (!existing) return undefined

    const spaceID = input.spaceID === undefined ? existing.spaceID : optionalString(input.spaceID)
    const projectID =
      input.projectID === undefined ? existing.projectID : optionalString(input.projectID)
    const title = input.title === undefined ? existing.title : optionalString(input.title)
    const request = input.request === undefined ? existing.request : (input.request ?? '')

    if (
      spaceID === existing.spaceID &&
      projectID === existing.projectID &&
      title === existing.title &&
      request === existing.request
    ) {
      return existing
    }

    this.db
      .prepare(
        `UPDATE clara_cases
            SET space_id = ?, project_id = ?, title = ?, request = ?, updated_at = ?
          WHERE id = ?`
      )
      .run(spaceID ?? null, projectID ?? null, title ?? null, request, Date.now(), caseID)
    return this.get(caseID)
  }

  updateNotes(caseID: string, notes: string): CaseRecord | undefined {
    const result = this.db
      .prepare('UPDATE clara_cases SET notes = ?, updated_at = ? WHERE id = ?')
      .run(notes, Date.now(), caseID)
    return result.changes > 0 ? this.get(caseID) : undefined
  }

  updateLifecycle(caseID: string, input: CaseLifecycleInput): CaseRecord | undefined {
    const existing = this.get(caseID)
    if (!existing) return undefined

    const status = input.status ?? existing.status
    const stage = input.stage ?? existing.stage
    const now = Date.now()
    const closedAt =
      input.closedAt === undefined
        ? status === 'closed'
          ? (existing.closedAt ?? now)
          : null
        : input.closedAt

    if (
      status === existing.status &&
      stage === existing.stage &&
      closedAt === (existing.closedAt ?? null)
    ) {
      return existing
    }

    this.db
      .prepare(
        `UPDATE clara_cases
            SET status = ?, stage = ?, closed_at = ?, updated_at = ?
          WHERE id = ?`
      )
      .run(status, stage, closedAt, now, caseID)
    return this.get(caseID)
  }

  /**
   * Remember the status to restore on reopen. This survives a hub restart so a
   * draft archived before a restart does not come back as active.
   */
  setPreCloseStatus(caseID: string, status: CaseStatus | null): CaseRecord | undefined {
    const result = this.db
      .prepare('UPDATE clara_cases SET pre_close_status = ?, updated_at = ? WHERE id = ?')
      .run(status, Date.now(), caseID)
    return result.changes > 0 ? this.get(caseID) : undefined
  }

  updateSummary(caseID: string, input: CaseSummaryInput): CaseRecord | undefined {
    const existing = this.get(caseID)
    if (!existing) return undefined

    const summary = input.summary === undefined ? (existing.summary ?? null) : input.summary
    const summaryError =
      input.summaryError === undefined ? (existing.summaryError ?? null) : input.summaryError
    const intentSummary =
      input.intentSummary === undefined ? (existing.intentSummary ?? null) : input.intentSummary
    const outcomeSummary =
      input.outcomeSummary === undefined ? (existing.outcomeSummary ?? null) : input.outcomeSummary

    if (
      summary === (existing.summary ?? null) &&
      summaryError === (existing.summaryError ?? null) &&
      intentSummary === (existing.intentSummary ?? null) &&
      outcomeSummary === (existing.outcomeSummary ?? null)
    ) {
      return existing
    }

    this.db
      .prepare(
        `UPDATE clara_cases
            SET summary = ?, summary_error = ?, intent_summary = ?, outcome_summary = ?,
                updated_at = ?
          WHERE id = ?`
      )
      .run(summary, summaryError, intentSummary, outcomeSummary, Date.now(), caseID)
    return this.get(caseID)
  }

  setPlan(
    caseID: string,
    plan: ClaraPlanTodo[] | null,
    completion: CaseCompletion,
    updatedAt = Date.now()
  ): CaseRecord | undefined {
    const result = this.db
      .prepare(
        `UPDATE clara_cases
            SET plan_json = ?, plan_updated_at = ?, completion_json = ?, updated_at = ?
          WHERE id = ?`
      )
      .run(
        plan === null ? null : JSON.stringify(plan),
        updatedAt,
        JSON.stringify(cleanCompletion(completion)),
        Date.now(),
        caseID
      )
    return result.changes > 0 ? this.get(caseID) : undefined
  }

  setCompletion(caseID: string, completion: CaseCompletion): CaseRecord | undefined {
    const result = this.db
      .prepare('UPDATE clara_cases SET completion_json = ?, updated_at = ? WHERE id = ?')
      .run(JSON.stringify(cleanCompletion(completion)), Date.now(), caseID)
    return result.changes > 0 ? this.get(caseID) : undefined
  }

  touch(caseID: string): boolean {
    return (
      this.db.prepare('UPDATE clara_cases SET updated_at = ? WHERE id = ?').run(Date.now(), caseID)
        .changes > 0
    )
  }

  remove(caseID: string): boolean {
    return this.db.prepare('DELETE FROM clara_cases WHERE id = ?').run(caseID).changes > 0
  }

  ensureThread(input: EnsureCaseThreadInput): CaseThreadRecord {
    const existing = this.getThread(input.caseID, input.harnessID, input.threadID)
    const now = Date.now()
    const title =
      input.title === undefined ? existing?.title : (optionalString(input.title) ?? existing?.title)
    const agent = input.agent === undefined ? existing?.agent : (input.agent ?? undefined)
    const status = input.status === undefined ? existing?.status : (input.status ?? undefined)
    const todos = input.todos === undefined ? existing?.todos : (input.todos ?? undefined)
    const record: CaseThreadRecord = {
      caseID: input.caseID,
      harnessID: input.harnessID,
      threadID: input.threadID,
      role: input.role,
      ...(title !== undefined ? { title } : {}),
      ...(agent !== undefined ? { agent } : {}),
      ...(status !== undefined ? { status } : {}),
      completion: cleanCompletion(input.completion ?? existing?.completion ?? EMPTY_COMPLETION),
      ...(todos !== undefined ? { todos } : {}),
      todosUnavailable: input.todosUnavailable ?? existing?.todosUnavailable ?? false,
      archived: input.archived ?? existing?.archived ?? false,
      createdAt: existing?.createdAt ?? now,
      updatedAt: input.updatedAt ?? now,
    }

    this.db
      .prepare(
        `INSERT INTO clara_case_threads
           (case_id, harness_id, thread_id, role, title, agent, status,
            completion_json, todos_json, todos_unavailable, archived,
            created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(case_id, harness_id, thread_id) DO UPDATE SET
           role = excluded.role,
           title = excluded.title,
           agent = excluded.agent,
           status = excluded.status,
           completion_json = excluded.completion_json,
           todos_json = excluded.todos_json,
           todos_unavailable = excluded.todos_unavailable,
           archived = excluded.archived,
           updated_at = excluded.updated_at`
      )
      .run(
        record.caseID,
        record.harnessID,
        record.threadID,
        record.role,
        record.title ?? null,
        record.agent ?? null,
        record.status ?? null,
        JSON.stringify(record.completion),
        record.todos === undefined ? null : JSON.stringify(record.todos),
        record.todosUnavailable ? 1 : 0,
        record.archived ? 1 : 0,
        record.createdAt,
        record.updatedAt
      )

    return record
  }

  getThread(caseID: string, harnessID: string, threadID: string): CaseThreadRecord | undefined {
    const row = this.db
      .prepare(
        `SELECT ${CASE_THREAD_COLUMNS}
           FROM clara_case_threads
          WHERE case_id = ? AND harness_id = ? AND thread_id = ?`
      )
      .get(caseID, harnessID, threadID) as CaseThreadRow | undefined
    return row ? caseThreadFromRow(row) : undefined
  }

  listThreads(caseID: string): CaseThreadRecord[] {
    const rows = this.db
      .prepare(
        `SELECT ${CASE_THREAD_COLUMNS}
           FROM clara_case_threads
          WHERE case_id = ?
          ORDER BY CASE role
                     WHEN 'root' THEN 0
                     WHEN 'subthread' THEN 1
                     ELSE 2
                   END,
                   created_at ASC,
                   thread_id ASC`
      )
      .all(caseID) as CaseThreadRow[]
    return rows.map(caseThreadFromRow)
  }

  /**
   * The Case that links a thread, when one exists. A thread belongs to at most
   * one Case in practice, but the lookup stays arbitrary so a stale duplicate
   * link cannot make event routing fail.
   */
  findThreadLink(harnessID: string, threadID: string): CaseThreadRecord | undefined {
    const row = this.db
      .prepare(
        `SELECT ${CASE_THREAD_COLUMNS}
           FROM clara_case_threads
          WHERE harness_id = ? AND thread_id = ?
          ORDER BY CASE role
                     WHEN 'root' THEN 0
                     WHEN 'subthread' THEN 1
                     ELSE 2
                   END,
                   created_at ASC
          LIMIT 1`
      )
      .get(harnessID, threadID) as CaseThreadRow | undefined
    return row ? caseThreadFromRow(row) : undefined
  }

  setThreadArchived(
    caseID: string,
    harnessID: string,
    threadID: string,
    archived: boolean
  ): CaseThreadRecord | undefined {
    const result = this.db
      .prepare(
        `UPDATE clara_case_threads
            SET archived = ?, updated_at = ?
          WHERE case_id = ? AND harness_id = ? AND thread_id = ?`
      )
      .run(archived ? 1 : 0, Date.now(), caseID, harnessID, threadID)
    return result.changes > 0 ? this.getThread(caseID, harnessID, threadID) : undefined
  }

  setThreadTitle(
    caseID: string,
    harnessID: string,
    threadID: string,
    title: string | undefined
  ): CaseThreadRecord | undefined {
    const result = this.db
      .prepare(
        `UPDATE clara_case_threads
            SET title = ?, updated_at = ?
          WHERE case_id = ? AND harness_id = ? AND thread_id = ?`
      )
      .run(optionalString(title) ?? null, Date.now(), caseID, harnessID, threadID)
    return result.changes > 0 ? this.getThread(caseID, harnessID, threadID) : undefined
  }

  removeThread(caseID: string, harnessID: string, threadID: string): boolean {
    return (
      this.db
        .prepare(
          'DELETE FROM clara_case_threads WHERE case_id = ? AND harness_id = ? AND thread_id = ?'
        )
        .run(caseID, harnessID, threadID).changes > 0
    )
  }

  /** Recompute the linked-subthread count stored on the Case summary. */
  refreshThreadCount(caseID: string): number {
    const row = this.db
      .prepare(
        "SELECT COUNT(*) AS count FROM clara_case_threads WHERE case_id = ? AND role = 'subthread'"
      )
      .get(caseID) as { count: number }
    this.db
      .prepare('UPDATE clara_cases SET subthread_count = ?, updated_at = ? WHERE id = ?')
      .run(row.count, Date.now(), caseID)
    return row.count
  }

  addRevision(input: CaseRevisionInput): CaseRevision {
    const revision: CaseRevision = {
      id: input.id ?? `rev_${randomUUID()}`,
      caseID: input.caseID,
      kind: input.kind,
      schemaVersion: input.schemaVersion,
      summary: input.summary,
      ...(input.intent ? { intent: input.intent } : {}),
      ...(input.outcome ? { outcome: input.outcome } : {}),
      ...(input.comparison ? { comparison: input.comparison } : {}),
      ...(input.scope ? { scope: input.scope } : {}),
      ...(input.nonGoals ? { nonGoals: input.nonGoals } : {}),
      ...(input.completed ? { completed: input.completed } : {}),
      ...(input.incomplete ? { incomplete: input.incomplete } : {}),
      ...(input.model ? { model: input.model } : {}),
      ...(input.provider ? { provider: input.provider } : {}),
      ...(input.runID ? { runID: input.runID } : {}),
      state: input.state ?? 'applied',
      ...(input.error ? { error: input.error } : {}),
      createdAt: input.createdAt ?? Date.now(),
    }

    this.db
      .prepare(
        `INSERT INTO clara_case_revisions
           (id, case_id, kind, schema_version, summary, intent, outcome, comparison,
            scope_json, non_goals_json, completed_json, incomplete_json, model, provider,
            run_id, state, error, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        revision.id,
        revision.caseID,
        revision.kind,
        revision.schemaVersion,
        revision.summary,
        revision.intent ?? null,
        revision.outcome ?? null,
        revision.comparison ?? null,
        jsonString(revision.scope),
        jsonString(revision.nonGoals),
        jsonString(revision.completed),
        jsonString(revision.incomplete),
        revision.model ?? null,
        revision.provider ?? null,
        revision.runID ?? null,
        revision.state,
        revision.error ?? null,
        revision.createdAt
      )
    return revision
  }

  listRevisions(caseID: string): CaseRevision[] {
    const rows = this.db
      .prepare(
        `SELECT ${CASE_REVISION_COLUMNS}
           FROM clara_case_revisions
          WHERE case_id = ?
          ORDER BY created_at ASC, id ASC`
      )
      .all(caseID) as CaseRevisionRow[]
    return rows.map(revisionFromRow)
  }

  upsertStep(input: CaseStepInput): CaseStep {
    this.db
      .prepare(
        `INSERT INTO clara_case_steps (case_id, step, status, error, started_at, finished_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(case_id, step) DO UPDATE SET
           status = excluded.status,
           error = excluded.error,
           started_at = COALESCE(excluded.started_at, clara_case_steps.started_at),
           finished_at = COALESCE(excluded.finished_at, clara_case_steps.finished_at)`
      )
      .run(
        input.caseID,
        input.step,
        input.status,
        input.error ?? null,
        input.startedAt ?? null,
        input.finishedAt ?? null
      )
    return this.getStep(input.caseID, input.step) as CaseStep
  }

  getStep(caseID: string, step: string): CaseStep | undefined {
    const row = this.db
      .prepare(`SELECT ${CASE_STEP_COLUMNS} FROM clara_case_steps WHERE case_id = ? AND step = ?`)
      .get(caseID, step) as CaseStepRow | undefined
    return row ? stepFromRow(row) : undefined
  }

  listSteps(caseID: string): CaseStep[] {
    const rows = this.db
      .prepare(
        `SELECT ${CASE_STEP_COLUMNS}
           FROM clara_case_steps
          WHERE case_id = ?
          ORDER BY COALESCE(started_at, 0) ASC, step ASC`
      )
      .all(caseID) as CaseStepRow[]
    return rows.map(stepFromRow)
  }
}

function caseFromRow(row: CaseRow): CaseRecord {
  return {
    id: row.id,
    ...(row.harness_id !== null ? { harnessID: row.harness_id } : {}),
    ...(row.thread_id !== null ? { threadID: row.thread_id } : {}),
    ...(row.space_id !== null ? { spaceID: row.space_id } : {}),
    ...(row.project_id !== null ? { projectID: row.project_id } : {}),
    ...(row.title !== null ? { title: row.title } : {}),
    status: toCaseStatus(row.status),
    stage: toCaseStage(row.stage),
    request: row.request,
    notes: row.notes,
    ...(row.summary !== null ? { summary: row.summary } : {}),
    ...(row.summary_error !== null ? { summaryError: row.summary_error } : {}),
    ...(row.intent_summary !== null ? { intentSummary: row.intent_summary } : {}),
    ...(row.outcome_summary !== null ? { outcomeSummary: row.outcome_summary } : {}),
    completion: parseCompletion(row.completion_json),
    ...(row.plan_json !== null ? { plan: parsePlan(row.plan_json) } : {}),
    ...(row.plan_updated_at !== null ? { planUpdatedAt: row.plan_updated_at } : {}),
    subthreadCount: row.subthread_count,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(row.closed_at !== null ? { closedAt: row.closed_at } : {}),
    ...(row.pre_close_status !== null
      ? { preCloseStatus: toCaseStatus(row.pre_close_status) }
      : {}),
  }
}

function caseThreadFromRow(row: CaseThreadRow): CaseThreadRecord {
  return {
    caseID: row.case_id,
    harnessID: row.harness_id,
    threadID: row.thread_id,
    role: toCaseThreadRole(row.role),
    ...(row.title !== null ? { title: row.title } : {}),
    ...(row.agent !== null ? { agent: row.agent } : {}),
    ...(row.status !== null ? { status: row.status } : {}),
    completion: parseCompletion(row.completion_json),
    ...(row.todos_json !== null ? { todos: parsePlan(row.todos_json) } : {}),
    todosUnavailable: row.todos_unavailable === 1,
    archived: row.archived === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function revisionFromRow(row: CaseRevisionRow): CaseRevision {
  return {
    id: row.id,
    caseID: row.case_id,
    kind: toRevisionKind(row.kind),
    schemaVersion: row.schema_version,
    summary: row.summary,
    ...(row.intent !== null ? { intent: row.intent } : {}),
    ...(row.outcome !== null ? { outcome: row.outcome } : {}),
    ...(row.comparison !== null ? { comparison: row.comparison } : {}),
    ...(row.scope_json !== null ? { scope: parseStringArray(row.scope_json) } : {}),
    ...(row.non_goals_json !== null ? { nonGoals: parseStringArray(row.non_goals_json) } : {}),
    ...(row.completed_json !== null ? { completed: parseStringArray(row.completed_json) } : {}),
    ...(row.incomplete_json !== null ? { incomplete: parseStringArray(row.incomplete_json) } : {}),
    ...(row.model !== null ? { model: row.model } : {}),
    ...(row.provider !== null ? { provider: row.provider } : {}),
    ...(row.run_id !== null ? { runID: row.run_id } : {}),
    state: row.state,
    ...(row.error !== null ? { error: row.error } : {}),
    createdAt: row.created_at,
  }
}

function stepFromRow(row: CaseStepRow): CaseStep {
  return {
    caseID: row.case_id,
    step: row.step,
    status: row.status,
    ...(row.error !== null ? { error: row.error } : {}),
    ...(row.started_at !== null ? { startedAt: row.started_at } : {}),
    ...(row.finished_at !== null ? { finishedAt: row.finished_at } : {}),
  }
}

function toCaseStatus(value: string): CaseStatus {
  return value === 'active' || value === 'closed' ? value : 'draft'
}

function toCaseStage(value: string): CaseStage {
  return value === 'tracking' || value === 'summarizing' || value === 'closed' ? value : 'created'
}

function toCaseThreadRole(value: string): CaseThreadRole {
  return value === 'subthread' || value === 'related' ? value : 'root'
}

function toRevisionKind(value: string): CaseRevisionKind {
  return value === 'intent' || value === 'outcome' ? value : 'current'
}

function optionalString(value: string | null | undefined): string | undefined {
  if (value === null || value === undefined) return undefined
  const trimmed = value.trim()
  return trimmed === '' ? undefined : trimmed
}

function cleanCompletion(input: CaseCompletion): CaseCompletion {
  const total = Math.max(0, Math.trunc(input.total))
  const completed = Math.min(total, Math.max(0, Math.trunc(input.completed)))
  const rate =
    input.rate !== undefined && Number.isFinite(input.rate)
      ? input.rate
      : total > 0
        ? completed / total
        : undefined
  return { completed, total, ...(rate === undefined ? {} : { rate }) }
}

function parseCompletion(value: string): CaseCompletion {
  try {
    const parsed = JSON.parse(value) as unknown
    if (isRecord(parsed)) {
      return cleanCompletion({
        completed: integerOr(parsed.completed, 0),
        total: integerOr(parsed.total, 0),
        ...(typeof parsed.rate === 'number' ? { rate: parsed.rate } : {}),
      })
    }
  } catch {
    // A corrupt snapshot reads as an empty completion.
  }
  return { ...EMPTY_COMPLETION }
}

function parsePlan(value: string): ClaraPlanTodo[] | undefined {
  try {
    const parsed = JSON.parse(value) as unknown
    if (!Array.isArray(parsed)) return undefined
    const todos: ClaraPlanTodo[] = []
    for (const item of parsed) {
      if (!isRecord(item)) continue
      if (typeof item.content !== 'string' || item.content.trim() === '') continue
      if (typeof item.status !== 'string') continue
      if (!PLAN_STATUSES.has(item.status as ClaraPlanTodoStatus)) continue
      todos.push({
        content: item.content.trim(),
        status: item.status as ClaraPlanTodoStatus,
      })
    }
    return todos
  } catch {
    return undefined
  }
}

function parseStringArray(value: string): string[] | undefined {
  try {
    const parsed = JSON.parse(value) as unknown
    if (!Array.isArray(parsed)) return undefined
    return parsed.filter((item): item is string => typeof item === 'string')
  } catch {
    return undefined
  }
}

function jsonString(value: string[] | undefined): string | null {
  return value === undefined ? null : JSON.stringify(value)
}

function integerOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : fallback
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
