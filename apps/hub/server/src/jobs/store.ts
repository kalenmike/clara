import { randomUUID } from 'node:crypto'
import type { SqliteStatement } from '@clara/sqlite'
import type { ClaraDatabase } from '../store/database.ts'

export type ScheduledJobStatus = 'pending' | 'leased' | 'completed' | 'failed'

export type ScheduledJob = {
  id: string
  kind: string
  payload: string
  dedupeKey: string
  dueAt: number
  status: ScheduledJobStatus
  attempts: number
  failures: number
  maxFailures: number
  leaseUntil?: number
  lastError?: string
  createdAt: number
  updatedAt: number
}

type JobRow = {
  id: string
  kind: string
  payload: string
  dedupe_key: string
  due_at: number
  status: ScheduledJobStatus
  attempts: number
  failures: number
  max_failures: number
  lease_until: number | null
  last_error: string | null
  created_at: number
  updated_at: number
}

export type EnqueueJobInput = {
  kind: string
  payload: string
  dedupeKey: string
  dueAt: number
  maxFailures?: number
  now?: number
}

export type EnqueueJobResult = {
  id: string
  created: boolean
}

/** Durable storage for the hub's scheduled work. Timers are never persisted. */
export class ScheduledJobStore {
  private readonly db: ClaraDatabase
  private readonly byDedupe: SqliteStatement
  private readonly byId: SqliteStatement
  private readonly insert: SqliteStatement
  private readonly reschedule: SqliteStatement
  private readonly reopen: SqliteStatement
  private readonly due: SqliteStatement
  private readonly claimOne: SqliteStatement
  private readonly completeOne: SqliteStatement
  private readonly deferOne: SqliteStatement
  private readonly retryOne: SqliteStatement
  private readonly finalFailure: SqliteStatement
  private readonly nextDue: SqliteStatement

  constructor(db: ClaraDatabase) {
    this.db = db
    this.byDedupe = db.prepare('SELECT * FROM scheduled_jobs WHERE kind = ? AND dedupe_key = ?')
    this.byId = db.prepare('SELECT * FROM scheduled_jobs WHERE id = ?')
    this.insert = db.prepare(
      `INSERT OR IGNORE INTO scheduled_jobs
        (id, kind, payload, dedupe_key, due_at, status, attempts, failures, max_failures,
         lease_until, last_error, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'pending', 0, 0, ?, NULL, NULL, ?, ?)`
    )
    this.reschedule = db.prepare(
      `UPDATE scheduled_jobs
       SET due_at = ?, payload = ?, max_failures = ?, updated_at = ?
       WHERE id = ? AND status = 'pending'`
    )
    this.reopen = db.prepare(
      `UPDATE scheduled_jobs
       SET status = 'pending', payload = ?, due_at = ?, attempts = 0, failures = 0,
           max_failures = ?, lease_until = NULL, last_error = NULL, updated_at = ?
       WHERE id = ? AND status IN ('completed', 'failed')`
    )
    this.due = db.prepare(
      `SELECT * FROM scheduled_jobs
       WHERE (status = 'pending' AND due_at <= ?)
          OR (status = 'leased' AND lease_until <= ?)
       ORDER BY due_at ASC, created_at ASC
       LIMIT ?`
    )
    this.claimOne = db.prepare(
      `UPDATE scheduled_jobs
       SET status = 'leased', lease_until = ?, attempts = attempts + 1, updated_at = ?
       WHERE id = ?
         AND ((status = 'pending' AND due_at <= ?)
           OR (status = 'leased' AND lease_until <= ?))`
    )
    this.completeOne = db.prepare(
      `UPDATE scheduled_jobs
       SET status = 'completed', lease_until = NULL, last_error = NULL, updated_at = ?
       WHERE id = ? AND status = 'leased'`
    )
    this.deferOne = db.prepare(
      `UPDATE scheduled_jobs
       SET status = 'pending', due_at = ?, lease_until = NULL, failures = 0,
           last_error = NULL, updated_at = ?
       WHERE id = ? AND status = 'leased'`
    )
    this.retryOne = db.prepare(
      `UPDATE scheduled_jobs
       SET status = 'pending', due_at = ?, lease_until = NULL, failures = failures + 1,
           last_error = ?, updated_at = ?
       WHERE id = ? AND status = 'leased'`
    )
    this.finalFailure = db.prepare(
      `UPDATE scheduled_jobs
       SET status = 'failed', lease_until = NULL, failures = failures + 1,
           last_error = ?, updated_at = ?
       WHERE id = ? AND status = 'leased'`
    )
    this.nextDue = db.prepare(
      `SELECT MIN(wake_at) AS wake_at FROM (
         SELECT due_at AS wake_at FROM scheduled_jobs WHERE status = 'pending'
         UNION ALL
         SELECT lease_until AS wake_at FROM scheduled_jobs WHERE status = 'leased'
       )`
    )
  }

