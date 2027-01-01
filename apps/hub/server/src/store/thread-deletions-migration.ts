import type { ClaraDatabase } from './database.ts'

/**
 * A user can delete a thread while its adapter is offline or refuses the
 * remote delete. Keep that pending harness delete durable until confirmed
 * while read surfaces hide the thread.
 */
export function migrateThreadDeletions(db: ClaraDatabase): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS thread_deletions (
      public_id TEXT PRIMARY KEY,
      harness_id TEXT,
      harness_thread_id TEXT,
      created_at INTEGER NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      last_attempt_at INTEGER,
      last_error TEXT
    );
    CREATE INDEX IF NOT EXISTS thread_deletions_harness_thread
      ON thread_deletions(harness_id, harness_thread_id);
  `)
}
