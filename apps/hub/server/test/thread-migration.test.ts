import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  SCHEMA_VERSION,
  closeDatabase,
  openDatabase,
  schemaVersion,
} from '../src/store/database.ts'

let dir: string
let path: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'clara-thread-migration-'))
  path = join(dir, 'clara.db')
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

function seedLegacyDatabase(): void {
  const legacy = new Database(path)
  legacy.exec(`
    CREATE TABLE clara_sessions (
      harness_id TEXT NOT NULL,
      session_id TEXT NOT NULL,
      space_id TEXT,
      project_id TEXT,
      location_id TEXT,
      title_override TEXT,
      archived_at INTEGER,
      snoozed_at INTEGER,
      viewed_at INTEGER,
      unread_at INTEGER,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      first_seen_at INTEGER NOT NULL,
      last_seen_at INTEGER NOT NULL,
      PRIMARY KEY (harness_id, session_id)
    );

    CREATE INDEX clara_sessions_session ON clara_sessions(session_id);
    CREATE INDEX clara_sessions_space ON clara_sessions(space_id);
    CREATE INDEX clara_sessions_project ON clara_sessions(project_id);
    CREATE INDEX clara_sessions_location ON clara_sessions(location_id);

    INSERT INTO clara_sessions
      (harness_id, session_id, space_id, project_id, location_id, title_override,
       archived_at, snoozed_at, viewed_at, unread_at, metadata_json, first_seen_at, last_seen_at)
    VALUES
      ('harness-a', 'thread-1', 'space-1', 'project-1', 'location-1', 'Keep me',
       111, NULL, 222, 333, '{"pinned":true}', 100, 200);

    CREATE TABLE panel_users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL,
      disabled INTEGER NOT NULL DEFAULT 0,
      session_version INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      last_login_at INTEGER
    );

    INSERT INTO panel_users
      (id, username, password_hash, role, disabled, session_version, created_at, updated_at)
    VALUES ('user-1', 'admin', 'hash', 'superadmin', 0, 7, 10, 20);

    CREATE TABLE panel_sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES panel_users(id) ON DELETE CASCADE,
      session_version INTEGER NOT NULL,
      remember INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      last_seen INTEGER NOT NULL,
      idle_expires_at INTEGER NOT NULL,
      absolute_expires_at INTEGER NOT NULL
    );

    CREATE INDEX panel_sessions_user ON panel_sessions(user_id);
    CREATE INDEX panel_sessions_expiry
      ON panel_sessions(idle_expires_at, absolute_expires_at);

    INSERT INTO panel_sessions
      (token_hash, user_id, session_version, remember, created_at, last_seen,
       idle_expires_at, absolute_expires_at)
    VALUES ('token-hash', 'user-1', 7, 1, 10, 11, 12, 13);

    PRAGMA user_version = 23;
  `)
  legacy.close()
}

function tableNames(db: ReturnType<typeof openDatabase>): Set<string> {
  const rows = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
    .all() as Array<{ name: string }>
  return new Set(rows.map((row) => row.name))
}

function columnNames(db: ReturnType<typeof openDatabase>, table: string): Set<string> {
  const rows = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>
  return new Set(rows.map((row) => row.name))
}

function indexNames(db: ReturnType<typeof openDatabase>): Set<string> {
  const rows = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name NOT LIKE 'sqlite_%'")
    .all() as Array<{ name: string }>
  return new Set(rows.map((row) => row.name))
}

