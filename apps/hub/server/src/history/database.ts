import { chmodSync, closeSync, existsSync, mkdirSync, openSync } from 'node:fs'
import { dirname } from 'node:path'
import { openSqlite, type SqliteDatabase } from '@clara/sqlite'

/** The history database is separate from the hub database on purpose. */
export type HistoryDatabase = SqliteDatabase

export const HISTORY_SCHEMA_VERSION = 1

const BUSY_TIMEOUT_MS = 5_000
const DATABASE_MODE = 0o600
const DIRECTORY_MODE = 0o700

type Migration = (db: HistoryDatabase) => void

/**
 * Retained history has its own schema and file. It is optional data, can be
 * cleared or vacuumed without touching the hub database, and keeps a
 * denormalized copy of the harness and Space/Project names so a tombstone
 * survives an adapter removal.
 */
const MIGRATIONS: Migration[] = [
  (db) => {
    db.exec(`
      CREATE TABLE history_threads (
        id TEXT PRIMARY KEY,
        harness_id TEXT NOT NULL,
        harness_thread_id TEXT NOT NULL,
        harness_kind TEXT,
        harness_label TEXT,
        space_id TEXT,
        project_id TEXT,
        harness_project_id TEXT,
        location_json TEXT,
        parent_id TEXT,
        root_id TEXT,
        title TEXT,
        agent TEXT,
        model_json TEXT,
        outcome TEXT,
        created_at INTEGER,
        updated_at INTEGER,
        idle_at INTEGER,
        archived_at INTEGER,
        captured_at INTEGER NOT NULL,
        source TEXT NOT NULL,
        status TEXT NOT NULL,
        message_count INTEGER NOT NULL DEFAULT 0,
        truncated INTEGER NOT NULL DEFAULT 0,
        cost REAL,
        tokens_json TEXT,
        content_hash TEXT,
        last_message_id TEXT,
        last_message_at INTEGER,
        exported_at INTEGER,
        last_export_id TEXT,
        schema_version INTEGER NOT NULL DEFAULT 1,
        UNIQUE(harness_id, harness_thread_id)
      );

      CREATE INDEX history_threads_space
        ON history_threads(space_id, updated_at);
      CREATE INDEX history_threads_project
        ON history_threads(project_id, updated_at);
      CREATE INDEX history_threads_harness
        ON history_threads(harness_id, harness_thread_id);
      CREATE INDEX history_threads_status
        ON history_threads(status, updated_at);

      CREATE TABLE history_messages (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        thread_id TEXT NOT NULL REFERENCES history_threads(id) ON DELETE CASCADE,
        message_id TEXT NOT NULL,
        type TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        text TEXT,
        message_json TEXT NOT NULL,
        cost REAL,
        tokens_json TEXT,
        updated_at INTEGER NOT NULL,
        UNIQUE(thread_id, message_id)
      );

      CREATE INDEX history_messages_thread
        ON history_messages(thread_id, created_at);

      CREATE TABLE history_exports (
        id TEXT PRIMARY KEY,
        created_at INTEGER NOT NULL,
        completed_at INTEGER,
        status TEXT NOT NULL,
        scope_json TEXT NOT NULL,
        path TEXT,
        bytes INTEGER,
        sha256 TEXT,
        thread_count INTEGER NOT NULL DEFAULT 0,
        message_count INTEGER NOT NULL DEFAULT 0,
        error TEXT
      );

      CREATE TABLE history_export_threads (
        export_id TEXT NOT NULL REFERENCES history_exports(id) ON DELETE CASCADE,
        thread_id TEXT NOT NULL,
        path TEXT NOT NULL,
        message_count INTEGER NOT NULL,
        last_seq INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (export_id, thread_id)
      );
    `)
  },
]

/** The default file name under the hub data directory. */
export function historyDatabasePath(dataDir: string): string {
  return `${dataDir.replace(/[\\/]$/, '')}/history.db`
}

export function openHistoryDatabase(path: string): HistoryDatabase {
  preparePath(path)
  const db = openSqlite(path)
  try {
    db.pragma('journal_mode = WAL')
    db.pragma('synchronous = NORMAL')
    db.pragma('foreign_keys = ON')
    db.pragma(`busy_timeout = ${BUSY_TIMEOUT_MS}`)
    migrate(db)
    secureFiles(path)
    return db
  } catch (cause) {
    db.close()
    throw cause
  }
}

export function closeHistoryDatabase(db: HistoryDatabase): void {
  try {
    db.pragma('wal_checkpoint(TRUNCATE)')
  } catch {
    // The close below is still the important step.
  }
  db.close()
}

export function historySchemaVersion(db: HistoryDatabase): number {
  return db.pragma('user_version', { simple: true }) as number
}

function migrate(db: HistoryDatabase): void {
  const current = historySchemaVersion(db)
  if (!Number.isInteger(current) || current < 0 || current > MIGRATIONS.length) {
    throw new Error(
      `History schema version ${current} is not supported (expected 0-${MIGRATIONS.length})`
    )
  }
  for (let version = current; version < MIGRATIONS.length; version += 1) {
    const migration = MIGRATIONS[version]
    if (!migration) continue
    const run = db.transaction(() => {
      migration(db)
      db.pragma(`user_version = ${version + 1}`)
    })
    run()
  }
}

function preparePath(path: string): void {
  mkdirSync(dirname(path), { recursive: true, mode: DIRECTORY_MODE })
  if (!existsSync(path)) {
    closeSync(openSync(path, 'a', DATABASE_MODE))
  }
  chmodSync(path, DATABASE_MODE)
}

function secureFiles(path: string): void {
  for (const candidate of [path, `${path}-wal`, `${path}-shm`]) {
    try {
      if (existsSync(candidate)) chmodSync(candidate, DATABASE_MODE)
    } catch {
      // Permissions are best effort after the first chmod of the database.
    }
  }
}
