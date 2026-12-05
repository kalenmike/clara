import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SCHEMA_VERSION, closeDatabase, openDatabase } from '../src/store/database.ts'

let dir: string
let path: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'clara-wording-migration-'))
  path = join(dir, 'clara.db')
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

describe('session wording removal migration', () => {
  it('deletes the retired synced key and keeps other client storage rows', () => {
    const legacy = new Database(path)
    legacy.exec(`
      CREATE TABLE client_storage (
        namespace TEXT NOT NULL,
        key TEXT NOT NULL,
        value TEXT,
        updated_at INTEGER NOT NULL,
        updated_by TEXT,
        PRIMARY KEY (namespace, key)
      ) WITHOUT ROWID;

      INSERT INTO client_storage (namespace, key, value, updated_at, updated_by)
      VALUES
        ('default', 'clara.sessionWording', 'Brief', 1, NULL),
        ('default', 'clara.theme', 'dark', 1, NULL);

      PRAGMA user_version = 22;
    `)
    legacy.close()

    const db = openDatabase(path)
    try {
      expect(db.pragma('user_version', { simple: true })).toBe(SCHEMA_VERSION)
      const rows = db.prepare('SELECT key FROM client_storage ORDER BY key').all()
      expect(rows).toEqual([{ key: 'clara.theme' }])
    } finally {
      closeDatabase(db)
    }
  })

  it('skips a partial database without client storage', () => {
    const legacy = new Database(path)
    legacy.pragma('user_version = 22')
    legacy.close()

    const db = openDatabase(path)
    try {
      expect(db.pragma('user_version', { simple: true })).toBe(SCHEMA_VERSION)
    } finally {
      closeDatabase(db)
    }
  })
})
