import { randomUUID } from 'node:crypto'
import { chmodSync, closeSync, existsSync, mkdirSync, openSync } from 'node:fs'
import { dirname } from 'node:path'
import { DEFAULT_SYNC_INTERVAL_MS } from '@clara/shared-types'
import { openSqlite, type SqliteDatabase } from '@clara/sqlite'

export type ClaraDatabase = SqliteDatabase

export const SCHEMA_VERSION = 53

const BUSY_TIMEOUT_MS = 5_000
const DATABASE_MODE = 0o600
const DIRECTORY_MODE = 0o700

type Migration = (db: ClaraDatabase) => void

/**
 * Migrations are append-only. `user_version` records how many have run, and
 * each one commits together with its version bump so a partial upgrade cannot
 * leave the database in an unknown shape.
 */
const MIGRATIONS: Migration[] = [
  (db) => {
    db.exec(`
      CREATE TABLE settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE client_storage (
        namespace TEXT NOT NULL,
        key TEXT NOT NULL,
        value TEXT,
        updated_at INTEGER NOT NULL,
        updated_by TEXT,
        PRIMARY KEY (namespace, key)
      ) WITHOUT ROWID;

      CREATE TABLE client_storage_revisions (
        namespace TEXT PRIMARY KEY,
        revision INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      ) WITHOUT ROWID;
    `)

    const now = Date.now()
    const insert = db.prepare(
      'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (key) DO NOTHING'
    )
    for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
      insert.run(key, JSON.stringify(value), now)
    }
  },
  /**
   * The shell policy arrived after the first release. Existing databases keep
   * their feature choices and start with command requests blocked.
   */
  (db) => {
    const now = Date.now()
    const insert = db.prepare(
      'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (key) DO NOTHING'
    )
    insert.run('shell.mode', JSON.stringify('off'), now)
    insert.run('shell.commands', JSON.stringify([]), now)
  },
  /**
   * Traffic monitoring arrived after the first release. Existing agents keep
   * measuring so the panel does not start blind after an upgrade.
   */
  (db) => {
    const insert = db.prepare(
      'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (key) DO NOTHING'
    )
    insert.run('monitoring.enabled', JSON.stringify(true), Date.now())
  },
  /**
   * Settings sync arrived after the first release. Existing agents start with
   * sync on and check every 30 seconds; the panel can change both.
   */
  (db) => {
    const insert = db.prepare(
      'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (key) DO NOTHING'
    )
    const now = Date.now()
    insert.run('sync.enabled', JSON.stringify(true), now)
    insert.run('sync.intervalMs', JSON.stringify(DEFAULT_SYNC_INTERVAL_MS), now)
  },
  /**
   * The panel starts the orchestration service on explicit action. Existing
   * databases start with the switch off.
   */
  (db) => {
    db.prepare(
      'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (key) DO NOTHING'
    ).run('orchestration.enabled', JSON.stringify(false), Date.now())
  },
  /**
   * Harness connections and panel authentication arrived together. Harness
   * credentials are encrypted separately from the non-secret settings table;
   * the panel stores only password hashes, never a plaintext admin key.
   */
  (db) => {
    db.exec(`
      CREATE TABLE harness_connections (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        label TEXT NOT NULL,
        base_url TEXT NOT NULL,
        auth_type TEXT NOT NULL,
        username TEXT,
        options_json TEXT NOT NULL,
        is_active INTEGER NOT NULL DEFAULT 0,
        last_test_at INTEGER,
        last_test_ok INTEGER,
        last_test_error TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE UNIQUE INDEX harness_connections_active
        ON harness_connections(is_active)
        WHERE is_active = 1;

      CREATE TABLE harness_secrets (
        connection_id TEXT NOT NULL REFERENCES harness_connections(id) ON DELETE CASCADE,
        field TEXT NOT NULL,
        ciphertext BLOB NOT NULL,
        nonce BLOB NOT NULL,
        key_version INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (connection_id, field)
      ) WITHOUT ROWID;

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

      CREATE TABLE panel_setup_tokens (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT REFERENCES panel_users(id) ON DELETE CASCADE,
        expires_at INTEGER NOT NULL,
        created_at INTEGER NOT NULL
      );
    `)
  },
  /**
   * Per-device credentials. Device keys and unused enrollment tokens are
   * encrypted with the secret key outside the database, the same way harness
   * passwords are stored.
   */
  (db) => {
    db.exec(`
      CREATE TABLE devices (
        id TEXT PRIMARY KEY,
        label TEXT NOT NULL,
        fingerprint TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        last_seen_at INTEGER,
        last_transport TEXT,
        last_device_class TEXT,
        revoked_at INTEGER
      );

      CREATE TABLE device_keys (
        device_id TEXT PRIMARY KEY REFERENCES devices(id) ON DELETE CASCADE,
        ciphertext BLOB NOT NULL,
        nonce BLOB NOT NULL,
        key_version INTEGER NOT NULL
      ) WITHOUT ROWID;

      CREATE TABLE pairing_tokens (
        id TEXT PRIMARY KEY,
        ciphertext BLOB NOT NULL,
        nonce BLOB NOT NULL,
        key_version INTEGER NOT NULL,
        fingerprint TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        used_at INTEGER,
        used_device_id TEXT
      );
    `)
  },
  /**
   * The enrolled label stays as pairing recorded it; the panel can set an
   * optional alias that only changes the displayed name.
   */
  (db) => {
    db.exec('ALTER TABLE devices ADD COLUMN alias TEXT')
  },
  /**
   * Harness adapters own the harness connection. Connections are keyed by a
   * stable adapter identity so uninstall/install and re-pairing keep sessions
   * and Clara metadata attached.
   */
  (db) => {
    db.exec(`
      CREATE TABLE harness_identities (
        harness_id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        first_seen_at INTEGER NOT NULL,
        last_seen_at INTEGER NOT NULL,
        retired_at INTEGER
      );

      CREATE TABLE adapter_credentials (
        adapter_id TEXT PRIMARY KEY,
        harness_id TEXT NOT NULL REFERENCES harness_identities(harness_id) ON DELETE CASCADE,
        key_ciphertext BLOB NOT NULL,
        key_nonce BLOB NOT NULL,
        key_version INTEGER NOT NULL,
        fingerprint TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        revoked_at INTEGER
      );

      CREATE TABLE harness_pairings (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        label TEXT NOT NULL,
        token_ciphertext BLOB NOT NULL,
        token_nonce BLOB NOT NULL,
        key_version INTEGER NOT NULL,
        fingerprint TEXT NOT NULL,
        replaces_connection_id TEXT,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        used_at INTEGER,
        used_harness_id TEXT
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

      ALTER TABLE harness_connections ADD COLUMN harness_id TEXT;
      ALTER TABLE harness_connections ADD COLUMN credential_id TEXT;
      ALTER TABLE harness_connections ADD COLUMN transport TEXT;
      ALTER TABLE harness_connections ADD COLUMN adapter_version TEXT;
      ALTER TABLE harness_connections ADD COLUMN protocol_version INTEGER;
      ALTER TABLE harness_connections ADD COLUMN harness_version TEXT;
      ALTER TABLE harness_connections ADD COLUMN capabilities_json TEXT;
      ALTER TABLE harness_connections ADD COLUMN online INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE harness_connections ADD COLUMN last_seen_at INTEGER;

      CREATE UNIQUE INDEX harness_connections_identity
        ON harness_connections(harness_id)
        WHERE harness_id IS NOT NULL;
    `)

    const legacy = db
      .prepare('SELECT id, kind, label, created_at, updated_at FROM harness_connections')
      .all() as Array<{
      id: string
      kind: string
      label: string
      created_at: number
      updated_at: number
    }>
    const insertIdentity = db.prepare(
      `INSERT INTO harness_identities (harness_id, kind, first_seen_at, last_seen_at)
       VALUES (?, ?, ?, ?)`
    )
    const updateConnection = db.prepare(
      `UPDATE harness_connections SET harness_id = ?, transport = 'local' WHERE id = ?`
    )
    for (const row of legacy) {
      const harnessId = `legacy-${row.id}`
      insertIdentity.run(harnessId, row.kind, row.created_at, row.updated_at)
      updateConnection.run(harnessId, row.id)
    }
  },
  /**
   * Adapters are the only harness connection type. Remove the retired direct
   * connection columns and secrets table, and drop migrated direct connections
   * that can no longer be proxied.
   */
  (db) => {
    db.exec(`
      DELETE FROM harness_connections
        WHERE harness_id IS NULL OR harness_id LIKE 'legacy-%';

      DROP TABLE IF EXISTS harness_secrets;

      ALTER TABLE harness_connections DROP COLUMN base_url;
      ALTER TABLE harness_connections DROP COLUMN auth_type;
      ALTER TABLE harness_connections DROP COLUMN username;
      ALTER TABLE harness_connections DROP COLUMN options_json;

      ALTER TABLE harness_pairings DROP COLUMN replaces_connection_id;
    `)
  },
  /**
   * Clara projects are user-owned containers, not directories. A project can
   * group several harness workspaces, so the old canonical column moves to
   * clara_project_workspaces and every existing link gets a workspace.
   */
  (db) => {
    const projects = db
      .prepare(
        `SELECT id, canonical, name, icon_json, commands_json, startup_script,
                created_at, updated_at
           FROM clara_projects`
      )
      .all() as Array<{
      id: string
      canonical: string
      name: string | null
      icon_json: string | null
      commands_json: string | null
      startup_script: string | null
      created_at: number
      updated_at: number
    }>
    const links = db
      .prepare(
        `SELECT harness_id, harness_project_id, project_id, last_seen_at
           FROM harness_project_links`
      )
      .all() as Array<{
      harness_id: string
      harness_project_id: string
      project_id: string
      last_seen_at: number
    }>

    db.exec(`
      CREATE TABLE clara_projects_next (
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

      DROP TABLE harness_project_links;
      DROP TABLE clara_projects;
      ALTER TABLE clara_projects_next RENAME TO clara_projects;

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

      CREATE UNIQUE INDEX clara_project_workspaces_location
        ON clara_project_workspaces(harness_id, directory);

      CREATE INDEX clara_project_workspaces_project
        ON clara_project_workspaces(project_id);

      CREATE TABLE harness_project_links (
        harness_id TEXT NOT NULL REFERENCES harness_identities(harness_id) ON DELETE CASCADE,
        harness_project_id TEXT NOT NULL,
        project_id TEXT NOT NULL REFERENCES clara_projects(id) ON DELETE CASCADE,
        workspace_id TEXT REFERENCES clara_project_workspaces(id) ON DELETE CASCADE,
        last_seen_at INTEGER NOT NULL,
        PRIMARY KEY (harness_id, harness_project_id)
      );

      CREATE INDEX harness_project_links_project
        ON harness_project_links(project_id);

      CREATE INDEX harness_project_links_workspace
        ON harness_project_links(workspace_id);

      ALTER TABLE clara_sessions ADD COLUMN workspace_id TEXT
        REFERENCES clara_project_workspaces(id) ON DELETE SET NULL;

      CREATE INDEX clara_sessions_project
        ON clara_sessions(project_id);
    `)

    const insertProject = db.prepare(
      `INSERT INTO clara_projects
         (id, name, icon_json, commands_json, startup_script, archived_at,
          last_active_at, default_workspace_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, NULL, ?, NULL, ?, ?)`
    )
    const lastActive = db.prepare(
      'SELECT MAX(last_seen_at) AS value FROM clara_sessions WHERE project_id = ?'
    )
    const now = Date.now()
    for (const project of projects) {
      const active = lastActive.get(project.id) as { value: number | null }
      insertProject.run(
        project.id,
        project.name,
        project.icon_json,
        project.commands_json,
        project.startup_script,
        active.value ?? project.updated_at,
        project.created_at,
        project.updated_at
      )
    }

    const workspaceByLocation = new Map<string, string>()
    const insertWorkspace = db.prepare(
      `INSERT INTO clara_project_workspaces
         (id, project_id, harness_id, directory, canonical, created_at, updated_at, last_seen_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    const setDefaultWorkspace = db.prepare(
      'UPDATE clara_projects SET default_workspace_id = ? WHERE id = ?'
    )
    for (const project of projects) {
      const harnesses = new Set(
        links.filter((link) => link.project_id === project.id).map((link) => link.harness_id)
      )
      for (const harnessId of harnesses) {
        const workspaceID = `w_${randomUUID()}`
        insertWorkspace.run(
          workspaceID,
          project.id,
          harnessId,
          project.canonical,
          project.canonical,
          project.created_at,
          project.updated_at,
          now
        )
        workspaceByLocation.set(`${project.id}\u0000${harnessId}`, workspaceID)
      }
      const first = [...harnesses][0]
      if (first) {
        setDefaultWorkspace.run(
          workspaceByLocation.get(`${project.id}\u0000${first}`) ?? null,
          project.id
        )
      }
    }

    const insertLink = db.prepare(
      `INSERT INTO harness_project_links
         (harness_id, harness_project_id, project_id, workspace_id, last_seen_at)
       VALUES (?, ?, ?, ?, ?)`
    )
    for (const link of links) {
      insertLink.run(
        link.harness_id,
        link.harness_project_id,
        link.project_id,
        workspaceByLocation.get(`${link.project_id}\u0000${link.harness_id}`) ?? null,
        link.last_seen_at
      )
    }

    db.exec(`
      UPDATE clara_sessions
         SET workspace_id = (
           SELECT w.id
             FROM clara_project_workspaces w
            WHERE w.project_id = clara_sessions.project_id
              AND w.harness_id = clara_sessions.harness_id
            LIMIT 1
         )
       WHERE project_id <> 'unknown'
    `)
  },
  /**
   * A hub release resolved workspace locations with OpenCode's nested query
   * shape, so every workspace fell back to the harness default directory
   * (usually `/home/opencode`). Those canonicals and the links derived from
   * them are wrong and can point sessions at another Clara project. Drop only
   * the resolvable-but-impossible values so the next sync can rebuild them
   * from the workspace directory. A canonical outside the workspace directory
   * is legitimate (a repository root); one that does not contain the directory
   * at all is the corrupted case.
   */
  (db) => {
    const corrupted = `
      canonical IS NOT NULL
      AND rtrim(canonical, '/') <> ''
      AND canonical <> directory
      AND NOT (
        rtrim(canonical, '/') = ''
        OR substr(directory, 1, length(rtrim(canonical, '/')) + 1) = rtrim(canonical, '/') || '/'
      )
    `
    db.exec(`
      DELETE FROM harness_project_links
       WHERE workspace_id IN (
         SELECT id FROM clara_project_workspaces WHERE ${corrupted}
       );

      UPDATE clara_sessions
         SET project_id = 'unknown', workspace_id = NULL
       WHERE workspace_id IN (
         SELECT id FROM clara_project_workspaces WHERE ${corrupted}
       );

      UPDATE clara_project_workspaces
         SET canonical = NULL, snapshot_json = NULL, last_seen_at = NULL
       WHERE ${corrupted};
    `)
  },
  /**
   * Thread-scoped API calls resolve the owning harness from the thread
   * record. The primary key starts with harness_id, so add a lookup index for
   * the thread-first path used by every /v1/threads/:threadID request.
   */
  (db) => {
    db.exec(`
      CREATE INDEX IF NOT EXISTS clara_sessions_session
        ON clara_sessions(session_id);
    `)
  },
  /**
   * Retired adapter install gate. The slot stays because migrations are
   * append-only; install actions are always available now.
   */
  () => {},
  /**
   * Harnesses are peers. The workspace or session selects one, so the hub no
   * longer stores a globally active connection.
   */
  (db) => {
    const table = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'harness_connections'"
      )
      .get() as { name: string } | undefined
    if (!table) return
    db.exec('DROP INDEX IF EXISTS harness_connections_active')
    const columns = db.prepare('PRAGMA table_info(harness_connections)').all() as Array<{
      name: string
    }>
    if (columns.some((column) => column.name === 'is_active')) {
      db.exec('ALTER TABLE harness_connections DROP COLUMN is_active')
    }
  },
  /**
   * Panel sessions used to live only in memory, so a hub restart signed every
   * panel out. Persisting the token hash lets a remembered sign-in survive a
   * restart while a password change or host reset still revokes it through the
   * user's `session_version`.
   */
  (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS panel_sessions (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES panel_users(id) ON DELETE CASCADE,
        session_version INTEGER NOT NULL,
        remember INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        last_seen INTEGER NOT NULL,
        idle_expires_at INTEGER NOT NULL,
        absolute_expires_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS panel_sessions_user ON panel_sessions(user_id);
      CREATE INDEX IF NOT EXISTS panel_sessions_expiry
        ON panel_sessions(idle_expires_at, absolute_expires_at);
    `)
  },
  /**
   * Adapters can report the machine or container they run on, and a panel
   * install records whether it ran locally, over SSH, or inside Docker. Both
   * are display metadata so identical harness kinds stay distinguishable.
   */
  (db) => {
    const connections = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'harness_connections'"
      )
      .get()
    if (connections) {
      const columns = db.prepare('PRAGMA table_info(harness_connections)').all() as Array<{
        name: string
      }>
      const names = new Set(columns.map((column) => column.name))
      if (!names.has('host_json')) {
        db.exec('ALTER TABLE harness_connections ADD COLUMN host_json TEXT')
      }
      if (!names.has('install_method')) {
        db.exec('ALTER TABLE harness_connections ADD COLUMN install_method TEXT')
      }
    }
    const pairings = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'harness_pairings'")
      .get()
    if (pairings) {
      const columns = db.prepare('PRAGMA table_info(harness_pairings)').all() as Array<{
        name: string
      }>
      if (!columns.some((column) => column.name === 'install_method')) {
        db.exec('ALTER TABLE harness_pairings ADD COLUMN install_method TEXT')
      }
    }
  },
  /**
   * A forgotten harness keeps its identity and Clara metadata but revokes the
   * credential and leaves the active list. The adapter's install timestamp lets
   * the panel prefer release timestamps over a development commit hash.
   */
  (db) => {
    const connections = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'harness_connections'"
      )
      .get()
    if (!connections) return
    const columns = db.prepare('PRAGMA table_info(harness_connections)').all() as Array<{
      name: string
    }>
    const names = new Set(columns.map((column) => column.name))
    if (!names.has('adapter_installed_at')) {
      db.exec('ALTER TABLE harness_connections ADD COLUMN adapter_installed_at INTEGER')
    }
    if (!names.has('forgotten_at')) {
      db.exec('ALTER TABLE harness_connections ADD COLUMN forgotten_at INTEGER')
    }
  },
  /**
   * A person can mark an Attention session unread after opening it. The harness only
   * tracks the newest viewed idle transition, so the manual marker belongs to
   * the hub until the session is opened again.
   */
  (db) => {
    const sessions = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'clara_sessions'")
      .get()
    if (!sessions) return
    const columns = db.prepare('PRAGMA table_info(clara_sessions)').all() as Array<{
      name: string
    }>
    if (!columns.some((column) => column.name === 'unread_at')) {
      db.exec('ALTER TABLE clara_sessions ADD COLUMN unread_at INTEGER')
    }
  },
  /**
   * Clara now separates a space (the user-owned container) from a project (one
   * directory grouped across harnesses) and a location (one harness binding).
   * The old project container becomes a space, and its workspaces are grouped
   * by canonical path into projects with one location per old workspace.
   */
  (db) => {
    type LegacySpace = {
      id: string
      name: string | null
      icon_json: string | null
      startup_script: string | null
      archived_at: number | null
      last_active_at: number | null
      default_workspace_id: string | null
      created_at: number
      updated_at: number
    }
    type LegacyWorkspace = {
      id: string
      project_id: string
      harness_id: string
      directory: string
      canonical: string | null
      label: string | null
      snapshot_json: string | null
      created_at: number
      updated_at: number
      last_seen_at: number | null
    }
    type LegacyLink = {
      harness_id: string
      harness_project_id: string
      project_id: string
      workspace_id: string | null
      last_seen_at: number
    }
    type LegacySession = {
      harness_id: string
      session_id: string
      project_id: string
      workspace_id: string | null
    }

    const spaces = db
      .prepare(
        `SELECT id, name, icon_json, startup_script, archived_at,
                last_active_at, default_workspace_id, created_at, updated_at
           FROM clara_projects`
      )
      .all() as LegacySpace[]
    const workspaces = db
      .prepare(
        `SELECT id, project_id, harness_id, directory, canonical, label, snapshot_json,
                created_at, updated_at, last_seen_at
           FROM clara_project_workspaces`
      )
      .all() as LegacyWorkspace[]
    const links = db
      .prepare(
        `SELECT harness_id, harness_project_id, project_id, workspace_id, last_seen_at
           FROM harness_project_links`
      )
      .all() as LegacyLink[]
    const sessions = db
      .prepare(
        `SELECT harness_id, session_id, project_id, workspace_id
           FROM clara_sessions`
      )
      .all() as LegacySession[]

    db.exec(`
      ALTER TABLE clara_projects RENAME TO clara_spaces_legacy;
      ALTER TABLE clara_project_workspaces RENAME TO clara_project_workspaces_legacy;
      ALTER TABLE harness_project_links RENAME TO harness_project_links_legacy;
      ALTER TABLE clara_sessions RENAME TO clara_sessions_legacy;

      CREATE TABLE clara_spaces (
        id TEXT PRIMARY KEY,
        name TEXT,
        icon_json TEXT,
        startup_script TEXT,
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

      CREATE TABLE clara_sessions (
        harness_id TEXT NOT NULL REFERENCES harness_identities(harness_id) ON DELETE CASCADE,
        session_id TEXT NOT NULL,
        space_id TEXT REFERENCES clara_spaces(id) ON DELETE CASCADE,
        project_id TEXT REFERENCES clara_projects(id) ON DELETE CASCADE,
        location_id TEXT REFERENCES clara_project_locations(id) ON DELETE SET NULL,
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
    `)

    const spaceIDs = new Map<string, string>()
    const insertSpace = db.prepare(
      `INSERT INTO clara_spaces
         (id, name, icon_json, startup_script, archived_at,
          last_active_at, default_project_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)`
    )
    for (const space of spaces) {
      const id = `s_${randomUUID()}`
      spaceIDs.set(space.id, id)
      insertSpace.run(
        id,
        space.name,
        space.icon_json,
        space.startup_script,
        space.archived_at,
        space.last_active_at,
        space.created_at,
        space.updated_at
      )
    }

    const projectIDs = new Map<string, string>()
    const locationIDs = new Map<string, string>()
    const locationProject = new Map<string, string>()
    const projectSpace = new Map<string, string>()
    const insertProject = db.prepare(
      `INSERT INTO clara_projects
         (id, space_id, canonical, name, default_location_id, created_at, updated_at)
       VALUES (?, ?, ?, NULL, NULL, ?, ?)`
    )
    const insertLocation = db.prepare(
      `INSERT INTO clara_project_locations
         (id, project_id, harness_id, directory, canonical, label, snapshot_json,
          created_at, updated_at, last_seen_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )

    const projectsByGroup = new Map<string, string>()
    const projectCreated = new Map<string, number>()
    for (const workspace of workspaces) {
      const spaceID = spaceIDs.get(workspace.project_id)
      if (!spaceID) continue
      const canonical = (workspace.canonical ?? workspace.directory).trim()
      if (!canonical) continue
      const group = `${workspace.project_id}\u0000${canonical}`
      let projectID = projectsByGroup.get(group)
      if (!projectID) {
        projectID = `p_${randomUUID()}`
        projectsByGroup.set(group, projectID)
        projectIDs.set(workspace.id, projectID)
        projectSpace.set(projectID, spaceID)
        projectCreated.set(projectID, workspace.created_at)
        insertProject.run(projectID, spaceID, canonical, workspace.created_at, workspace.updated_at)
      } else {
        projectIDs.set(workspace.id, projectID)
        projectCreated.set(
          projectID,
          Math.min(projectCreated.get(projectID) ?? workspace.created_at, workspace.created_at)
        )
      }

      const locationID = `l_${randomUUID()}`
      locationIDs.set(workspace.id, locationID)
      locationProject.set(locationID, projectID)
      insertLocation.run(
        locationID,
        projectID,
        workspace.harness_id,
        workspace.directory,
        workspace.canonical,
        workspace.label,
        workspace.snapshot_json,
        workspace.created_at,
        workspace.updated_at,
        workspace.last_seen_at
      )
    }

    const setDefaultProject = db.prepare(
      'UPDATE clara_spaces SET default_project_id = ? WHERE id = ?'
    )
    const projectsBySpace = new Map<string, string[]>()
    for (const [projectID, spaceID] of projectSpace) {
      const current = projectsBySpace.get(spaceID) ?? []
      current.push(projectID)
      projectsBySpace.set(spaceID, current)
    }
    const setDefaultLocation = db.prepare(
      'UPDATE clara_projects SET default_location_id = ? WHERE id = ?'
    )
    const locationsByProject = new Map<string, string[]>()
    for (const [locationID, projectID] of locationProject) {
      const current = locationsByProject.get(projectID) ?? []
      current.push(locationID)
      locationsByProject.set(projectID, current)
    }
    for (const [spaceID, ids] of projectsBySpace) {
      const first = ids
        .map((projectID) => ({
          id: projectID,
          created: projectCreated.get(projectID) ?? 0,
        }))
        .sort((left, right) => left.created - right.created)[0]
      if (first) setDefaultProject.run(first.id, spaceID)
    }
    for (const [projectID, ids] of locationsByProject) {
      setDefaultLocation.run(ids[0] ?? null, projectID)
    }

    const insertLink = db.prepare(
      `INSERT INTO harness_project_links
         (harness_id, harness_project_id, space_id, project_id, location_id, last_seen_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(harness_id, harness_project_id) DO UPDATE SET
         space_id = excluded.space_id,
         project_id = excluded.project_id,
         location_id = excluded.location_id,
         last_seen_at = excluded.last_seen_at`
    )
    for (const link of links) {
      const spaceID = spaceIDs.get(link.project_id)
      if (!spaceID) continue
      const locationID = link.workspace_id ? locationIDs.get(link.workspace_id) : undefined
      const projectID =
        (link.workspace_id ? projectIDs.get(link.workspace_id) : undefined) ??
        projectsBySpace.get(spaceID)?.[0]
      insertLink.run(
        link.harness_id,
        link.harness_project_id,
        spaceID,
        projectID ?? null,
        locationID ?? null,
        link.last_seen_at
      )
    }

    const insertSession = db.prepare(
      `INSERT INTO clara_sessions
         (harness_id, session_id, space_id, project_id, location_id, title_override,
          archived_at, snoozed_at, viewed_at, unread_at, metadata_json,
          first_seen_at, last_seen_at)
       SELECT harness_id, session_id, ?, ?, ?, title_override, archived_at, snoozed_at,
              viewed_at, unread_at, metadata_json, first_seen_at, last_seen_at
         FROM clara_sessions_legacy WHERE harness_id = ? AND session_id = ?`
    )
    for (const session of sessions) {
      const locationID = session.workspace_id ? locationIDs.get(session.workspace_id) : undefined
      const projectID = locationID ? locationProject.get(locationID) : undefined
      const spaceID = projectID
        ? projectSpace.get(projectID)
        : session.project_id !== 'unknown'
          ? spaceIDs.get(session.project_id)
          : undefined
      insertSession.run(
        spaceID ?? null,
        projectID ?? null,
        locationID ?? null,
        session.harness_id,
        session.session_id
      )
    }

    db.exec(`
      DROP TABLE clara_project_workspaces_legacy;
      DROP TABLE harness_project_links_legacy;
      DROP TABLE clara_sessions_legacy;
      DROP TABLE clara_spaces_legacy;

      CREATE INDEX clara_projects_space ON clara_projects(space_id);
      CREATE INDEX clara_project_locations_project ON clara_project_locations(project_id);
      CREATE INDEX harness_project_links_space ON harness_project_links(space_id);
      CREATE INDEX harness_project_links_project ON harness_project_links(project_id);
      CREATE INDEX harness_project_links_location ON harness_project_links(location_id);
      CREATE INDEX clara_sessions_session ON clara_sessions(session_id);
      CREATE INDEX clara_sessions_space ON clara_sessions(space_id);
      CREATE INDEX clara_sessions_project ON clara_sessions(project_id);
      CREATE INDEX clara_sessions_location ON clara_sessions(location_id);
    `)
  },
  /**
   * Adapters record their registry provenance beside the install. The hub
   * stores it with the connection so the panel can show the source without
   * trusting a browser-supplied value.
   */
  (db) => {
    const table = db
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'harness_connections'")
      .get()
    if (!table) return
    db.exec(`
      ALTER TABLE harness_connections ADD COLUMN adapter_registry_id TEXT;
      ALTER TABLE harness_connections ADD COLUMN adapter_provider TEXT;
      ALTER TABLE harness_connections ADD COLUMN adapter_source_url TEXT;
    `)
  },
  /**
   * An adapter can be intentionally offline. This per-harness choice keeps that
   * reachability state from raising a warning; protocol warnings still apply.
   */
  (db) => {
    const table = db
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'harness_connections'")
      .get()
    if (!table) return
    db.exec(
      'ALTER TABLE harness_connections ADD COLUMN notify_when_offline INTEGER NOT NULL DEFAULT 1'
    )
  },
  /**
   * The configurable session wording preference is retired. Remove any synced
   * value so an old browser or database cannot restore it.
   */
  (db) => {
    const table = db
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'client_storage'")
      .get()
    if (!table) return
    db.prepare('DELETE FROM client_storage WHERE key = ?').run('clara.sessionWording')
  },
  /**
   * Clara conversations are threads. Rename the stored conversation tables and
   * columns in place, keeping every row, and rebuild their indexes under the
   * new names. Panel logins are the auth counterpart: the table, the user
   * credential generation, and the stored login rows use login names now.
   *
   * Every table is guarded because a partial test database may lack it. A
   * fresh database applies the earlier migrations first, so the full schema is
   * present before this rename runs.
   */
  (db) => {
    const hasTable = (name: string): boolean =>
      Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name))
    const hasColumn = (table: string, column: string): boolean =>
      (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).some(
        (entry) => entry.name === column
      )

    if (hasTable('clara_sessions')) {
      db.exec(`
        DROP INDEX IF EXISTS clara_sessions_session;
        DROP INDEX IF EXISTS clara_sessions_space;
        DROP INDEX IF EXISTS clara_sessions_project;
        DROP INDEX IF EXISTS clara_sessions_location;
      `)
      if (!hasTable('clara_threads')) {
        db.exec('ALTER TABLE clara_sessions RENAME TO clara_threads')
      }
      if (hasColumn('clara_threads', 'session_id')) {
        db.exec('ALTER TABLE clara_threads RENAME COLUMN session_id TO thread_id')
      }
    }

    if (hasTable('clara_threads')) {
      db.exec(`
        DROP INDEX IF EXISTS clara_sessions_session;
        CREATE INDEX IF NOT EXISTS clara_threads_thread ON clara_threads(thread_id);
        CREATE INDEX IF NOT EXISTS clara_threads_space ON clara_threads(space_id);
        CREATE INDEX IF NOT EXISTS clara_threads_project ON clara_threads(project_id);
        CREATE INDEX IF NOT EXISTS clara_threads_location ON clara_threads(location_id);
      `)
    }

    if (hasTable('panel_sessions')) {
      db.exec(`
        DROP INDEX IF EXISTS panel_sessions_user;
        DROP INDEX IF EXISTS panel_sessions_expiry;
      `)
      if (!hasTable('panel_logins')) {
        db.exec('ALTER TABLE panel_sessions RENAME TO panel_logins')
      }
      if (hasColumn('panel_logins', 'session_version')) {
        db.exec('ALTER TABLE panel_logins RENAME COLUMN session_version TO login_version')
      }
    }

    if (hasTable('panel_logins')) {
      db.exec(`
        DROP INDEX IF EXISTS panel_sessions_user;
        DROP INDEX IF EXISTS panel_sessions_expiry;
        CREATE INDEX IF NOT EXISTS panel_logins_user ON panel_logins(user_id);
        CREATE INDEX IF NOT EXISTS panel_logins_expiry
          ON panel_logins(idle_expires_at, absolute_expires_at);
      `)
    }

    if (hasTable('panel_users') && hasColumn('panel_users', 'session_version')) {
      db.exec('ALTER TABLE panel_users RENAME COLUMN session_version TO login_version')
    }
  },
  /**
   * A harness project can belong to more than one Clara space. Rebuild the
   * location and link tables without the global (harness, directory) and
   * (harness, harness project) uniqueness so each space keeps its own binding.
   */
  (db) => {
    const hasTable = (name: string): boolean =>
      Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name))
    if (!hasTable('clara_project_locations') || !hasTable('harness_project_links')) return

    // The migration runner turns foreign keys off around schema rewrites, so a
    // dropped table cannot fire the ON DELETE actions of tables that reference it.
    db.exec(`
      CREATE TABLE clara_project_locations_next (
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
        UNIQUE(project_id, harness_id, directory)
      );

      INSERT INTO clara_project_locations_next
        (id, project_id, harness_id, directory, canonical, label, snapshot_json,
         created_at, updated_at, last_seen_at)
      SELECT id, project_id, harness_id, directory, canonical, label, snapshot_json,
             created_at, updated_at, last_seen_at
        FROM clara_project_locations;

      CREATE TABLE harness_project_links_next (
        harness_id TEXT NOT NULL REFERENCES harness_identities(harness_id) ON DELETE CASCADE,
        harness_project_id TEXT NOT NULL,
        space_id TEXT NOT NULL REFERENCES clara_spaces(id) ON DELETE CASCADE,
        project_id TEXT REFERENCES clara_projects(id) ON DELETE CASCADE,
        location_id TEXT REFERENCES clara_project_locations_next(id) ON DELETE CASCADE,
        last_seen_at INTEGER NOT NULL,
        PRIMARY KEY (harness_id, harness_project_id, location_id)
      );

      INSERT INTO harness_project_links_next
        (harness_id, harness_project_id, space_id, project_id, location_id, last_seen_at)
      SELECT harness_id, harness_project_id, space_id, project_id, location_id, last_seen_at
        FROM harness_project_links;

      DROP TABLE harness_project_links;
      DROP TABLE clara_project_locations;
      ALTER TABLE clara_project_locations_next RENAME TO clara_project_locations;
      ALTER TABLE harness_project_links_next RENAME TO harness_project_links;

      CREATE INDEX clara_project_locations_project ON clara_project_locations(project_id);
      CREATE INDEX harness_project_links_space ON harness_project_links(space_id);
      CREATE INDEX harness_project_links_project ON harness_project_links(project_id);
      CREATE INDEX harness_project_links_location ON harness_project_links(location_id);
    `)
  },
  /**
   * A thread archive now covers its delegated sub-agent tree. Existing hubs
   * may have archived parents whose children predate the cascade, so the
   * metadata store records one completed reconciliation per harness. The
   * backfill itself runs when a harness is online; this table only remembers
   * that the tree was already applied.
   */
  (db) => {
    db.exec(`
      CREATE TABLE thread_archive_backfills (
        harness_id TEXT PRIMARY KEY
          REFERENCES harness_identities(harness_id) ON DELETE CASCADE,
        completed_at INTEGER NOT NULL
      ) WITHOUT ROWID;
    `)
  },
  /**
   * Superseded Case tracker schema. The explicit Cases migration below drops
   * any legacy Case tables and creates the current schema, so fresh databases
   * and databases at this version converge on the same shape.
   */
  () => undefined,
  /** Superseded by the explicit Cases migration below. */
  () => undefined,
  /** Superseded by the explicit Cases migration below. */
  () => undefined,
  /** Superseded by the explicit Cases migration below. */
  () => undefined,
  /**
   * Clara threads get a hub-owned public ID. The adapter's thread ID stays in
   * `thread_id` as the routing key; `id` is what clients, URLs, events, and
   * retained history use. Existing rows are backfilled so every thread keeps
   * one stable identity across adapter reconnects and hub restarts.
   */
  (db) => {
    const hasThreads = db
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'clara_threads'")
      .get()
    if (!hasThreads) return
    const columns = db.prepare('PRAGMA table_info(clara_threads)').all() as Array<{
      name: string
    }>
    if (!columns.some((column) => column.name === 'id')) {
      db.exec('ALTER TABLE clara_threads ADD COLUMN id TEXT')
    }
    const rows = db
      .prepare('SELECT harness_id, thread_id FROM clara_threads WHERE id IS NULL')
      .all() as Array<{ harness_id: string; thread_id: string }>
    const update = db.prepare(
      'UPDATE clara_threads SET id = ? WHERE harness_id = ? AND thread_id = ?'
    )
    for (const row of rows) update.run(randomUUID(), row.harness_id, row.thread_id)
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS clara_threads_id ON clara_threads(id)')
  },
  /**
   * Opt-in log-backed thread history. The log core owns message records on
   * disk; this table stores only capture coordination metadata, never message
   * bodies. Existing hubs start with capture off.
   */
  (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS history_threads (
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

      CREATE INDEX IF NOT EXISTS history_threads_status
        ON history_threads(status);
    `)

    const hasSettings = db
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'settings'")
      .get()
    if (!hasSettings) return
    db.prepare(
      'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (key) DO NOTHING'
    ).run('history.enabled', JSON.stringify(false), Date.now())
  },
  /**
   * Public thread IDs are an invariant, not an optional column. Backfill any
   * remaining NULL or empty value, then rebuild the table so `id` is NOT NULL
   * while keeping every existing row and index attached to the new shape.
   */
  (db) => {
    const hasThreads = db
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'clara_threads'")
      .get()
    if (!hasThreads) return
    const existing = db.prepare('PRAGMA table_info(clara_threads)').all() as Array<{
      name: string
    }>
    const existingNames = new Set(existing.map((column) => column.name))
    if (!existingNames.has('id')) db.exec('ALTER TABLE clara_threads ADD COLUMN id TEXT')
    const missing = db
      .prepare(
        `SELECT rowid AS row_id, harness_id, thread_id
           FROM clara_threads
          WHERE id IS NULL OR TRIM(id) = ''`
      )
      .all() as Array<{ row_id: number; harness_id: string; thread_id: string }>
    const update = db.prepare('UPDATE clara_threads SET id = ? WHERE rowid = ?')
    for (const row of missing) update.run(randomUUID(), row.row_id)

    const targetColumns = [
      'id',
      'harness_id',
      'thread_id',
      'space_id',
      'project_id',
      'location_id',
      'title_override',
      'archived_at',
      'snoozed_at',
      'viewed_at',
      'unread_at',
      'metadata_json',
      'first_seen_at',
      'last_seen_at',
    ]
    const copyColumns = targetColumns.filter((name) => existingNames.has(name) || name === 'id')
    const selectColumns = copyColumns.join(', ')
    db.exec(`
      CREATE TABLE clara_threads_next (
        id TEXT NOT NULL,
        harness_id TEXT NOT NULL REFERENCES harness_identities(harness_id) ON DELETE CASCADE,
        thread_id TEXT NOT NULL,
        space_id TEXT REFERENCES clara_spaces(id) ON DELETE CASCADE,
        project_id TEXT REFERENCES clara_projects(id) ON DELETE CASCADE,
        location_id TEXT REFERENCES clara_project_locations(id) ON DELETE SET NULL,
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

      INSERT INTO clara_threads_next (${copyColumns.join(', ')})
      SELECT ${selectColumns}
        FROM clara_threads;

      DROP TABLE clara_threads;
      ALTER TABLE clara_threads_next RENAME TO clara_threads;

      CREATE INDEX clara_threads_thread ON clara_threads(thread_id);
      CREATE INDEX clara_threads_space ON clara_threads(space_id);
      CREATE INDEX clara_threads_project ON clara_threads(project_id);
      CREATE INDEX clara_threads_location ON clara_threads(location_id);
      CREATE UNIQUE INDEX clara_threads_id ON clara_threads(id);
    `)
  },
  /**
   * Scheduled history maintenance keeps only its last-run summary in SQLite.
   * The archive-sealing and retention ages are server-owned settings; both are
   * disabled by zero so an upgrade never starts removing or compressing logs
   * without an explicit choice.
   */
  (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS history_maintenance (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        status TEXT NOT NULL CHECK (status IN ('running', 'succeeded', 'failed')),
        last_run_at INTEGER NOT NULL,
        last_finished_at INTEGER,
        last_error TEXT,
        details_json TEXT NOT NULL DEFAULT '{}'
      );
    `)

    const hasSettings = db
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'settings'")
      .get()
    if (!hasSettings) return
    const insert = db.prepare(
      'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (key) DO NOTHING'
    )
    const now = Date.now()
    insert.run('history.archiveSealDays', JSON.stringify(30), now)
    insert.run('history.retentionDays', JSON.stringify(0), now)
  },
  /**
   * Hub-owned display/routing metadata for thread listings. `clara_threads`
   * keeps the latest adapter title beside the user override, plus the adapter
   * project key and thread timestamps. `history_threads` keeps a snapshot of
   * the same metadata (never message bodies) so saved threads still render
   * after an adapter is remounted, forgotten, or deleted.
   */
  (db) => {
    const addColumns = (table: string, columns: Array<[string, string]>) => {
      const exists = db
        .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?")
        .get(table)
      if (!exists) return
      const existing = new Set(
        (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map(
          (column) => column.name
        )
      )
      for (const [name, definition] of columns) {
        if (!existing.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${definition}`)
      }
    }

    addColumns('clara_threads', [
      ['adapter_title', 'adapter_title TEXT'],
      ['harness_project_id', 'harness_project_id TEXT'],
      ['thread_created_at', 'thread_created_at INTEGER'],
      ['thread_updated_at', 'thread_updated_at INTEGER'],
    ])
    addColumns('history_threads', [
      ['space_id', 'space_id TEXT'],
      ['project_id', 'project_id TEXT'],
      ['location_id', 'location_id TEXT'],
      ['location_directory', 'location_directory TEXT'],
      ['harness_project_id', 'harness_project_id TEXT'],
      ['adapter_title', 'adapter_title TEXT'],
      ['title_override', 'title_override TEXT'],
      ['thread_created_at', 'thread_created_at INTEGER'],
      ['thread_updated_at', 'thread_updated_at INTEGER'],
      ['archived_at', 'archived_at INTEGER'],
      ['snoozed_at', 'snoozed_at INTEGER'],
      ['viewed_at', 'viewed_at INTEGER'],
      ['unread_at', 'unread_at INTEGER'],
      ['thread_metadata_json', "thread_metadata_json TEXT NOT NULL DEFAULT '{}'"],
    ])
  },
  /**
   * A pairing records the connection transport the user chose so enrollment
   * keeps forward distinct from local even though the adapter dials the
   * forwarded loopback port on the local listener. Existing rows stay null and
   * fall back to the enrolling connection's transport.
   */
  (db) => {
    const exists = db
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'harness_pairings'")
      .get()
    if (!exists) return
    const columns = db.prepare('PRAGMA table_info(harness_pairings)').all() as Array<{
      name: string
    }>
    if (!columns.some((column) => column.name === 'transport')) {
      db.exec('ALTER TABLE harness_pairings ADD COLUMN transport TEXT')
    }
  },
  /**
   * Persisted list projection for retained history: the fallback title from the
   * first user message plus the latest message preview/author. Cached beside
   * capture metadata so saved-thread lists never fold transcript logs. Legacy
   * rows keep NULL columns and derive on single-thread detail reads.
   */
  (db) => {
    const exists = db
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'history_threads'")
      .get()
    if (!exists) return
    const existing = new Set(
      (db.prepare('PRAGMA table_info(history_threads)').all() as Array<{ name: string }>).map(
        (column) => column.name
      )
    )
    const columns: Array<[string, string]> = [
      ['fallback_title', 'fallback_title TEXT'],
      ['latest_message_preview', 'latest_message_preview TEXT'],
      ['latest_message_author', 'latest_message_author TEXT'],
    ]
    for (const [name, definition] of columns) {
      if (!existing.has(name)) db.exec(`ALTER TABLE history_threads ADD COLUMN ${definition}`)
    }
  },
  /**
   * Hub-maintained mailbox summary for sidebar grouping. This is derived from
   * live harness events and the recent page read when a thread opens; it never
   * requires loading transcript history during a list request.
   */
  (db) => {
    const exists = db
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'clara_threads'")
      .get()
    if (!exists) return
    const columns = new Set(
      (db.prepare('PRAGMA table_info(clara_threads)').all() as Array<{ name: string }>).map(
        (column) => column.name
      )
    )
    if (!columns.has('signals_json')) {
      db.exec("ALTER TABLE clara_threads ADD COLUMN signals_json TEXT NOT NULL DEFAULT '{}'")
    }
  },
  /**
   * Not every harness reports when a turn settled, so the hub keeps the time it
   * saw the idle event. Existing threads stay empty and therefore read as seen.
   */
  (db) => {
    const exists = db
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'clara_threads'")
      .get()
    if (!exists) return
    const columns = db.prepare('PRAGMA table_info(clara_threads)').all() as Array<{ name: string }>
    if (!columns.some((column) => column.name === 'idle_at')) {
      db.exec('ALTER TABLE clara_threads ADD COLUMN idle_at INTEGER')
    }
  },
  /**
   * Hub-owned plain-text scratch pad notes linked to one public Clara thread.
   * Notes stay keyed by the public ID without a foreign key so a saved thread
   * keeps its note even when the live thread row is gone.
   */
  (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS thread_notes (
        thread_id TEXT PRIMARY KEY,
        body TEXT NOT NULL DEFAULT '',
        revision INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `)
  },
  /**
   * Hub-owned message stars. Like notes, they stay keyed by the public thread
   * ID without a foreign key so a saved thread keeps its stars.
   */
  (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS thread_stars (
        thread_id TEXT NOT NULL,
        message_id TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (thread_id, message_id)
      );
    `)
  },
  /**
   * Repository identity and Space devices. A device is stored through its
   * adapters because a device key can change when an adapter is upgraded. A
   * retained link keeps the threads a Location had before it was relinked.
   */
  (db) => {
    const hasTable = (name: string) =>
      Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name))
    const addColumn = (table: string, name: string, definition: string) => {
      if (!hasTable(table)) return
      const columns = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>
      if (columns.some((column) => column.name === name)) return
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`)
    }
    addColumn('clara_project_locations', 'repository_key', 'TEXT')
    addColumn('clara_project_locations', 'missing_since', 'INTEGER')
    addColumn('harness_project_links', 'retained', 'INTEGER NOT NULL DEFAULT 0')

    // One path can hold different projects on two devices, so the rebuilt table
    // no longer makes the path unique in its space.
    const projectColumns = new Set(
      hasTable('clara_projects')
        ? (db.prepare('PRAGMA table_info(clara_projects)').all() as Array<{ name: string }>).map(
            (column) => column.name
          )
        : []
    )
    if (!projectColumns.has('space_id') || !projectColumns.has('default_location_id')) {
      addColumn('clara_projects', 'keep_separate', 'INTEGER NOT NULL DEFAULT 0')
    } else {
      db.exec(`
        CREATE TABLE clara_projects_next (
          id TEXT PRIMARY KEY,
          space_id TEXT NOT NULL REFERENCES clara_spaces(id) ON DELETE CASCADE,
          canonical TEXT NOT NULL,
          name TEXT,
          default_location_id TEXT,
          keep_separate INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );

        INSERT INTO clara_projects_next
          (id, space_id, canonical, name, default_location_id, created_at, updated_at)
        SELECT id, space_id, canonical, name, default_location_id, created_at, updated_at
          FROM clara_projects;

        DROP TABLE clara_projects;
        ALTER TABLE clara_projects_next RENAME TO clara_projects;
        CREATE INDEX clara_projects_space ON clara_projects(space_id);
      `)
    }

    if (!hasTable('clara_spaces') || !hasTable('harness_identities')) return
    db.exec(`
      CREATE TABLE IF NOT EXISTS clara_space_devices (
        space_id TEXT NOT NULL REFERENCES clara_spaces(id) ON DELETE CASCADE,
        harness_id TEXT NOT NULL REFERENCES harness_identities(harness_id) ON DELETE CASCADE,
        added_at INTEGER NOT NULL,
        PRIMARY KEY (space_id, harness_id)
      );
    `)
    if (!hasTable('clara_project_locations') || !hasTable('clara_projects')) return
    db.prepare(
      `INSERT OR IGNORE INTO clara_space_devices (space_id, harness_id, added_at)
       SELECT p.space_id, l.harness_id, MIN(l.created_at)
         FROM clara_project_locations l
         JOIN clara_projects p ON p.id = l.project_id
         JOIN harness_identities h ON h.harness_id = l.harness_id
        GROUP BY p.space_id, l.harness_id`
    ).run()
  },
  /**
   * Hub-owned favorite model identities, shared by every paired client. They
   * are keyed by harness kind plus catalog provider/model IDs, so adapters and
   * devices never duplicate a favorite and offline models stay stored.
   */
  (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS model_favorites (
        harness_kind TEXT NOT NULL,
        provider_id TEXT NOT NULL,
        model_id TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (harness_kind, provider_id, model_id)
      );
    `)
  },
  /**
   * When each thread last became a new Attention item. Newer thread activity
   * advances it, and a snooze return or archive reopen sets it to the return
   * time. Existing rows stay null and fall back to the thread's updated time.
   */
  (db) => {
    const addColumn = (table: string, name: string, definition: string) => {
      const exists = db
        .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?")
        .get(table)
      if (!exists) return
      const columns = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>
      if (columns.some((column) => column.name === name)) return
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`)
    }
    addColumn('clara_threads', 'inbox_at', 'INTEGER')
    addColumn('history_threads', 'inbox_at', 'INTEGER')
  },
  /**
   * Explicit, Space-scoped Cases replace the old automatic thread tracker.
   * Prior Case data and settings are intentionally cleared; threads, messages,
   * Spaces, and Projects are left untouched. The new schema stores only Cases,
   * explicit thread links, and attributed logs; descendant membership is
   * computed from the harness parent graph on read.
   */
  (db) => {
    db.exec(`
      DROP TABLE IF EXISTS clara_case_logs;
      DROP TABLE IF EXISTS clara_case_threads;
      DROP TABLE IF EXISTS clara_case_revisions;
      DROP TABLE IF EXISTS clara_case_steps;
      DROP TABLE IF EXISTS clara_cases;
    `)

    const hasSettings = db
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'settings'")
      .get()
    if (hasSettings) {
      db.prepare("DELETE FROM settings WHERE key LIKE 'cases.%'").run()
    }

    db.exec(`
      CREATE TABLE clara_cases (
        id TEXT PRIMARY KEY,
        space_id TEXT NOT NULL REFERENCES clara_spaces(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        created_by_kind TEXT NOT NULL,
        created_by_id TEXT NOT NULL,
        created_by_name TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        archived_at INTEGER
      );

      CREATE INDEX clara_cases_space_archived_updated
        ON clara_cases(space_id, archived_at, updated_at);
      CREATE INDEX clara_cases_archived_updated
        ON clara_cases(archived_at, updated_at);

      CREATE TABLE clara_case_threads (
        case_id TEXT NOT NULL REFERENCES clara_cases(id) ON DELETE CASCADE,
        harness_id TEXT NOT NULL,
        thread_id TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (case_id, harness_id, thread_id)
      ) WITHOUT ROWID;

      CREATE INDEX clara_case_threads_thread
        ON clara_case_threads(harness_id, thread_id);

      CREATE TABLE clara_case_logs (
        id TEXT PRIMARY KEY,
        case_id TEXT NOT NULL REFERENCES clara_cases(id) ON DELETE CASCADE,
        body TEXT NOT NULL,
        category TEXT NOT NULL,
        author_kind TEXT NOT NULL,
        author_id TEXT NOT NULL,
        author_name TEXT NOT NULL,
        source_harness_id TEXT,
        source_thread_id TEXT,
        source_thread_title TEXT,
        source_thread_archived INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX clara_case_logs_case
        ON clara_case_logs(case_id, created_at);
    `)
  },
  /**
   * Thread-scoped credentials for agents that append Case logs. Only a hash is
   * stored; the token is shown once when the owner creates it.
   */
  (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS clara_case_agent_tokens (
        id TEXT PRIMARY KEY,
        token_hash TEXT NOT NULL UNIQUE,
        harness_id TEXT NOT NULL,
        thread_id TEXT NOT NULL,
        name TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        revoked_at INTEGER
      );

      CREATE INDEX IF NOT EXISTS clara_case_agent_tokens_thread
        ON clara_case_agent_tokens(harness_id, thread_id);
    `)
  },
  /**
   * Durable scheduled work, owned by the hub service. A job names a registered
   * handler kind; payloads are typed data, never executable code. The queue is
   * the source of truth and timers only wake the worker.
   */
  (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS scheduled_jobs (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        payload TEXT NOT NULL,
        dedupe_key TEXT NOT NULL,
        due_at INTEGER NOT NULL,
        status TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        failures INTEGER NOT NULL DEFAULT 0,
        max_failures INTEGER NOT NULL DEFAULT 5,
        lease_until INTEGER,
        last_error TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        UNIQUE (kind, dedupe_key)
      );

      CREATE INDEX IF NOT EXISTS scheduled_jobs_due
        ON scheduled_jobs(status, due_at, lease_until);
    `)
  },
  /**
   * One open reminder per exhausted plan limit. The reset time is a target that
   * can move; the adapter, provider, plan, and window identify the limit across
   * sessions. History is separate from the partial unique index so a later
   * reset can arm a fresh reminder.
   */
  (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS usage_reminders (
        id TEXT PRIMARY KEY,
        harness_id TEXT NOT NULL,
        directory TEXT,
        provider_id TEXT NOT NULL,
        plan TEXT NOT NULL,
        window_id TEXT NOT NULL,
        window_label TEXT NOT NULL,
        resets_at INTEGER NOT NULL,
        status TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        notified_at INTEGER,
        last_error TEXT
      );

      CREATE UNIQUE INDEX IF NOT EXISTS usage_reminders_open
        ON usage_reminders(harness_id, provider_id, plan, window_id)
        WHERE status = 'pending';

      CREATE INDEX IF NOT EXISTS usage_reminders_harness
        ON usage_reminders(harness_id, status);
    `)
  },
  /** Subthread parentage, so Case membership is readable without a harness. */
  (db) => {
    const columns = db.prepare('PRAGMA table_info(clara_threads)').all() as Array<{ name: string }>
    if (columns.length === 0) return
    if (!columns.some((column) => column.name === 'parent_thread_id')) {
      db.exec('ALTER TABLE clara_threads ADD COLUMN parent_thread_id TEXT')
    }
    db.exec(`
      CREATE INDEX IF NOT EXISTS clara_threads_parent
        ON clara_threads(harness_id, parent_thread_id)
        WHERE parent_thread_id IS NOT NULL
    `)
  },
  /** Cases are closed and reopened, not archived; existing closed times carry over. */
  (db) => {
    const columns = db.prepare('PRAGMA table_info(clara_cases)').all() as Array<{ name: string }>
    if (!columns.some((column) => column.name === 'archived_at')) return
    db.exec(`
      DROP INDEX IF EXISTS clara_cases_space_archived_updated;
      DROP INDEX IF EXISTS clara_cases_archived_updated;
      ALTER TABLE clara_cases RENAME COLUMN archived_at TO closed_at;
      CREATE INDEX clara_cases_space_closed_updated
        ON clara_cases(space_id, closed_at, updated_at);
      CREATE INDEX clara_cases_closed_updated
        ON clara_cases(closed_at, updated_at);
    `)
  },
  /**
   * Runs that started and have not settled. An adapter that stops never reports
   * the runs it drops, so these rows are how the hub finds them afterwards.
   */
  (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS thread_runs (
        harness_id TEXT NOT NULL REFERENCES harness_identities(harness_id) ON DELETE CASCADE,
        thread_id TEXT NOT NULL,
        state TEXT NOT NULL,
        revision INTEGER NOT NULL,
        resumes INTEGER NOT NULL DEFAULT 0,
        last_seen_at INTEGER NOT NULL,
        PRIMARY KEY (harness_id, thread_id)
      )
    `)
  },
  (db) => {
    const hasColumns = (table: string, names: string[]): boolean => {
      const rows = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>
      if (rows.length === 0) return false
      const existing = new Set(rows.map((column) => column.name))
      return names.every((name) => existing.has(name))
    }
    if (hasColumns('clara_threads', ['space_id', 'project_id', 'thread_updated_at', 'id'])) {
      db.exec(`
        CREATE INDEX IF NOT EXISTS clara_threads_space_updated ON clara_threads(space_id, thread_updated_at DESC, id ASC);
        CREATE INDEX IF NOT EXISTS clara_threads_project_updated ON clara_threads(project_id, thread_updated_at DESC, id ASC);
      `)
    }
    const historyIndex = ['space_id', 'project_id', 'harness_id', 'thread_updated_at', 'thread_id']
    if (hasColumns('history_threads', historyIndex)) {
      db.exec(`
        CREATE INDEX IF NOT EXISTS history_threads_space_updated ON history_threads(space_id, thread_updated_at DESC, thread_id ASC);
        CREATE INDEX IF NOT EXISTS history_threads_project_updated ON history_threads(project_id, thread_updated_at DESC, thread_id ASC);
        CREATE INDEX IF NOT EXISTS history_threads_harness_updated ON history_threads(harness_id, thread_updated_at DESC, thread_id ASC);
      `)
    }
  },
  /**
   * Saved thread listings must preserve structural classification while an
   * adapter is offline: delegated children need their public parent thread ID
   * so the sidebar can keep them out of top-level rows, while forks also need
   * the fork flag so they remain top-level. Store only the public parent ID and
   * fork classification, never a synthetic fork boundary. Existing history
   * rows are backfilled from parent links already recorded in the registry.
   */
  (db) => {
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
  },
]

/** The settings seeded into every new database. */
export const DEFAULT_SETTINGS = {
  'features.opencode': true,
  'features.local': true,
  'features.relay': true,
  'features.push': true,
  'agent.stopped': false,
  'shell.mode': 'off',
  'shell.commands': [],
  'monitoring.enabled': true,
  'sync.enabled': true,
  'sync.intervalMs': DEFAULT_SYNC_INTERVAL_MS,
  'orchestration.enabled': false,
  'history.enabled': false,
  'history.archiveSealDays': 30,
  'history.retentionDays': 0,
} as const

export function openDatabase(path: string): ClaraDatabase {
  try {
    preparePath(path)
  } catch (cause) {
    throw new Error(`Could not prepare the Clara database at ${path}: ${errorMessage(cause)}`, {
      cause,
    })
  }

  let db: ClaraDatabase
  try {
    db = openSqlite(path)
  } catch (cause) {
    throw new Error(`Could not open the Clara database at ${path}: ${errorMessage(cause)}`, {
      cause,
    })
  }

  try {
    db.pragma('journal_mode = WAL')
    db.pragma('synchronous = NORMAL')
    db.pragma('foreign_keys = ON')
    db.pragma(`busy_timeout = ${BUSY_TIMEOUT_MS}`)
    migrate(db)
    secureFiles(path)
    return db
  } catch (cause) {
    try {
      db.close()
    } catch {
      // Keep the startup error about the original failure.
    }
    throw new Error(`Could not migrate the Clara database at ${path}: ${errorMessage(cause)}`, {
      cause,
    })
  }
}

export function closeDatabase(db: ClaraDatabase): void {
  try {
    db.pragma('wal_checkpoint(TRUNCATE)')
  } catch {
    // A read-only or already-closed database still needs to close cleanly.
  }
  db.close()
}

export function schemaVersion(db: ClaraDatabase): number {
  return db.pragma('user_version', { simple: true }) as number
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
      // File permissions are best effort after the first chmod of the database.
    }
  }
}

function migrate(db: ClaraDatabase): void {
  const current = schemaVersion(db)
  if (!Number.isInteger(current) || current < 0 || current > MIGRATIONS.length) {
    throw new Error(
      `Database schema version ${current} is not supported (expected 0-${MIGRATIONS.length})`
    )
  }

  // Schema rewrites drop and recreate referenced tables. Disable enforcement
  // while they run so DROP TABLE cannot fire ON DELETE actions that clear real
  // references, then restore the connection's original setting.
  const foreignKeys = Boolean(db.pragma('foreign_keys', { simple: true }))
  db.pragma('foreign_keys = OFF')
  try {
    for (let version = current; version < MIGRATIONS.length; version += 1) {
      const migration = MIGRATIONS[version]
      if (!migration) continue
      const run = db.transaction(() => {
        migration(db)
        db.pragma(`user_version = ${version + 1}`)
      })
      run()
    }
  } finally {
    db.pragma(`foreign_keys = ${foreignKeys ? 'ON' : 'OFF'}`)
  }
}

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}
