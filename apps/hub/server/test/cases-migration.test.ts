import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { afterEach, describe, expect, it } from 'vitest'
import { CaseStore } from '../src/cases/store.ts'
import {
  DEFAULT_SETTINGS,
  SCHEMA_VERSION,
  closeDatabase,
  openDatabase,
  schemaVersion,
} from '../src/store/database.ts'

const dirs: string[] = []

function tempDbPath(): string {
  const dir = mkdtempSync(join(tmpdir(), 'clara-cases-migration-'))
  dirs.push(dir)
  return join(dir, 'clara.db')
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function tableNames(db: Database.Database): string[] {
  return (
    db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'clara_case%' ORDER BY name"
      )
      .all() as Array<{ name: string }>
  ).map((row) => row.name)
}

function columnNames(db: Database.Database, table: string): string[] {
  return (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map(
    (row) => row.name
  )
}

describe('Cases schema migration', () => {
  it('clears legacy Case data and settings without touching Spaces, Projects, or threads', () => {
    const path = tempDbPath()
    const legacy = new Database(path)
    legacy.pragma('foreign_keys = OFF')
    legacy.exec(`
      CREATE TABLE settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE clara_spaces (
        id TEXT PRIMARY KEY,
        name TEXT,
        archived_at INTEGER,
        last_active_at INTEGER,
        default_project_id TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE clara_projects (
        id TEXT PRIMARY KEY,
        space_id TEXT NOT NULL,
        canonical TEXT NOT NULL,
        name TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE clara_threads (
        id TEXT PRIMARY KEY,
        harness_id TEXT NOT NULL,
        thread_id TEXT NOT NULL,
        space_id TEXT,
        project_id TEXT,
        title_override TEXT,
        archived_at INTEGER,
        first_seen_at INTEGER NOT NULL,
        last_seen_at INTEGER NOT NULL
      );

      CREATE TABLE history_threads (
        thread_id TEXT PRIMARY KEY,
        harness_id TEXT,
        harness_thread_id TEXT,
        space_id TEXT,
        project_id TEXT,
        project_json TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE clara_cases (
        id TEXT PRIMARY KEY,
        harness_id TEXT NOT NULL,
        thread_id TEXT NOT NULL,
        space_id TEXT,
        project_id TEXT,
        title TEXT,
        status TEXT NOT NULL DEFAULT 'draft',
        notes TEXT NOT NULL DEFAULT '',
        summary TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE clara_case_threads (
        case_id TEXT NOT NULL,
        harness_id TEXT NOT NULL,
        thread_id TEXT NOT NULL,
        role TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (case_id, harness_id, thread_id)
      ) WITHOUT ROWID;

      CREATE TABLE clara_case_revisions (
        id TEXT PRIMARY KEY,
        case_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        summary TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE clara_case_steps (
        case_id TEXT NOT NULL,
        step TEXT NOT NULL,
        status TEXT NOT NULL,
        PRIMARY KEY (case_id, step)
      ) WITHOUT ROWID;

      INSERT INTO settings VALUES ('features.opencode', 'true', 1);
      INSERT INTO settings VALUES ('cases.enabled', 'true', 1);
      INSERT INTO settings VALUES ('cases.target', '"fixed"', 1);
      INSERT INTO settings VALUES ('cases.model', '"model-1"', 1);

      INSERT INTO clara_spaces VALUES ('space-1', 'Demo', NULL, NULL, 'project-1', 1, 1);
      INSERT INTO clara_projects VALUES ('project-1', 'space-1', '/repo/demo', 'Demo', 1, 1);
      INSERT INTO clara_threads
        (id, harness_id, thread_id, space_id, project_id, title_override, archived_at,
         first_seen_at, last_seen_at)
        VALUES ('thread-public-1', 'harness-a', 'root', 'space-1', 'project-1', 'Root', NULL, 1, 2);
      INSERT INTO history_threads
        (thread_id, harness_id, harness_thread_id, space_id, project_id, project_json,
         created_at, updated_at)
        VALUES ('thread-public-1', 'harness-a', 'root', 'space-1', 'project-1', '{}', 1, 2);

      INSERT INTO clara_cases
        (id, harness_id, thread_id, space_id, project_id, title, status, notes,
         summary, created_at, updated_at)
        VALUES ('case-old', 'harness-a', 'root', 'space-1', 'project-1', 'Old', 'closed',
                'old notes', 'old summary', 1, 1);
      INSERT INTO clara_case_threads
        (case_id, harness_id, thread_id, role, created_at, updated_at)
        VALUES ('case-old', 'harness-a', 'root', 'root', 1, 1);
      INSERT INTO clara_case_revisions VALUES ('rev-old', 'case-old', 'outcome', 'done', 1);
      INSERT INTO clara_case_steps VALUES ('case-old', 'summary', 'succeeded');

      PRAGMA user_version = 43;
    `)
    legacy.close()

    const db = openDatabase(path)
    try {
      expect(schemaVersion(db)).toBe(SCHEMA_VERSION)
      expect(tableNames(db as unknown as Database.Database)).toEqual([
        'clara_case_agent_tokens',
        'clara_case_logs',
        'clara_case_threads',
        'clara_cases',
      ])
      expect(columnNames(db as unknown as Database.Database, 'clara_cases')).not.toContain(
        'project_id'
      )
      expect(columnNames(db as unknown as Database.Database, 'clara_cases')).toEqual(
        expect.arrayContaining(['space_id', 'closed_at', 'created_by_kind'])
      )
      expect(columnNames(db as unknown as Database.Database, 'clara_case_threads')).toEqual(
        expect.arrayContaining(['case_id', 'harness_id', 'thread_id', 'created_at'])
      )
      expect(columnNames(db as unknown as Database.Database, 'clara_case_threads')).not.toContain(
        'role'
      )
      expect(columnNames(db as unknown as Database.Database, 'clara_threads')).toContain(
        'parent_thread_id'
      )

      expect(db.prepare('SELECT COUNT(*) AS n FROM clara_cases').get()).toEqual({ n: 0 })
      expect(db.prepare('SELECT COUNT(*) AS n FROM clara_case_threads').get()).toEqual({ n: 0 })
      expect(db.prepare('SELECT COUNT(*) AS n FROM clara_case_logs').get()).toEqual({ n: 0 })

      const settings = db
        .prepare("SELECT key FROM settings WHERE key LIKE 'cases.%'")
        .all() as Array<{ key: string }>
      expect(settings).toEqual([])
      expect(
        db.prepare("SELECT value FROM settings WHERE key = 'features.opencode'").get()
      ).toEqual({ value: 'true' })

      expect(db.prepare('SELECT id, name FROM clara_spaces').all()).toEqual([
        { id: 'space-1', name: 'Demo' },
      ])
      expect(db.prepare('SELECT id, space_id, canonical FROM clara_projects').all()).toEqual([
        { id: 'project-1', space_id: 'space-1', canonical: '/repo/demo' },
      ])
      expect(
        db
          .prepare(
            'SELECT id, harness_id, thread_id, space_id, project_id, title_override FROM clara_threads'
          )
          .all()
      ).toEqual([
        {
          id: 'thread-public-1',
          harness_id: 'harness-a',
          thread_id: 'root',
          space_id: 'space-1',
          project_id: 'project-1',
          title_override: 'Root',
        },
      ])
      expect(
        db
          .prepare(
            'SELECT thread_id, harness_id, harness_thread_id, space_id, project_id FROM history_threads'
          )
          .all()
      ).toEqual([
        {
          thread_id: 'thread-public-1',
          harness_id: 'harness-a',
          harness_thread_id: 'root',
          space_id: 'space-1',
          project_id: 'project-1',
        },
      ])
      expect(db.pragma('foreign_key_check')).toEqual([])
    } finally {
      closeDatabase(db)
    }
  })

  it('creates the normalized Case schema on fresh installs', () => {
    const path = tempDbPath()
    const db = openDatabase(path)
    try {
      expect(schemaVersion(db)).toBe(SCHEMA_VERSION)
      expect(tableNames(db as unknown as Database.Database)).toEqual([
        'clara_case_agent_tokens',
        'clara_case_logs',
        'clara_case_threads',
        'clara_cases',
      ])
      expect(Object.keys(DEFAULT_SETTINGS).some((key) => key.startsWith('cases.'))).toBe(false)
      const keys = (db.prepare('SELECT key FROM settings').all() as Array<{ key: string }>).map(
        (row) => row.key
      )
      expect(keys.some((key) => key.startsWith('cases.'))).toBe(false)

      db.prepare(
        "INSERT INTO clara_spaces (id, created_at, updated_at) VALUES ('space-1', 1, 1)"
      ).run()
      const store = new CaseStore(db)
      const created = store.create({
        spaceID: 'space-1',
        name: 'Fresh Case',
        description: '',
        createdBy: { kind: 'human', id: 'owner', name: 'Owner' },
      })
      expect(store.get(created.id)).toMatchObject({ name: 'Fresh Case', spaceID: 'space-1' })
    } finally {
      closeDatabase(db)
    }
  })

  it('carries archived Cases over as closed Cases', () => {
    const path = tempDbPath()
    const fresh = openDatabase(path)
    fresh.exec(`
      INSERT INTO clara_spaces (id, created_at, updated_at) VALUES ('space-1', 1, 1);
      INSERT INTO clara_cases
        (id, space_id, name, created_by_kind, created_by_id, created_by_name,
         created_at, updated_at, closed_at)
      VALUES ('open', 'space-1', 'Open', 'human', 'owner', 'Owner', 1, 1, NULL),
             ('done', 'space-1', 'Done', 'human', 'owner', 'Owner', 1, 2, 5);
      DROP INDEX clara_cases_space_closed_updated;
      DROP INDEX clara_cases_closed_updated;
      ALTER TABLE clara_cases RENAME COLUMN closed_at TO archived_at;
      CREATE INDEX clara_cases_space_archived_updated
        ON clara_cases(space_id, archived_at, updated_at);
      CREATE INDEX clara_cases_archived_updated ON clara_cases(archived_at, updated_at);
    `)
    // The schema version just before the archived_at to closed_at rename.
    fresh.pragma('user_version = 49')
    closeDatabase(fresh)

    const db = openDatabase(path)
    try {
      expect(schemaVersion(db)).toBe(SCHEMA_VERSION)
      const store = new CaseStore(db)
      expect(store.list({ view: 'open' }).map((item) => item.id)).toEqual(['open'])
      expect(store.list({ view: 'closed' })).toMatchObject([{ id: 'done', closedAt: 5 }])
    } finally {
      closeDatabase(db)
    }
  })
})
