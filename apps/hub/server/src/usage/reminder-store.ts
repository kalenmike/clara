import { randomUUID } from 'node:crypto'
import type { SqliteStatement } from '@clara/sqlite'
import type { ClaraDatabase } from '../store/database.ts'

export type UsageReminderStatus = 'pending' | 'sent' | 'cancelled' | 'expired'

export type UsageReminderRecord = {
  id: string
  harnessID: string
  directory?: string
  providerID: string
  plan: string
  windowID: string
  windowLabel: string
  resetsAt: number
  status: UsageReminderStatus
  createdAt: number
  updatedAt: number
  notifiedAt?: number
  lastError?: string
}

type ReminderRow = {
  id: string
  harness_id: string
  directory: string | null
  provider_id: string
  plan: string
  window_id: string
  window_label: string
  resets_at: number
  status: UsageReminderStatus
  created_at: number
  updated_at: number
  notified_at: number | null
  last_error: string | null
}

export type OpenUsageReminderInput = {
  harnessID: string
  directory?: string
  providerID: string
  plan: string
  windowID: string
  windowLabel: string
  resetsAt: number
  now: number
}

/** Persistent open reminders; at most one exists per limit identity. */
export class UsageReminderStore {
  private readonly db: ClaraDatabase
  private readonly byId: SqliteStatement
  private readonly openByIdentity: SqliteStatement
  private readonly insert: SqliteStatement
  private readonly refresh: SqliteStatement
  private readonly listOpen: SqliteStatement
  private readonly listPending: SqliteStatement
  private readonly cancelStatement: SqliteStatement
  private readonly markSentStatement: SqliteStatement
  private readonly markExpired: SqliteStatement
  private readonly setResetStatement: SqliteStatement
  private readonly setErrorStatement: SqliteStatement
  private readonly cancelHarness: SqliteStatement

  constructor(db: ClaraDatabase) {
    this.db = db
    this.byId = db.prepare('SELECT * FROM usage_reminders WHERE id = ?')
    this.openByIdentity = db.prepare(
      `SELECT * FROM usage_reminders
       WHERE harness_id = ? AND provider_id = ? AND plan = ? AND window_id = ?
         AND status = 'pending'`
    )
    this.insert = db.prepare(
      `INSERT INTO usage_reminders
        (id, harness_id, directory, provider_id, plan, window_id, window_label, resets_at,
         status, created_at, updated_at, notified_at, last_error)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, NULL, NULL)`
    )
    this.refresh = db.prepare(
      `UPDATE usage_reminders
       SET directory = ?, window_label = ?, resets_at = ?, updated_at = ?
       WHERE id = ? AND status = 'pending'`
    )
    this.listOpen = db.prepare(
      `SELECT * FROM usage_reminders
       WHERE harness_id = ? AND status = 'pending'
       ORDER BY created_at ASC`
    )
    this.listPending = db.prepare(
      `SELECT * FROM usage_reminders WHERE status = 'pending' ORDER BY created_at ASC`
    )
    this.cancelStatement = db.prepare(
      `UPDATE usage_reminders SET status = 'cancelled', updated_at = ?
       WHERE id = ? AND status = 'pending'`
    )
    this.markSentStatement = db.prepare(
      `UPDATE usage_reminders
       SET status = 'sent', notified_at = ?, updated_at = ?, last_error = NULL
       WHERE id = ? AND status = 'pending'`
    )
    this.markExpired = db.prepare(
      `UPDATE usage_reminders
       SET status = 'expired', updated_at = ?, last_error = ?
       WHERE id = ? AND status = 'pending'`
    )
    this.setResetStatement = db.prepare(
      `UPDATE usage_reminders SET resets_at = ?, updated_at = ?
       WHERE id = ? AND status = 'pending'`
    )
    this.setErrorStatement = db.prepare(
      `UPDATE usage_reminders SET last_error = ?, updated_at = ?
       WHERE id = ? AND status = 'pending'`
    )
    this.cancelHarness = db.prepare(
      `UPDATE usage_reminders SET status = 'cancelled', updated_at = ?
       WHERE harness_id = ? AND status = 'pending'`
    )
  }

  get(id: string): UsageReminderRecord | undefined {
    const row = this.byId.get(id) as ReminderRow | undefined
    return row ? mapRow(row) : undefined
  }

  forHarness(harnessID: string): UsageReminderRecord[] {
    return (this.listOpen.all(harnessID) as ReminderRow[]).map(mapRow)
  }

  allPending(): UsageReminderRecord[] {
    return (this.listPending.all() as ReminderRow[]).map(mapRow)
  }

  /** Idempotent arm: an existing open reminder absorbs a moved reset time. */
  open(input: OpenUsageReminderInput): { reminder: UsageReminderRecord; created: boolean } {
    const write = this.db.transaction((): { reminder: UsageReminderRecord; created: boolean } => {
      const existing = this.openByIdentity.get(
        input.harnessID,
        input.providerID,
        input.plan,
        input.windowID
      ) as ReminderRow | undefined
      if (existing) {
        this.refresh.run(
          input.directory ?? null,
          input.windowLabel,
          input.resetsAt,
          input.now,
          existing.id
        )
        return {
          reminder: {
            ...mapRow(existing),
            ...(input.directory === undefined ? {} : { directory: input.directory }),
            windowLabel: input.windowLabel,
            resetsAt: input.resetsAt,
            updatedAt: input.now,
          },
          created: false,
        }
      }

      const id = randomUUID()
      this.insert.run(
        id,
        input.harnessID,
        input.directory ?? null,
        input.providerID,
        input.plan,
        input.windowID,
        input.windowLabel,
        input.resetsAt,
        input.now,
        input.now
      )
      const reminder = this.get(id)
      if (!reminder) throw new Error('The usage reminder was not saved')
      return { reminder, created: true }
    })
    return write()
  }

  cancel(id: string, now: number): boolean {
    this.cancelStatement.run(now, id)
    return this.get(id) !== undefined
  }

  cancelForHarness(harnessID: string, now: number): void {
    this.cancelHarness.run(now, harnessID)
  }

  markSent(id: string, now: number): void {
    this.markSentStatement.run(now, now, id)
  }

  expire(id: string, reason: string, now: number): void {
    this.markExpired.run(now, reason, id)
  }

  setReset(id: string, resetsAt: number, now: number): void {
    this.setResetStatement.run(resetsAt, now, id)
  }

  setError(id: string, error: string, now: number): void {
    this.setErrorStatement.run(error, now, id)
  }
}

function mapRow(row: ReminderRow): UsageReminderRecord {
  return {
    id: row.id,
    harnessID: row.harness_id,
    ...(row.directory === null ? {} : { directory: row.directory }),
    providerID: row.provider_id,
    plan: row.plan,
    windowID: row.window_id,
    windowLabel: row.window_label,
    resetsAt: row.resets_at,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(row.notified_at === null ? {} : { notifiedAt: row.notified_at }),
    ...(row.last_error === null ? {} : { lastError: row.last_error }),
  }
}
