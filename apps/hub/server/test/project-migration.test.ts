import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SCHEMA_VERSION, closeDatabase, openDatabase } from '../src/store/database.ts'

let dir: string
let path: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'clara-project-migration-'))
  path = join(dir, 'clara.db')
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

describe('space, project, and location migration', () => {
  it('groups legacy workspaces by canonical path and relinks threads', () => {
    const legacy = new Database(path)
    legacy.pragma('foreign_keys = ON')
    legacy.exec(`
      CREATE TABLE harness_identities (
        harness_id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        first_seen_at INTEGER NOT NULL,
        last_seen_at INTEGER NOT NULL,
        retired_at INTEGER
      );

      CREATE TABLE clara_projects (
        id TEXT PRIMARY KEY,
        canonical TEXT NOT NULL UNIQUE,
        name TEXT,
        icon_json TEXT,
        commands_json TEXT,
        startup_script TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE harness_project_links (
        harness_id TEXT NOT NULL REFERENCES harness_identities(harness_id) ON DELETE CASCADE,
        harness_project_id TEXT NOT NULL,
        project_id TEXT NOT NULL REFERENCES clara_projects(id) ON DELETE CASCADE,
        last_seen_at INTEGER NOT NULL,
        PRIMARY KEY (harness_id, harness_project_id)
      );

      CREATE TABLE clara_sessions (
        harness_id TEXT NOT NULL REFERENCES harness_identities(harness_id) ON DELETE CASCADE,
        session_id TEXT NOT NULL,
        project_id TEXT NOT NULL,
        title_override TEXT,
        archived_at INTEGER,
        snoozed_at INTEGER,
        viewed_at INTEGER,
        metadata_json TEXT NOT NULL DEFAULT '{}',
        first_seen_at INTEGER NOT NULL,
        last_seen_at INTEGER NOT NULL,
        PRIMARY KEY (harness_id, session_id)
      );

      INSERT INTO harness_identities (harness_id, kind, first_seen_at, last_seen_at)
      VALUES ('harness-a', 'opencode', 1, 1);

      INSERT INTO clara_projects
        (id, canonical, name, created_at, updated_at)
      VALUES ('p_legacy', '/repo/demo', 'Legacy', 10, 20);

      INSERT INTO harness_project_links
        (harness_id, harness_project_id, project_id, last_seen_at)
      VALUES
        ('harness-a', 'hp1', 'p_legacy', 30),
        ('harness-a', 'hp2', 'p_legacy', 31);

      INSERT INTO clara_sessions
        (harness_id, session_id, project_id, first_seen_at, last_seen_at)
      VALUES ('harness-a', 's1', 'p_legacy', 40, 50);

      PRAGMA user_version = 10;
    `)
    legacy.close()

    const db = openDatabase(path)
    try {
      expect(db.pragma('user_version', { simple: true })).toBe(SCHEMA_VERSION)

      const space = db.prepare('SELECT id, name, default_project_id FROM clara_spaces').get() as {
        id: string
        name: string
        default_project_id: string
      }
      expect(space.name).toBe('Legacy')
      expect(space.id).toMatch(/^s_/)
      expect(space.default_project_id).toMatch(/^p_/)

      const spaceColumns = db.prepare('PRAGMA table_info(clara_spaces)').all() as Array<{
        name: string
      }>
      const spaceColumnNames = spaceColumns.map((column) => column.name)
      expect(spaceColumnNames).toContain('startup_script')
      expect(spaceColumnNames).not.toContain('commands_json')

      const project = db
        .prepare('SELECT id, space_id, canonical, default_location_id FROM clara_projects')
        .get() as {
        id: string
        space_id: string
        canonical: string
        default_location_id: string
      }
      expect(project).toMatchObject({ space_id: space.id, canonical: '/repo/demo' })
      expect(project.id).toMatch(/^p_/)
      expect(project.id).toBe(space.default_project_id)

      const projectColumns = db.prepare('PRAGMA table_info(clara_projects)').all() as Array<{
        name: string
      }>
      const projectColumnNames = projectColumns.map((column) => column.name)
      for (const column of [
        'icon_json',
        'commands_json',
        'startup_script',
        'archived_at',
        'last_active_at',
      ]) {
        expect(projectColumnNames).not.toContain(column)
      }

      const location = db
        .prepare(
          `SELECT id, project_id, harness_id, directory, canonical
             FROM clara_project_locations
            WHERE project_id = ?`
        )
        .get(project.id) as {
        id: string
        project_id: string
        harness_id: string
        directory: string
        canonical: string
      }
      expect(location).toMatchObject({
        project_id: project.id,
        harness_id: 'harness-a',
        directory: '/repo/demo',
        canonical: '/repo/demo',
      })
      expect(location.id).toMatch(/^l_/)
      expect(project.default_location_id).toBe(location.id)

      const links = db
        .prepare(
          `SELECT harness_project_id, space_id, project_id, location_id
             FROM harness_project_links ORDER BY harness_project_id`
        )
        .all() as Array<{
        harness_project_id: string
        space_id: string
        project_id: string
        location_id: string
      }>
      expect(links).toEqual([
        {
          harness_project_id: 'hp1',
          space_id: space.id,
          project_id: project.id,
          location_id: location.id,
        },
        {
          harness_project_id: 'hp2',
          space_id: space.id,
          project_id: project.id,
          location_id: location.id,
        },
      ])

      const session = db
        .prepare(
          "SELECT space_id, project_id, location_id FROM clara_threads WHERE thread_id = 's1'"
        )
        .get() as { space_id: string; project_id: string; location_id: string }
      expect(session).toEqual({
        space_id: space.id,
        project_id: project.id,
        location_id: location.id,
      })
    } finally {
      closeDatabase(db)
    }
  })

  it('allows one harness project and directory in more than one space', () => {
    const legacy = new Database(path)
    legacy.pragma('foreign_keys = ON')
    legacy.exec(`
      CREATE TABLE harness_identities (
        harness_id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        first_seen_at INTEGER NOT NULL,
        last_seen_at INTEGER NOT NULL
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
        space_id TEXT NOT NULL REFERENCES clara_spaces(id) ON DELETE CASCADE,
        canonical TEXT NOT NULL,
        name TEXT,
        default_location_id TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        UNIQUE(space_id, canonical)
      );

      CREATE TABLE clara_project_locations (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES clara_projects(id) ON DELETE CASCADE,
        harness_id TEXT NOT NULL REFERENCES harness_identities(harness_id) ON DELETE CASCADE,
        directory TEXT NOT NULL,
        canonical TEXT,
        label TEXT,
        snapshot_json TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        last_seen_at INTEGER,
        UNIQUE(harness_id, directory)
      );

      CREATE TABLE harness_project_links (
        harness_id TEXT NOT NULL REFERENCES harness_identities(harness_id) ON DELETE CASCADE,
        harness_project_id TEXT NOT NULL,
        space_id TEXT NOT NULL REFERENCES clara_spaces(id) ON DELETE CASCADE,
        project_id TEXT REFERENCES clara_projects(id) ON DELETE CASCADE,
        location_id TEXT REFERENCES clara_project_locations(id) ON DELETE CASCADE,
        last_seen_at INTEGER NOT NULL,
        PRIMARY KEY (harness_id, harness_project_id)
      );

      CREATE TABLE clara_threads (
        harness_id TEXT NOT NULL REFERENCES harness_identities(harness_id) ON DELETE CASCADE,
        thread_id TEXT NOT NULL,
        space_id TEXT REFERENCES clara_spaces(id) ON DELETE CASCADE,
        project_id TEXT REFERENCES clara_projects(id) ON DELETE CASCADE,
        location_id TEXT REFERENCES clara_project_locations(id) ON DELETE SET NULL,
        first_seen_at INTEGER NOT NULL,
        last_seen_at INTEGER NOT NULL,
        PRIMARY KEY (harness_id, thread_id)
      );

      INSERT INTO harness_identities (harness_id, kind, first_seen_at, last_seen_at)
      VALUES ('harness-a', 'opencode', 1, 1);

      INSERT INTO clara_spaces (id, name, created_at, updated_at)
      VALUES ('s1', 'First', 1, 1), ('s2', 'Second', 1, 1);

      INSERT INTO clara_projects (id, space_id, canonical, created_at, updated_at)
      VALUES ('p1', 's1', '/repo/demo', 1, 1);

      INSERT INTO clara_project_locations
        (id, project_id, harness_id, directory, canonical, created_at, updated_at)
      VALUES ('l1', 'p1', 'harness-a', '/repo/demo', '/repo/demo', 1, 1);

      INSERT INTO harness_project_links
        (harness_id, harness_project_id, space_id, project_id, location_id, last_seen_at)
      VALUES ('harness-a', 'hp1', 's1', 'p1', 'l1', 1);

      INSERT INTO clara_threads
        (harness_id, thread_id, space_id, project_id, location_id, first_seen_at, last_seen_at)
      VALUES ('harness-a', 't1', 's1', 'p1', 'l1', 1, 1);

      PRAGMA user_version = 24;
    `)
    legacy.close()

    const db = openDatabase(path)
    try {
      expect(db.pragma('user_version', { simple: true })).toBe(SCHEMA_VERSION)

      // The rebuild must not clear references that pointed at the old table.
      const thread = db
        .prepare("SELECT location_id FROM clara_threads WHERE thread_id = 't1'")
        .get() as { location_id: string }
      expect(thread.location_id).toBe('l1')

      db.prepare(
        `INSERT INTO clara_projects (id, space_id, canonical, created_at, updated_at)
         VALUES ('p2', 's2', '/repo/demo', 2, 2)`
      ).run()
      db.prepare(
        `INSERT INTO clara_project_locations
           (id, project_id, harness_id, directory, canonical, created_at, updated_at)
         VALUES ('l2', 'p2', 'harness-a', '/repo/demo', '/repo/demo', 2, 2)`
      ).run()
      db.prepare(
        `INSERT INTO harness_project_links
           (harness_id, harness_project_id, space_id, project_id, location_id, last_seen_at)
         VALUES ('harness-a', 'hp1', 's2', 'p2', 'l2', 2)`
      ).run()

      expect(
        db
          .prepare(
            "SELECT COUNT(*) AS count FROM clara_project_locations WHERE harness_id = 'harness-a' AND directory = '/repo/demo'"
          )
          .get()
      ).toEqual({ count: 2 })
      expect(
        db
          .prepare(
            "SELECT COUNT(*) AS count FROM harness_project_links WHERE harness_id = 'harness-a' AND harness_project_id = 'hp1'"
          )
          .get()
      ).toEqual({ count: 2 })
      expect(db.pragma('foreign_key_check')).toEqual([])
    } finally {
      closeDatabase(db)
    }
  })

  it('leaves a cleared location unresolved and nulls its thread references', () => {
    const legacy = new Database(path)
    legacy.pragma('foreign_keys = ON')
    legacy.exec(`
      CREATE TABLE harness_identities (
        harness_id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        first_seen_at INTEGER NOT NULL,
        last_seen_at INTEGER NOT NULL,
        retired_at INTEGER
      );

      CREATE TABLE clara_projects (
        id TEXT PRIMARY KEY,
        name TEXT,
        icon_json TEXT,
        commands_json TEXT,
        startup_script TEXT,
        archived_at INTEGER,
        last_active_at INTEGER,
        default_workspace_id TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE clara_project_workspaces (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES clara_projects(id) ON DELETE CASCADE,
        harness_id TEXT NOT NULL REFERENCES harness_identities(harness_id) ON DELETE CASCADE,
        directory TEXT NOT NULL,
        canonical TEXT,
        label TEXT,
        snapshot_json TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        last_seen_at INTEGER
      );

      CREATE TABLE harness_project_links (
        harness_id TEXT NOT NULL REFERENCES harness_identities(harness_id) ON DELETE CASCADE,
        harness_project_id TEXT NOT NULL,
        project_id TEXT NOT NULL REFERENCES clara_projects(id) ON DELETE CASCADE,
        workspace_id TEXT REFERENCES clara_project_workspaces(id) ON DELETE CASCADE,
        last_seen_at INTEGER NOT NULL,
        PRIMARY KEY (harness_id, harness_project_id)
      );

      CREATE TABLE clara_sessions (
        harness_id TEXT NOT NULL REFERENCES harness_identities(harness_id) ON DELETE CASCADE,
        session_id TEXT NOT NULL,
        project_id TEXT NOT NULL,
        workspace_id TEXT REFERENCES clara_project_workspaces(id) ON DELETE SET NULL,
        title_override TEXT,
        archived_at INTEGER,
        snoozed_at INTEGER,
        viewed_at INTEGER,
        metadata_json TEXT NOT NULL DEFAULT '{}',
        first_seen_at INTEGER NOT NULL,
        last_seen_at INTEGER NOT NULL,
        PRIMARY KEY (harness_id, session_id)
      );

      INSERT INTO harness_identities (harness_id, kind, first_seen_at, last_seen_at)
      VALUES ('harness-a', 'opencode', 1, 1);

      INSERT INTO clara_projects (id, name, created_at, updated_at)
      VALUES ('p_bad', 'Bad', 10, 20);

      INSERT INTO clara_project_workspaces
        (id, project_id, harness_id, directory, canonical, created_at, updated_at, last_seen_at)
      VALUES ('w_bad', 'p_bad', 'harness-a', '/repo/clara', '/home/opencode', 10, 20, 30);

      INSERT INTO harness_project_links
        (harness_id, harness_project_id, project_id, workspace_id, last_seen_at)
      VALUES ('harness-a', 'hp_home', 'p_bad', 'w_bad', 30);

      INSERT INTO clara_sessions
        (harness_id, session_id, project_id, workspace_id, first_seen_at, last_seen_at)
      VALUES ('harness-a', 's1', 'p_bad', 'w_bad', 40, 50);

      PRAGMA user_version = 11;
    `)
    legacy.close()

    const repaired = openDatabase(path)
    try {
      expect(repaired.pragma('user_version', { simple: true })).toBe(SCHEMA_VERSION)
      const location = repaired
        .prepare(
          'SELECT canonical, snapshot_json, last_seen_at FROM clara_project_locations WHERE directory = ?'
        )
        .get('/repo/clara') as {
        canonical: string | null
        snapshot_json: string | null
        last_seen_at: number | null
      }
      expect(location).toEqual({ canonical: null, snapshot_json: null, last_seen_at: null })

      const link = repaired
        .prepare("SELECT 1 FROM harness_project_links WHERE harness_project_id = 'hp_home'")
        .get()
      expect(link).toBeUndefined()

      const session = repaired
        .prepare(
          "SELECT space_id, project_id, location_id FROM clara_threads WHERE thread_id = 's1'"
        )
        .get() as {
        space_id: string | null
        project_id: string | null
        location_id: string | null
      }
      expect(session).toEqual({ space_id: null, project_id: null, location_id: null })
    } finally {
      closeDatabase(repaired)
    }
  })
})

