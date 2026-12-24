import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { afterEach, describe, expect, it } from 'vitest'
import { CLARA_THREAD_NOTE_MAX_BYTES, type ClaraThreadNotes } from '@clara/api-contract'
import { createApiApp } from '../src/api/app.ts'
import type { ApiDependencies } from '../src/api/context.ts'
import type { HarnessManager } from '../src/harness/manager.ts'
import type { ClaraDatabase } from '../src/store/database.ts'
import {
  closeDatabase,
  openDatabase,
  schemaVersion,
  SCHEMA_VERSION,
} from '../src/store/database.ts'
import { ThreadNotesStore } from '../src/threads/notes.ts'

const dirs: string[] = []

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'clara-thread-notes-'))
  dirs.push(dir)
  return dir
}

function createTestApi(
  db: ClaraDatabase,
  options: { knownThreads?: string[]; withStore?: boolean } = {}
) {
  const known = new Set(options.knownThreads ?? ['thread-1'])
  const harness = {
    configured: false,
    list: () => [],
    connection: () => undefined,
    metadata: {
      threadInfoForPublicId: (publicID: string) => (known.has(publicID) ? {} : undefined),
      ensureThread: () => 'unused',
      threadForPublicId: () => undefined,
    },
  } as unknown as HarnessManager
  const deps: ApiDependencies = {
    harness,
    info: { version: '0.1.0', protocol: 1 },
    startedAt: 1000,
    canAccess: () => true,
    sessionCount: () => 0,
    ...(options.withStore === false ? {} : { threadNotes: () => new ThreadNotesStore(db) }),
    log: () => undefined,
  }
  return createApiApp(deps, { token: 'secret' })
}

function request(path: string, init: RequestInit = {}): Request {
  return new Request(`http://clara.local${path}`, {
    ...init,
    headers: { authorization: 'Bearer secret', ...init.headers },
  })
}