  enqueue(input: EnqueueJobInput): EnqueueJobResult {
    const now = input.now ?? Date.now()
    const existing = this.byDedupe.get(input.kind, input.dedupeKey) as JobRow | undefined
    if (existing) {
      if (existing.status === 'pending') {
        this.reschedule.run(
          input.dueAt,
          input.payload,
          input.maxFailures ?? existing.max_failures,
          now,
          existing.id
        )
      } else if (existing.status === 'completed' || existing.status === 'failed') {
        // A reminder stays open until its own state changes. Re-arming it after
        // a terminal job failure is a fresh try, not a second parallel job.
        this.reopen.run(
          input.payload,
          input.dueAt,
          input.maxFailures ?? existing.max_failures,
          now,
          existing.id
        )
      }
      return { id: existing.id, created: false }
    }

    const id = randomUUID()
    this.insert.run(
      id,
      input.kind,
      input.payload,
      input.dedupeKey,
      input.dueAt,
      input.maxFailures ?? 5,
      now,
      now
    )
    const row = this.byId.get(id) as JobRow | undefined
    return { id: row?.id ?? id, created: row !== undefined }
  }

  get(id: string): ScheduledJob | undefined {
    const row = this.byId.get(id) as JobRow | undefined
    return row ? mapRow(row) : undefined
  }

  /** Pending jobs stop; a leased job notices cancellation when its handler runs. */
  cancel(kind: string, dedupeKey: string): boolean {
    const result = this.db
      .prepare(
        `DELETE FROM scheduled_jobs
         WHERE kind = ? AND dedupe_key = ? AND status = 'pending'`
      )
      .run(kind, dedupeKey)
    return Number(result.changes) > 0
  }

  claimDue(now: number, leaseMs: number, limit: number): ScheduledJob[] {
    const claim = this.db.transaction(() => {
      const rows = this.due.all(now, now, limit) as JobRow[]
      const claimed: ScheduledJob[] = []
      for (const row of rows) {
        const leaseUntil = now + leaseMs
        const result = this.claimOne.run(leaseUntil, now, row.id, now, now)
        if (Number(result.changes) === 0) continue
        claimed.push({
          ...mapRow(row),
          status: 'leased',
          attempts: row.attempts + 1,
          leaseUntil,
          updatedAt: now,
        })
      }
      return claimed
    })
    return claim()
  }

  complete(id: string, now: number): void {
    this.completeOne.run(now, id)
  }

  defer(id: string, dueAt: number, now: number): void {
    this.deferOne.run(dueAt, now, id)
  }

  retry(id: string, dueAt: number, error: string, now: number): void {
    this.retryOne.run(dueAt, error, now, id)
  }

  fail(id: string, error: string, now: number): void {
    this.finalFailure.run(error, now, id)
  }

  nextDueAt(): number | undefined {
    const row = this.nextDue.get() as { wake_at?: number | null } | undefined
    return typeof row?.wake_at === 'number' ? row.wake_at : undefined
  }
}

function mapRow(row: JobRow): ScheduledJob {
  return {
    id: row.id,
    kind: row.kind,
    payload: row.payload,
    dedupeKey: row.dedupe_key,
    dueAt: row.due_at,
    status: row.status,
    attempts: row.attempts,
    failures: row.failures,
    maxFailures: row.max_failures,
    ...(row.lease_until === null ? {} : { leaseUntil: row.lease_until }),
    ...(row.last_error === null ? {} : { lastError: row.last_error }),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}