describe('thread and login database migration', () => {
  it('renames conversation tables and columns while preserving every row', () => {
    seedLegacyDatabase()
    const db = openDatabase(path)
    try {
      expect(schemaVersion(db)).toBe(SCHEMA_VERSION)
      const tables = tableNames(db)
      expect(tables.has('clara_threads')).toBe(true)
      expect(tables.has('clara_sessions')).toBe(false)

      const columns = columnNames(db, 'clara_threads')
      expect(columns.has('thread_id')).toBe(true)
      expect(columns.has('session_id')).toBe(false)

      const thread = db
        .prepare(
          `SELECT harness_id, thread_id, space_id, project_id, location_id,
                  title_override, archived_at, viewed_at, unread_at,
                  metadata_json, first_seen_at, last_seen_at
             FROM clara_threads`
        )
        .get() as Record<string, unknown>
      expect(thread).toEqual({
        harness_id: 'harness-a',
        thread_id: 'thread-1',
        space_id: 'space-1',
        project_id: 'project-1',
        location_id: 'location-1',
        title_override: 'Keep me',
        archived_at: 111,
        viewed_at: 222,
        unread_at: 333,
        metadata_json: '{"pinned":true}',
        first_seen_at: 100,
        last_seen_at: 200,
      })

      const indexes = indexNames(db)
      expect(indexes.has('clara_threads_thread')).toBe(true)
      expect(indexes.has('clara_threads_space')).toBe(true)
      expect(indexes.has('clara_threads_project')).toBe(true)
      expect(indexes.has('clara_threads_location')).toBe(true)
      expect([...indexes].some((name) => name.startsWith('clara_sessions_'))).toBe(false)
    } finally {
      closeDatabase(db)
    }
  })

  it('renames panel logins and the credential generation while preserving rows', () => {
    seedLegacyDatabase()
    const db = openDatabase(path)
    try {
      const tables = tableNames(db)
      expect(tables.has('panel_logins')).toBe(true)
      expect(tables.has('panel_sessions')).toBe(false)

      const loginColumns = columnNames(db, 'panel_logins')
      expect(loginColumns.has('login_version')).toBe(true)
      expect(loginColumns.has('session_version')).toBe(false)

      const userColumns = columnNames(db, 'panel_users')
      expect(userColumns.has('login_version')).toBe(true)
      expect(userColumns.has('session_version')).toBe(false)

      const login = db
        .prepare(
          `SELECT token_hash, user_id, login_version, remember,
                  created_at, last_seen, idle_expires_at, absolute_expires_at
             FROM panel_logins`
        )
        .get() as Record<string, unknown>
      expect(login).toEqual({
        token_hash: 'token-hash',
        user_id: 'user-1',
        login_version: 7,
        remember: 1,
        created_at: 10,
        last_seen: 11,
        idle_expires_at: 12,
        absolute_expires_at: 13,
      })

      const user = db
        .prepare('SELECT login_version FROM panel_users WHERE id = ?')
        .get('user-1') as { login_version: number }
      expect(user.login_version).toBe(7)

      const indexes = indexNames(db)
      expect(indexes.has('panel_logins_user')).toBe(true)
      expect(indexes.has('panel_logins_expiry')).toBe(true)
      expect(indexes.has('panel_sessions_user')).toBe(false)
      expect(indexes.has('panel_sessions_expiry')).toBe(false)
    } finally {
      closeDatabase(db)
    }
  })

  it('is idempotent when the database is reopened at the new version', () => {
    seedLegacyDatabase()
    const first = openDatabase(path)
    closeDatabase(first)

    const second = openDatabase(path)
    try {
      expect(schemaVersion(second)).toBe(SCHEMA_VERSION)
      const rows = second.prepare('SELECT COUNT(*) AS count FROM clara_threads').get() as {
        count: number
      }
      expect(rows.count).toBe(1)
      const logins = second.prepare('SELECT COUNT(*) AS count FROM panel_logins').get() as {
        count: number
      }
      expect(logins.count).toBe(1)
    } finally {
      closeDatabase(second)
    }
  })

  it('rebuilds clara_threads so id is NOT NULL while preserving and backfilling rows', () => {
    const seed = openDatabase(path)
    try {
      seed.pragma('foreign_keys = OFF')
      seed.exec(`
        DROP INDEX IF EXISTS clara_threads_id;
        DROP TABLE clara_threads;
        CREATE TABLE clara_threads (
          id TEXT,
          harness_id TEXT NOT NULL,
          thread_id TEXT NOT NULL,
          space_id TEXT,
          project_id TEXT,
          location_id TEXT,
          title_override TEXT,
          archived_at INTEGER,
          snoozed_at INTEGER,
          viewed_at INTEGER,
          unread_at INTEGER,
          metadata_json TEXT NOT NULL DEFAULT '{}',
          first_seen_at INTEGER NOT NULL,
          last_seen_at INTEGER NOT NULL,
          PRIMARY KEY (harness_id, thread_id)
        );
        CREATE UNIQUE INDEX clara_threads_id ON clara_threads(id);

        INSERT INTO clara_threads
          (id, harness_id, thread_id, space_id, project_id, location_id, title_override,
           archived_at, snoozed_at, viewed_at, unread_at, metadata_json,
           first_seen_at, last_seen_at)
        VALUES
          ('keep-existing', 'harness-a', 'thread-1', 'space-1', 'project-1', 'location-1',
           'Keep me', 111, NULL, 222, 333, '{"pinned":true}', 100, 200),
          (NULL, 'harness-a', 'thread-2', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL,
           '{}', 101, 201),
          ('', 'harness-a', 'thread-3', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL,
           '{}', 102, 202);
        PRAGMA user_version = 32;
      `)
      seed.pragma('foreign_keys = ON')
    } finally {
      closeDatabase(seed)
    }

    const db = openDatabase(path)
    try {
      expect(schemaVersion(db)).toBe(SCHEMA_VERSION)
      const columns = db.prepare('PRAGMA table_info(clara_threads)').all() as Array<{
        name: string
        notnull: number
      }>
      expect(columns.find((column) => column.name === 'id')?.notnull).toBe(1)

      const rows = db
        .prepare(
          `SELECT id, harness_id, thread_id, title_override, archived_at, metadata_json
             FROM clara_threads ORDER BY thread_id`
        )
        .all() as Array<Record<string, unknown>>
      expect(rows).toHaveLength(3)
      expect(rows[0]).toMatchObject({
        id: 'keep-existing',
        harness_id: 'harness-a',
        thread_id: 'thread-1',
        title_override: 'Keep me',
        archived_at: 111,
        metadata_json: '{"pinned":true}',
      })
      expect(typeof rows[1]?.id).toBe('string')
      expect(String(rows[1]?.id).length).toBeGreaterThan(0)
      expect(typeof rows[2]?.id).toBe('string')
      expect(String(rows[2]?.id).length).toBeGreaterThan(0)
      expect(rows[1]?.id).not.toBe(rows[2]?.id)

      expect(() =>
        db
          .prepare(
            `INSERT INTO clara_threads
               (id, harness_id, thread_id, first_seen_at, last_seen_at)
             VALUES (NULL, 'harness-a', 'thread-null', 1, 1)`
          )
          .run()
      ).toThrow(/NOT NULL/)
      const indexes = indexNames(db)
      expect(indexes.has('clara_threads_id')).toBe(true)
      expect(indexes.has('clara_threads_thread')).toBe(true)
    } finally {
      closeDatabase(db)
    }
  })

  it('adds display/routing metadata columns to an existing v34 database without losing rows', () => {
    const legacy = new Database(path)
    legacy.exec(`
      CREATE TABLE clara_threads (
        id TEXT NOT NULL,
        harness_id TEXT NOT NULL,
        thread_id TEXT NOT NULL,
        space_id TEXT,
        project_id TEXT,
        location_id TEXT,
        title_override TEXT,
        archived_at INTEGER,
        snoozed_at INTEGER,
        viewed_at INTEGER,
        unread_at INTEGER,
        metadata_json TEXT NOT NULL DEFAULT '{}',
        first_seen_at INTEGER NOT NULL,
        last_seen_at INTEGER NOT NULL,
        PRIMARY KEY (harness_id, thread_id)
      );
      INSERT INTO clara_threads
        (id, harness_id, thread_id, space_id, project_id, location_id, title_override,
         metadata_json, first_seen_at, last_seen_at)
      VALUES
        ('public-1', 'harness-a', 'ses-1', 'space-1', 'project-1', 'location-1', 'Keep me',
         '{"pinned":true}', 100, 200);

      CREATE TABLE history_threads (
        thread_id TEXT PRIMARY KEY,
        harness_id TEXT,
        harness_thread_id TEXT,
        status TEXT NOT NULL DEFAULT 'pending'
          CHECK (status IN ('pending', 'ready', 'incomplete')),
        last_capture_at INTEGER,
        last_error TEXT,
        gap TEXT,
        snapshot_digest TEXT,
        revision INTEGER,
        message_count INTEGER NOT NULL DEFAULT 0,
        deleting INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      INSERT INTO history_threads
        (thread_id, harness_id, harness_thread_id, status, message_count, created_at, updated_at)
      VALUES ('public-1', 'harness-a', 'ses-1', 'ready', 2, 100, 200);

      PRAGMA user_version = 34;
    `)
    legacy.close()

    const db = openDatabase(path)
    try {
      expect(schemaVersion(db)).toBe(SCHEMA_VERSION)
      const threadColumns = columnNames(db, 'clara_threads')
      for (const column of [
        'adapter_title',
        'harness_project_id',
        'thread_created_at',
        'thread_updated_at',
        'signals_json',
        'inbox_at',
      ]) {
        expect(threadColumns.has(column)).toBe(true)
      }
      const historyColumns = columnNames(db, 'history_threads')
      for (const column of [
        'space_id',
        'project_id',
        'location_id',
        'location_directory',
        'harness_project_id',
        'adapter_title',
        'title_override',
        'thread_created_at',
        'thread_updated_at',
        'archived_at',
        'snoozed_at',
        'viewed_at',
        'unread_at',
        'inbox_at',
        'thread_metadata_json',
      ]) {
        expect(historyColumns.has(column)).toBe(true)
      }

      expect(
        db
          .prepare(
            `SELECT id, harness_id, thread_id, space_id, project_id, location_id,
                    title_override, adapter_title, metadata_json
               FROM clara_threads`
          )
          .get()
      ).toEqual({
        id: 'public-1',
        harness_id: 'harness-a',
        thread_id: 'ses-1',
        space_id: 'space-1',
        project_id: 'project-1',
        location_id: 'location-1',
        title_override: 'Keep me',
        adapter_title: null,
        metadata_json: '{"pinned":true}',
      })
      expect(
        db
          .prepare(
            `SELECT thread_id, status, message_count, adapter_title, title_override,
                    thread_metadata_json
               FROM history_threads`
          )
          .get()
      ).toEqual({
        thread_id: 'public-1',
        status: 'ready',
        message_count: 2,
        adapter_title: null,
        title_override: null,
        thread_metadata_json: '{}',
      })
    } finally {
      closeDatabase(db)
    }
  })

  it('skips a partial database without conversation or login tables', () => {
    const legacy = new Database(path)
    legacy.pragma('user_version = 23')
    legacy.close()

    const db = openDatabase(path)
    try {
      expect(schemaVersion(db)).toBe(SCHEMA_VERSION)
      const tables = tableNames(db)
      expect(tables.has('clara_threads')).toBe(false)
      expect(tables.has('panel_logins')).toBe(false)
    } finally {
      closeDatabase(db)
    }
  })
})