function put(path: string, body: unknown): Request {
  return request(path, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

describe('thread notes migration', () => {
  it('adds the notes table to an existing database at the previous schema', () => {
    const path = join(tempDir(), 'clara.db')
    const legacy = new Database(path)
    legacy.pragma('user_version = 39')
    legacy.close()

    const db = openDatabase(path)
    try {
      expect(schemaVersion(db)).toBe(SCHEMA_VERSION)
      const columns = db.prepare('PRAGMA table_info(thread_notes)').all() as Array<{ name: string }>
      expect(columns.map((column) => column.name)).toEqual([
        'thread_id',
        'body',
        'revision',
        'created_at',
        'updated_at',
      ])
    } finally {
      closeDatabase(db)
    }
  })
})

describe('ThreadNotesStore', () => {
  it('reads an empty note before the first save', () => {
    const db = openDatabase(join(tempDir(), 'clara.db'))
    try {
      expect(new ThreadNotesStore(db).read('thread-1')).toEqual({
        threadID: 'thread-1',
        body: '',
        revision: 0,
        updatedAt: null,
      })
    } finally {
      closeDatabase(db)
    }
  })

  it('writes, updates, and keeps Unicode and newlines intact across reopens', () => {
    const path = join(tempDir(), 'clara.db')
    const first = openDatabase(path)
    const note = 'First line\n\n• café — 日本語 🧪\n'
    try {
      const store = new ThreadNotesStore(first)
      const created = store.write('thread-1', { body: note, expectedRevision: 0 })
      expect(created).toMatchObject({
        ok: true,
        note: { threadID: 'thread-1', body: note, revision: 1 },
      })
      if (created.ok) expect(created.note.updatedAt).toEqual(expect.any(Number))

      const updated = store.write('thread-1', { body: 'changed', expectedRevision: 1 })
      expect(updated).toMatchObject({
        ok: true,
        note: { body: 'changed', revision: 2 },
      })
    } finally {
      closeDatabase(first)
    }

    const second = openDatabase(path)
    try {
      expect(new ThreadNotesStore(second).read('thread-1')).toMatchObject({
        threadID: 'thread-1',
        body: 'changed',
        revision: 2,
      })
    } finally {
      closeDatabase(second)
    }
  })

  it('rejects a stale expected revision without overwriting the stored note', () => {
    const db = openDatabase(join(tempDir(), 'clara.db'))
    try {
      const store = new ThreadNotesStore(db)
      store.write('thread-1', { body: 'from device A', expectedRevision: 0 })
      const conflict = store.write('thread-1', { body: 'from device B', expectedRevision: 0 })
      expect(conflict).toMatchObject({
        ok: false,
        conflict: true,
        note: { body: 'from device A', revision: 1 },
      })
      expect(store.read('thread-1')).toMatchObject({ body: 'from device A', revision: 1 })

      const saved = store.write('thread-1', { body: 'kept', expectedRevision: 1 })
      expect(saved).toMatchObject({ ok: true, note: { body: 'kept', revision: 2 } })
    } finally {
      closeDatabase(db)
    }
  })

  it('removes a note with its thread', () => {
    const db = openDatabase(join(tempDir(), 'clara.db'))
    try {
      const store = new ThreadNotesStore(db)
      store.write('thread-1', { body: 'scratch', expectedRevision: 0 })
      store.remove('thread-1')
      expect(store.read('thread-1')).toMatchObject({ body: '', revision: 0, updatedAt: null })
    } finally {
      closeDatabase(db)
    }
  })
})

describe('thread notes routes', () => {
  it('reads and saves notes without an online harness', async () => {
    const db = openDatabase(join(tempDir(), 'clara.db'))
    try {
      const api = createTestApi(db)

      const empty = await api.fetch(request('/v1/threads/thread-1/notes'))
      expect(empty.status).toBe(200)
      expect(await empty.json()).toEqual({
        threadID: 'thread-1',
        body: '',
        revision: 0,
        updatedAt: null,
      })

      const saved = await api.fetch(
        put('/v1/threads/thread-1/notes', { body: 'Remember the retry loop', expectedRevision: 0 })
      )
      expect(saved.status).toBe(200)
      const savedBody = (await saved.json()) as ClaraThreadNotes
      expect(savedBody).toMatchObject({
        threadID: 'thread-1',
        body: 'Remember the retry loop',
        revision: 1,
      })

      const read = await api.fetch(request('/v1/threads/thread-1/notes'))
      expect(await read.json()).toEqual(savedBody)
    } finally {
      closeDatabase(db)
    }
  })

  it('returns 409 with the current note when the revision is stale', async () => {
    const db = openDatabase(join(tempDir(), 'clara.db'))
    try {
      const api = createTestApi(db)
      await api.fetch(put('/v1/threads/thread-1/notes', { body: 'first', expectedRevision: 0 }))
      const response = await api.fetch(
        put('/v1/threads/thread-1/notes', { body: 'second', expectedRevision: 0 })
      )
      expect(response.status).toBe(409)
      expect(await response.json()).toMatchObject({
        error: {
          code: 'thread_notes_conflict',
          details: { threadID: 'thread-1', body: 'first', revision: 1 },
        },
      })
    } finally {
      closeDatabase(db)
    }
  })

  it('rejects unknown threads, oversized notes, and a missing store', async () => {
    const db = openDatabase(join(tempDir(), 'clara.db'))
    try {
      const api = createTestApi(db)
      const unknown = await api.fetch(request('/v1/threads/missing/notes'))
      expect(unknown.status).toBe(404)

      const oversized = await api.fetch(
        put('/v1/threads/thread-1/notes', {
          body: 'a'.repeat(CLARA_THREAD_NOTE_MAX_BYTES + 1),
        })
      )
      expect(oversized.status).toBe(400)

      const withoutStore = createTestApi(db, { withStore: false })
      const unavailable = await withoutStore.fetch(request('/v1/threads/thread-1/notes'))
      expect(unavailable.status).toBe(503)
    } finally {
      closeDatabase(db)
    }
  })
})
