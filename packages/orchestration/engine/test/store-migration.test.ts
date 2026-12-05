import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openSqlite } from '@clara/sqlite'
import { afterEach, describe, expect, it } from 'vitest'
import { Store } from '../src/store.ts'

let dirs: string[] = []

afterEach(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
  dirs = []
})

function tempDatabase(): string {
  const dir = mkdtempSync(join(tmpdir(), 'clara-store-migration-'))
  dirs.push(dir)
  return join(dir, 'orchestration.db')
}

const LEGACY_RUNS = `
  CREATE TABLE runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    workspace TEXT NOT NULL,
    prompt TEXT NOT NULL,
    target TEXT NOT NULL,
    state TEXT NOT NULL,
    root_run_id INTEGER NOT NULL,
    parent_run_id INTEGER,
    parent_step_path TEXT,
    origin_session_id TEXT,
    origin_harness TEXT,
    origin_agent TEXT,
    origin_workspace TEXT,
    origin_kind TEXT NOT NULL DEFAULT 'human',
    pipeline_ref TEXT NOT NULL,
    snapshot TEXT NOT NULL,
    hash TEXT NOT NULL,
    enforcement TEXT NOT NULL DEFAULT 'observed',
    notification TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    finished_at TEXT,
    error TEXT
  );
`

const LEGACY_ADAPTERS = `
  CREATE TABLE adapters (
    id TEXT PRIMARY KEY,
    runner_id TEXT,
    harness TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'harness',
    machine TEXT,
    labels TEXT NOT NULL DEFAULT '[]',
    session_id TEXT,
    workspace TEXT NOT NULL,
    capabilities TEXT NOT NULL,
    heartbeat_at TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
`

const LEGACY_DELIVERY_CLAIMS = `
  CREATE TABLE delivery_claims (
    run_id INTEGER NOT NULL,
    kind TEXT NOT NULL,
    ref_id INTEGER NOT NULL,
    session_id TEXT,
    created_at TEXT NOT NULL,
    PRIMARY KEY (kind, ref_id)
  );
`

function columns(store: Store, table: string): string[] {
  return (store.db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map(
    (entry) => entry.name
  )
}

describe('Store conversation-column migration', () => {
  it('carries legacy origin and adapter session values into thread columns', () => {
    const path = tempDatabase()
    const legacy = openSqlite(path)
    legacy.exec(LEGACY_RUNS)
    legacy.exec(LEGACY_ADAPTERS)
    legacy.exec(LEGACY_DELIVERY_CLAIMS)
    legacy
      .prepare(
        `INSERT INTO runs
           (id, workspace, prompt, target, state, root_run_id, parent_run_id, parent_step_path,
            origin_session_id, origin_harness, origin_agent, origin_workspace, origin_kind,
            pipeline_ref, snapshot, hash, enforcement, notification, created_at, updated_at)
         VALUES (1, '/work/clara', 'keep me', 'std:software/feature', 'completed', 1, NULL, NULL,
                 'thread-legacy', 'opencode', 'clara', '/work/clara', 'human',
                 'feature', '{}', 'sha256:test', 'strict', NULL,
                 '2026-01-01T00:00:00.000Z', '2026-01-01T00:01:00.000Z')`
      )
      .run()
    legacy
      .prepare(
        `INSERT INTO adapters
           (id, runner_id, harness, role, machine, labels, session_id, workspace, capabilities,
            heartbeat_at, created_at)
         VALUES ('adapter-legacy', NULL, 'opencode', 'harness', 'host-a', '[]', 'thread-adapter',
                 '/work/clara', '["agent"]', '2026-01-01T00:01:00.000Z',
                 '2026-01-01T00:00:00.000Z')`
      )
      .run()
    legacy
      .prepare(
        `INSERT INTO delivery_claims (run_id, kind, ref_id, session_id, created_at)
         VALUES (1, 'terminal', 1, 'thread-delivery', '2026-01-01T00:01:00.000Z')`
      )
      .run()
    legacy.close()

    const store = new Store(path)

    const run = store.run(1)
    expect(run).toMatchObject({
      prompt: 'keep me',
      state: 'completed',
      origin_thread_id: 'thread-legacy',
      origin_harness: 'opencode',
      origin_agent: 'clara',
    })
    expect(run?.origin_machine).toBeNull()
    expect(columns(store, 'runs')).toContain('origin_thread_id')
    expect(columns(store, 'runs')).not.toContain('origin_session_id')

    const adapter = store.adapter('adapter-legacy')
    expect(adapter?.thread_id).toBe('thread-adapter')
    expect(columns(store, 'adapters')).toContain('thread_id')
    expect(columns(store, 'adapters')).not.toContain('session_id')

    const claim = store.db
      .prepare("SELECT thread_id FROM delivery_claims WHERE kind = 'terminal' AND ref_id = 1")
      .get() as { thread_id: string } | undefined
    expect(claim?.thread_id).toBe('thread-delivery')
    expect(columns(store, 'delivery_claims')).toContain('thread_id')
    expect(columns(store, 'delivery_claims')).not.toContain('session_id')
  })

  it('uses the thread columns on a fresh database', () => {
    const store = new Store(':memory:')
    const run = store.insertRun({
      workspace: '/work/clara',
      prompt: 'fresh',
      target: 'std:software/feature',
      root_run_id: 0,
      parent_run_id: null,
      parent_step_path: null,
      origin_thread_id: 'thread-fresh',
      origin_harness: 'opencode',
      origin_agent: 'clara',
      origin_kind: 'human',
      pipeline_ref: 'feature',
      snapshot: '{}',
      hash: 'sha256:test',
      enforcement: 'observed',
      notification: null,
    })
    expect(run.origin_thread_id).toBe('thread-fresh')

    const adapter = store.upsertAdapter({
      id: 'adapter-fresh',
      harness: 'opencode',
      thread_id: 'thread-fresh',
      workspace: '/work/clara',
      capabilities: ['agent'],
    })
    expect(adapter.thread_id).toBe('thread-fresh')

    expect(
      store.claimDelivery({ run_id: Number(run.id), thread_id: 'thread-fresh', terminal: true })
    ).toEqual({ terminal: true, alerts: [] })
    expect(columns(store, 'runs')).not.toContain('origin_session_id')
    expect(columns(store, 'adapters')).not.toContain('session_id')
    expect(columns(store, 'delivery_claims')).not.toContain('session_id')
  })
})
