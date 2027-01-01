import type { ClaraDatabase } from '../store/database.ts'

/** A user-deleted thread whose harness copy still needs a remote delete. */
export type PendingThreadDeletion = {
  publicID: string
  harnessID?: string
  harnessThreadID?: string
  createdAt: number
  attempts: number
  lastAttemptAt?: number
  lastError?: string
}

type PendingThreadDeletionRow = {
  public_id: string
  harness_id: string | null
  harness_thread_id: string | null
  created_at: number
  attempts: number
  last_attempt_at: number | null
  last_error: string | null
}

export class ThreadDeletionStore {
  protected readonly db: ClaraDatabase

  constructor(db: ClaraDatabase) {
    this.db = db
  }

  /**
   * Remember a user-authorized delete while the harness adapter is unavailable
   * or rejects the remote delete. The row suppresses the thread from every
   * read surface until the adapter confirms the delete.
   */
  recordThreadDeletion(input: {
    publicID: string
    harnessID?: string
    harnessThreadID?: string
    now?: number
  }): void {
    const now = input.now ?? Date.now()
    this.db
      .prepare(
        `INSERT INTO thread_deletions
           (public_id, harness_id, harness_thread_id, created_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(public_id) DO UPDATE SET
           harness_id = COALESCE(thread_deletions.harness_id, excluded.harness_id),
           harness_thread_id = COALESCE(
             thread_deletions.harness_thread_id,
             excluded.harness_thread_id
           )`
      )
      .run(input.publicID, input.harnessID ?? null, input.harnessThreadID ?? null, now)
  }

  threadDeletion(publicID: string): PendingThreadDeletion | undefined {
    const row = this.db
      .prepare(
        `SELECT public_id, harness_id, harness_thread_id, created_at, attempts,
                last_attempt_at, last_error
           FROM thread_deletions
          WHERE public_id = ?`
      )
      .get(publicID) as PendingThreadDeletionRow | undefined
    return row ? pendingThreadDeletion(row) : undefined
  }

  pendingThreadDeletionForHarnessThread(
    harnessID: string,
    harnessThreadID: string
  ): PendingThreadDeletion | undefined {
    const row = this.db
      .prepare(
        `SELECT public_id, harness_id, harness_thread_id, created_at, attempts,
                last_attempt_at, last_error
           FROM thread_deletions
          WHERE harness_id = ? AND harness_thread_id = ?
          ORDER BY created_at ASC
          LIMIT 1`
      )
      .get(harnessID, harnessThreadID) as PendingThreadDeletionRow | undefined
    return row ? pendingThreadDeletion(row) : undefined
  }

  listThreadDeletions(harnessID?: string): PendingThreadDeletion[] {
    const rows = (
      harnessID
        ? this.db
            .prepare(
              `SELECT public_id, harness_id, harness_thread_id, created_at, attempts,
                      last_attempt_at, last_error
                 FROM thread_deletions
                WHERE harness_id = ?
                ORDER BY created_at ASC, public_id ASC`
            )
            .all(harnessID)
        : this.db
            .prepare(
              `SELECT public_id, harness_id, harness_thread_id, created_at, attempts,
                      last_attempt_at, last_error
                 FROM thread_deletions
                ORDER BY created_at ASC, public_id ASC`
            )
            .all()
    ) as PendingThreadDeletionRow[]
    return rows.map(pendingThreadDeletion)
  }

  isThreadDeletionPending(publicID: string): boolean {
    return this.threadDeletion(publicID) !== undefined
  }

  isHarnessThreadDeletionPending(harnessID: string, harnessThreadID: string): boolean {
    return this.pendingThreadDeletionForHarnessThread(harnessID, harnessThreadID) !== undefined
  }

  recordThreadDeletionAttempt(publicID: string, error?: string, now = Date.now()): void {
    this.db
      .prepare(
        `UPDATE thread_deletions
            SET attempts = attempts + 1,
                last_attempt_at = ?,
                last_error = ?
          WHERE public_id = ?`
      )
      .run(now, error ?? null, publicID)
  }

  clearThreadDeletion(publicID: string): void {
    this.db.prepare('DELETE FROM thread_deletions WHERE public_id = ?').run(publicID)
  }
}

function pendingThreadDeletion(row: PendingThreadDeletionRow): PendingThreadDeletion {
  return {
    publicID: row.public_id,
    ...(row.harness_id ? { harnessID: row.harness_id } : {}),
    ...(row.harness_thread_id ? { harnessThreadID: row.harness_thread_id } : {}),
    createdAt: row.created_at,
    attempts: row.attempts,
    ...(row.last_attempt_at !== null ? { lastAttemptAt: row.last_attempt_at } : {}),
    ...(row.last_error ? { lastError: row.last_error } : {}),
  }
}
