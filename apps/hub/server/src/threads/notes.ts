import type { ClaraThreadNotes, ClaraThreadNotesUpdate } from '@clara/api-contract'
import type { ClaraDatabase } from '../store/database.ts'

export type ThreadNotesWriteResult =
  { ok: true; note: ClaraThreadNotes } | { ok: false; conflict: true; note: ClaraThreadNotes }

type ThreadNotesRow = {
  body: string
  revision: number
  updated_at: number
}

/**
 * Hub-owned notes keyed by public Clara thread ID. Writes never require the
 * owning harness, so notes stay available while an adapter is offline.
 */
export class ThreadNotesStore {
  private readonly db: ClaraDatabase

  constructor(db: ClaraDatabase) {
    this.db = db
  }

  read(threadID: string): ClaraThreadNotes {
    const row = this.db
      .prepare('SELECT body, revision, updated_at FROM thread_notes WHERE thread_id = ?')
      .get(threadID) as ThreadNotesRow | undefined
    if (!row) return { threadID, body: '', revision: 0, updatedAt: null }
    return { threadID, body: row.body, revision: row.revision, updatedAt: row.updated_at }
  }

  write(threadID: string, input: ClaraThreadNotesUpdate): ThreadNotesWriteResult {
    const write = this.db.transaction((): ThreadNotesWriteResult => {
      const current = this.read(threadID)
      if (input.expectedRevision !== undefined && input.expectedRevision !== current.revision) {
        return { ok: false, conflict: true, note: current }
      }
      const now = Date.now()
      const revision = current.revision + 1
      this.db
        .prepare(
          `INSERT INTO thread_notes (thread_id, body, revision, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(thread_id) DO UPDATE SET
             body = excluded.body,
             revision = excluded.revision,
             updated_at = excluded.updated_at`
        )
        .run(threadID, input.body, revision, now, now)
      return { ok: true, note: { threadID, body: input.body, revision, updatedAt: now } }
    })
    return write()
  }

  remove(threadID: string): void {
    this.db.prepare('DELETE FROM thread_notes WHERE thread_id = ?').run(threadID)
  }
}
