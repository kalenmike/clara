import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createApiApp } from '../src/api/app.ts'
import type { ApiDependencies } from '../src/api/context.ts'
import type { HarnessEvent, HarnessEventHub } from '../src/harness/events.ts'
import type { HarnessManager } from '../src/harness/manager.ts'
import {
  closeDatabase,
  openDatabase,
  schemaVersion,
  SCHEMA_VERSION,
  type ClaraDatabase,
} from '../src/store/database.ts'
import { ThreadStarsStore } from '../src/threads/stars.ts'

let dir: string
let db: ClaraDatabase
let published: HarnessEvent[]

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'clara-thread-stars-'))
  db = openDatabase(join(dir, 'clara.db'))
  published = []
})

afterEach(() => {
  closeDatabase(db)
  rmSync(dir, { recursive: true, force: true })
})

/** `thread-1` has a harness mapping; `saved` is known without one. */
function createTestApi(withStore = true) {
  const harness = {
    configured: false,
    list: () => [],
    connection: () => undefined,
    metadata: {
      threadInfoForPublicId: (id: string) => (['thread-1', 'saved'].includes(id) ? {} : undefined),
      ensureThread: () => 'unused',
      threadForPublicId: (id: string) =>
        id === 'thread-1' ? { harnessID: 'harness-1', threadID: 'native-1' } : undefined,
    },
  } as unknown as HarnessManager
  const deps: ApiDependencies = {
    harness,
    info: { version: '0.1.0', protocol: 1 },
    startedAt: 1000,
    canAccess: () => true,
    sessionCount: () => 0,
    events: () =>
      ({ publish: (frame: HarnessEvent) => published.push(frame) }) as unknown as HarnessEventHub,
    ...(withStore ? { threadStars: () => new ThreadStarsStore(db) } : {}),
    log: () => undefined,
  }
  return createApiApp(deps, { token: 'secret' })
}

function request(path: string, method = 'GET'): Request {
  return new Request(`http://clara.local${path}`, {
    method,
    headers: { authorization: 'Bearer secret' },
  })
}

describe('thread stars', () => {
  it('adds the stars table to a database at the previous schema', () => {
    const path = join(dir, 'legacy.db')
    const legacy = new Database(path)
    legacy.pragma('user_version = 40')
    legacy.close()

    const migrated = openDatabase(path)
    try {
      expect(schemaVersion(migrated)).toBe(SCHEMA_VERSION)
      expect(new ThreadStarsStore(migrated).list('thread-1').messageIDs).toEqual([])
    } finally {
      closeDatabase(migrated)
    }
  })

  it('stars and unstars idempotently and tells other devices', async () => {
    const api = createTestApi()
    const path = `/v1/threads/thread-1/stars/${encodeURIComponent('question:a/b')}`

    await api.fetch(request(path, 'PUT'))
    const starred = await api.fetch(request(path, 'PUT'))
    expect(starred.status).toBe(200)
    expect(await starred.json()).toEqual({ threadID: 'thread-1', messageIDs: ['question:a/b'] })
    const read = await api.fetch(request('/v1/threads/thread-1/stars'))
    expect(await read.json()).toEqual({ threadID: 'thread-1', messageIDs: ['question:a/b'] })

    await api.fetch(request(path, 'DELETE'))
    const removed = await api.fetch(request(path, 'DELETE'))
    expect(await removed.json()).toEqual({ threadID: 'thread-1', messageIDs: [] })

    expect(published).toHaveLength(4)
    expect(published[0]).toMatchObject({
      harnessID: 'harness-1',
      event: { type: 'thread.stars.updated', data: { threadID: 'native-1' } },
    })
  })

  it('stars a saved thread that has no harness mapping', async () => {
    const response = await createTestApi().fetch(request('/v1/threads/saved/stars/m1', 'PUT'))
    expect(response.status).toBe(200)
    expect(published).toEqual([])
  })

  it('removes only the stars of the deleted thread', () => {
    const store = new ThreadStarsStore(db)
    store.add('thread-1', 'm1')
    store.add('thread-2', 'm1')
    store.removeThread('thread-1')
    expect(store.list('thread-1').messageIDs).toEqual([])
    expect(store.list('thread-2').messageIDs).toEqual(['m1'])
  })

  it('rejects unknown threads and a missing store', async () => {
    const unknown = await createTestApi().fetch(request('/v1/threads/missing/stars'))
    expect(unknown.status).toBe(404)
    const unavailable = await createTestApi(false).fetch(request('/v1/threads/thread-1/stars'))
    expect(unavailable.status).toBe(503)
  })
})
