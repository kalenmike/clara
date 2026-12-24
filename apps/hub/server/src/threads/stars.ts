import type { ClaraThreadStars } from '@clara/api-contract'
import type { ClaraDatabase } from '../store/database.ts'

/**
 * Hub-owned message stars keyed by public Clara thread ID. Writes never require
 * the owning harness, so starring works while an adapter is offline.
 */
export class ThreadStarsStore {
  private readonly db: ClaraDatabase

  constructor(db: ClaraDatabase) {
    this.db = db
  }

  list(threadID: string): ClaraThreadStars {
    const rows = this.db
      .prepare(
        'SELECT message_id FROM thread_stars WHERE thread_id = ? ORDER BY created_at, message_id'
      )
      .all(threadID) as Array<{ message_id: string }>
    return { threadID, messageIDs: rows.map((row) => row.message_id) }
  }

  add(threadID: string, messageID: string): ClaraThreadStars {
    this.db
      .prepare(
        `INSERT INTO thread_stars (thread_id, message_id, created_at) VALUES (?, ?, ?)
         ON CONFLICT(thread_id, message_id) DO NOTHING`
      )
      .run(threadID, messageID, Date.now())
    return this.list(threadID)
  }

  remove(threadID: string, messageID: string): ClaraThreadStars {
    this.db
      .prepare('DELETE FROM thread_stars WHERE thread_id = ? AND message_id = ?')
      .run(threadID, messageID)
    return this.list(threadID)
  }

  removeThread(threadID: string): void {
    this.db.prepare('DELETE FROM thread_stars WHERE thread_id = ?').run(threadID)
  }
}
