import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { afterEach, describe, expect, it } from 'vitest'
import type { ClaraThread } from '@clara/api-contract'
import { HarnessMetadataStore } from '../src/harness/metadata.ts'
import { SpaceStore } from '../src/spaces/store.ts'
import { closeDatabase, openDatabase, type ClaraDatabase } from '../src/store/database.ts'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

let dir: string | undefined
let db: ClaraDatabase | undefined

function harnessThread(id: string): ClaraThread {
  return {
    id,
    harnessProjectID: 'hp-1',
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 2 },
    location: { directory: '/repo/demo' },
  }
}

function addHarness(database: ClaraDatabase, harnessID: string): void {
  database
    .prepare(
      `INSERT INTO harness_identities (harness_id, kind, first_seen_at, last_seen_at)
       VALUES (?, 'opencode', 1, 1)`
    )
    .run(harnessID)
}

function freshStore(): { store: HarnessMetadataStore; database: ClaraDatabase } {
  dir = mkdtempSync(join(tmpdir(), 'clara-thread-registry-'))
  const database = openDatabase(join(dir, 'clara.db'))
  addHarness(database, 'harness-a')
  addHarness(database, 'harness-b')
  db = database
  return { store: new HarnessMetadataStore(database, new SpaceStore(database)), database }
}

afterEach(() => {
  if (db) closeDatabase(db)
  if (dir) rmSync(dir, { recursive: true, force: true })
  db = undefined
  dir = undefined
})

describe('thread registry', () => {
  it('assigns one stable public ID per harness thread', () => {
    const { store } = freshStore()

    const first = store.ensureThread('harness-a', 'ses_1')
    const second = store.ensureThread('harness-a', 'ses_1')
    const otherThread = store.ensureThread('harness-a', 'ses_2')
    const otherHarness = store.ensureThread('harness-b', 'ses_1')

    expect(first).toMatch(UUID)
    expect(second).toBe(first)
    expect(otherThread).not.toBe(first)
    expect(otherHarness).not.toBe(first)
    expect(store.threadForPublicId(first)).toEqual({
      harnessID: 'harness-a',
      threadID: 'ses_1',
    })
    expect(store.publicIdForThread('harness-a', 'ses_1')).toBe(first)
  })

  it('keeps the harness ID on the overlay and attaches the public ID', () => {
    const { store } = freshStore()
    const overlaid = store.overlayThread('harness-a', harnessThread('ses_1'))

    expect(overlaid.id).toBe('ses_1')
    expect(overlaid.publicID).toMatch(UUID)
    expect(overlaid.publicID).toBe(store.publicIdForThread('harness-a', 'ses_1'))
    expect(overlaid.harnessID).toBe('harness-a')
  })

  it('backfills a public ID for rows written before the column existed', () => {
    dir = mkdtempSync(join(tmpdir(), 'clara-thread-registry-migrate-'))
    const path = join(dir, 'clara.db')
    const legacy = new Database(path)
    legacy.pragma('user_version = 30')
    legacy.exec(`
      CREATE TABLE clara_threads (
        harness_id TEXT NOT NULL,
        thread_id TEXT NOT NULL,
        first_seen_at INTEGER NOT NULL,
        last_seen_at INTEGER NOT NULL,
        PRIMARY KEY (harness_id, thread_id)
      );
      INSERT INTO clara_threads (harness_id, thread_id, first_seen_at, last_seen_at)
      VALUES ('harness-a', 'ses_legacy', 1, 1);
    `)
    legacy.close()

    db = openDatabase(path)
    const row = db
      .prepare('SELECT id FROM clara_threads WHERE harness_id = ? AND thread_id = ?')
      .get('harness-a', 'ses_legacy') as { id: string } | undefined

    expect(row?.id).toMatch(UUID)
  })
})
