import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { afterEach, describe, expect, it } from 'vitest'
import { HistoryMetadataStore } from '../src/history/store.ts'
import {
  SCHEMA_VERSION,
  closeDatabase,
  openDatabase,
  schemaVersion,
} from '../src/store/database.ts'

const dirs: string[] = []

function tempDbPath(): string {
  const dir = mkdtempSync(join(tmpdir(), 'clara-saved-structure-'))
  dirs.push(dir)
  return join(dir, 'clara.db')
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function columnNames(db: Database.Database, table: string): string[] {
  return (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map(
    (row) => row.name
  )
}

describe('saved thread structural classification migration', () => {
  it('adds structural columns and backfills existing registry parent links', () => {
    const path = tempDbPath()
    const legacy = new Database(path)
    legacy.pragma('foreign_keys = OFF')
    legacy.exec(`
      CREATE TABLE clara_threads (
        id TEXT,
        harness_id TEXT,
        thread_id TEXT,
        parent_thread_id TEXT
      );

      CREATE TABLE history_threads (
        thread_id TEXT PRIMARY KEY,
        harness_id TEXT,
        harness_thread_id TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      INSERT INTO clara_threads (id, harness_id, thread_id, parent_thread_id)
        VALUES ('pub-parent', 'harness-a', 'ses_parent', NULL);
      INSERT INTO clara_threads (id, harness_id, thread_id, parent_thread_id)
        VALUES ('pub-child', 'harness-a', 'ses_child', 'ses_parent');
      INSERT INTO history_threads (thread_id, harness_id, harness_thread_id, created_at, updated_at)
        VALUES ('pub-child', 'harness-a', 'ses_child', 1, 2);
      INSERT INTO history_threads (thread_id, harness_id, harness_thread_id, created_at, updated_at)
        VALUES ('pub-orphan', 'harness-a', 'ses_orphan', 1, 2);

      PRAGMA user_version = 52;
    `)
    legacy.close()

    const db = openDatabase(path)
    try {
      expect(schemaVersion(db)).toBe(SCHEMA_VERSION)
      expect(columnNames(db as unknown as Database.Database, 'clara_threads')).toEqual(
        expect.arrayContaining(['parent_public_id', 'is_fork'])
      )
      expect(columnNames(db as unknown as Database.Database, 'history_threads')).toEqual(
        expect.arrayContaining(['parent_id', 'is_fork'])
      )
      expect(
        db.prepare('SELECT id, parent_public_id, is_fork FROM clara_threads ORDER BY id').all()
      ).toEqual([
        { id: 'pub-child', parent_public_id: 'pub-parent', is_fork: 0 },
        { id: 'pub-parent', parent_public_id: null, is_fork: 0 },
      ])
      expect(
        db
          .prepare('SELECT thread_id, parent_id, is_fork FROM history_threads ORDER BY thread_id')
          .all()
      ).toEqual([
        { thread_id: 'pub-child', parent_id: 'pub-parent', is_fork: 0 },
        { thread_id: 'pub-orphan', parent_id: null, is_fork: 0 },
      ])
    } finally {
      closeDatabase(db)
    }

    // Reopening an up-to-date database keeps the result stable.
    const reopened = openDatabase(path)
    try {
      expect(schemaVersion(reopened)).toBe(SCHEMA_VERSION)
      expect(
        reopened
          .prepare('SELECT parent_id, is_fork FROM history_threads WHERE thread_id = ?')
          .get('pub-child')
      ).toEqual({ parent_id: 'pub-parent', is_fork: 0 })
    } finally {
      closeDatabase(reopened)
    }
  })

  it('snapshots child parentage and fork classification for history-only rows', () => {
    const db = openDatabase(tempDbPath())
    try {
      const store = new HistoryMetadataStore(db)
      store.ensurePending({ threadID: 'pub-parent', harnessID: 'harness-a', now: 1 })
      store.ensurePending({ threadID: 'pub-child', harnessID: 'harness-a', now: 1 })
      store.ensurePending({ threadID: 'pub-fork', harnessID: 'harness-a', now: 1 })
      store.setDisplayMetadata('pub-child', {
        spaceID: 'space-1',
        parentID: 'pub-parent',
      })
      store.setDisplayMetadata('pub-fork', {
        spaceID: 'space-1',
        parentID: 'pub-parent',
        isFork: true,
      })

      const page = store.listIndexedThreads({ spaceID: 'space-1' })
      expect(page.data.find((row) => row.threadID === 'pub-child')).toMatchObject({
        threadID: 'pub-child',
        parentID: 'pub-parent',
      })
      expect(page.data.find((row) => row.threadID === 'pub-child')?.isFork).toBeUndefined()
      expect(page.data.find((row) => row.threadID === 'pub-fork')).toMatchObject({
        threadID: 'pub-fork',
        parentID: 'pub-parent',
        isFork: true,
      })
      expect(store.get('pub-child')).toMatchObject({ parentID: 'pub-parent' })
      expect(store.get('pub-fork')).toMatchObject({ parentID: 'pub-parent', isFork: true })
    } finally {
      closeDatabase(db)
    }
  })
})