describe('repository identity migration', () => {
  it('keeps projects and threads, clears legacy Cases, and adds devices already in use', () => {
    closeDatabase(openDatabase(path))
    const old = new Database(path)
    old.pragma('foreign_keys = OFF')
    // Recreate the version 41 shape of the tables this migration changes.
    old.exec(`
      DROP TABLE clara_space_devices;
      ALTER TABLE clara_project_locations DROP COLUMN repository_key;
      ALTER TABLE clara_project_locations DROP COLUMN missing_since;
      ALTER TABLE harness_project_links DROP COLUMN retained;
      DROP TABLE clara_projects;
      CREATE TABLE clara_projects (
        id TEXT PRIMARY KEY,
        space_id TEXT NOT NULL REFERENCES clara_spaces(id) ON DELETE CASCADE,
        canonical TEXT NOT NULL,
        name TEXT,
        default_location_id TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        UNIQUE(space_id, canonical)
      );
      CREATE INDEX clara_projects_space ON clara_projects(space_id);
      DROP TABLE clara_cases;
      CREATE TABLE clara_cases (
        id TEXT PRIMARY KEY,
        harness_id TEXT NOT NULL,
        thread_id TEXT NOT NULL,
        space_id TEXT,
        project_id TEXT,
        title TEXT,
        status TEXT NOT NULL DEFAULT 'draft',
        notes TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      INSERT INTO harness_identities (harness_id, kind, first_seen_at, last_seen_at)
        VALUES ('h1', 'claude', 1, 1);
      INSERT INTO clara_spaces (id, name, created_at, updated_at) VALUES ('s1', 'Demo', 1, 1);
      INSERT INTO clara_projects VALUES ('p1', 's1', '/repo', 'Repo', 'l1', 1, 1);
      INSERT INTO clara_project_locations
        (id, project_id, harness_id, directory, created_at, updated_at)
        VALUES ('l1', 'p1', 'h1', '/repo', 1, 1);
      INSERT INTO clara_threads
        (id, harness_id, thread_id, space_id, project_id, location_id, first_seen_at, last_seen_at)
        VALUES ('t1', 'h1', 'n1', 's1', 'p1', 'l1', 1, 1);
      INSERT INTO clara_cases
        (id, harness_id, thread_id, space_id, project_id, created_at, updated_at)
        VALUES ('c1', 'h1', 'n1', 's1', 'p1', 1, 1);
      PRAGMA user_version = 41;
    `)
    old.close()

    const db = openDatabase(path)
    try {
      expect(db.prepare('SELECT id, name, keep_separate FROM clara_projects').all()).toEqual([
        { id: 'p1', name: 'Repo', keep_separate: 0 },
      ])
      expect(db.prepare('SELECT project_id FROM clara_threads').all()).toEqual([
        { project_id: 'p1' },
      ])
      expect(db.prepare('SELECT COUNT(*) AS n FROM clara_cases').get()).toEqual({ n: 0 })
      const caseColumns = db.prepare('PRAGMA table_info(clara_cases)').all() as Array<{
        name: string
      }>
      expect(caseColumns.map((column) => column.name)).not.toContain('project_id')
      expect(db.prepare('SELECT space_id, harness_id FROM clara_space_devices').all()).toEqual([
        { space_id: 's1', harness_id: 'h1' },
      ])
      expect(db.pragma('foreign_key_check')).toEqual([])
      db.prepare(
        "INSERT INTO clara_projects (id, space_id, canonical, created_at, updated_at) VALUES ('p2', 's1', '/repo', 1, 1)"
      ).run()
    } finally {
      closeDatabase(db)
    }
  })
})
