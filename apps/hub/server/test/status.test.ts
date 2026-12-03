import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { openSqlite } from '@clara/sqlite'
import { readPairedAdapters } from '../src/status.ts'

const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'clara-hub-status-'))
  roots.push(dir)
  return dir
}

function createDatabase(path: string): void {
  const db = openSqlite(path)
  try {
    db.exec(`
      CREATE TABLE harness_connections (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        label TEXT NOT NULL,
        adapter_version TEXT,
        host_json TEXT,
        transport TEXT,
        online INTEGER NOT NULL DEFAULT 0,
        last_seen_at INTEGER,
        forgotten_at INTEGER,
        created_at INTEGER NOT NULL
      );
    `)
    const insert = db.prepare(
      `INSERT INTO harness_connections
         (id, kind, label, adapter_version, host_json, transport, online, last_seen_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    insert.run(
      'one',
      'opencode',
      'OpenCode',
      '0.1.0',
      JSON.stringify({
        hostname: 'studio',
        platform: 'darwin',
        arch: 'arm64',
        container: { runtime: 'docker' },
      }),
      'relay',
      1,
      123,
      1
    )
    insert.run('two', 'claude', 'Claude', null, null, 'local', 0, null, 2)
    insert.run('forgotten', 'pi', 'Pi', null, null, 'local', 1, null, 3)
    db.prepare('UPDATE harness_connections SET forgotten_at = 1 WHERE id = ?').run('forgotten')
  } finally {
    db.close()
  }
}

describe('readPairedAdapters', () => {
  it('reads every paired adapter without forgetting rows', () => {
    const dir = tempDir()
    const dbPath = join(dir, 'clara.db')
    createDatabase(dbPath)
    expect(readPairedAdapters(dir, { CLARA_DB_PATH: dbPath })).toEqual([
      {
        id: 'one',
        kind: 'opencode',
        label: 'OpenCode',
        online: true,
        transport: 'relay',
        version: '0.1.0',
        host: {
          hostname: 'studio',
          platform: 'darwin',
          arch: 'arm64',
          container: 'docker',
        },
        lastSeenAt: 123,
      },
      {
        id: 'two',
        kind: 'claude',
        label: 'Claude',
        online: false,
        transport: 'local',
      },
    ])
  })

  it('returns nothing when the hub has not created a database', () => {
    expect(readPairedAdapters(tempDir())).toEqual([])
  })

  it('returns nothing when the database has no harness table', () => {
    const dir = tempDir()
    const dbPath = join(dir, 'clara.db')
    openSqlite(dbPath).close()
    expect(readPairedAdapters(dir, { CLARA_DB_PATH: dbPath })).toEqual([])
  })
})
