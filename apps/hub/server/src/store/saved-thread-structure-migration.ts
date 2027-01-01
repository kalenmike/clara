import type { SqliteDatabase } from '@clara/sqlite'

export { migrateThreadDeletions } from './thread-deletions-migration.ts'

/** Requested lifecycle is keyed by a stable local target, not a pairing. */
export function migrateAdapterLifecycle(db: SqliteDatabase): void {
  db.exec(
    'CREATE TABLE IF NOT EXISTS adapter_lifecycle (target TEXT PRIMARY KEY, desired TEXT NOT NULL, phase TEXT NOT NULL, attempt_id TEXT, requested_at INTEGER NOT NULL, deadline_at INTEGER, dispatch_state TEXT NOT NULL, error_code TEXT, error_message TEXT, error_at INTEGER, updated_at INTEGER NOT NULL)'
  )
}

/**
 * Saved thread listings must preserve structural classification while an
 * adapter is offline: delegated children need their public parent thread ID
 * so the sidebar can keep them out of top-level rows, while forks also need
 * the fork flag so they remain top-level. Store only the public parent ID and
 * fork classification, never a synthetic fork boundary. Existing history
 * rows are backfilled from parent links already recorded in the registry.
 */
export function migrateSavedThreadStructure(db: SqliteDatabase): void {
  const hasTable = (name: string): boolean =>
    Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name))
  const hasColumn = (table: string, column: string): boolean =>
    (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).some(
      (entry) => entry.name === column
    )
  const addColumn = (table: string, name: string, definition: string) => {
    if (!hasTable(table) || hasColumn(table, name)) return
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`)
  }

  addColumn('clara_threads', 'parent_public_id', 'TEXT')
  addColumn('clara_threads', 'is_fork', 'INTEGER NOT NULL DEFAULT 0')
  addColumn('history_threads', 'parent_id', 'TEXT')
  addColumn('history_threads', 'is_fork', 'INTEGER NOT NULL DEFAULT 0')

  if (hasTable('clara_threads') && hasColumn('clara_threads', 'parent_thread_id')) {
    db.exec(`
      UPDATE clara_threads
         SET parent_public_id = (
           SELECT parent.id
             FROM clara_threads parent
            WHERE parent.harness_id = clara_threads.harness_id
              AND parent.thread_id = clara_threads.parent_thread_id
            LIMIT 1
         )
       WHERE parent_public_id IS NULL
         AND parent_thread_id IS NOT NULL
         AND TRIM(parent_thread_id) <> ''
    `)
  }

  if (hasTable('clara_threads') && hasTable('history_threads')) {
    const parentLink = hasColumn('clara_threads', 'parent_thread_id')
      ? `,
           (
             SELECT parent.id
               FROM clara_threads c
               JOIN clara_threads parent
                 ON parent.harness_id = c.harness_id
                AND parent.thread_id = c.parent_thread_id
              WHERE c.id = history_threads.thread_id
              LIMIT 1
           )`
      : ''
    db.exec(`
      UPDATE history_threads
         SET parent_id = COALESCE(
           (
             SELECT c.parent_public_id
               FROM clara_threads c
              WHERE c.id = history_threads.thread_id
           )${parentLink}
         )
       WHERE parent_id IS NULL
         AND EXISTS (
           SELECT 1 FROM clara_threads c WHERE c.id = history_threads.thread_id
         )
    `)
    db.exec(`
      UPDATE history_threads
         SET is_fork = 1
       WHERE EXISTS (
         SELECT 1
           FROM clara_threads c
          WHERE c.id = history_threads.thread_id
            AND c.is_fork = 1
       )
    `)
  }
}
