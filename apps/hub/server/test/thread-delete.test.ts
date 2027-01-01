import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { ClaraEvent, ClaraThreadMessage } from '@clara/api-contract'
import { createApiApp } from '../src/api/app.ts'
import type { ApiDependencies } from '../src/api/context.ts'
import type { HarnessEventHub } from '../src/harness/events.ts'
import type { HarnessManager } from '../src/harness/manager.ts'
import { HarnessMetadataStore } from '../src/harness/metadata.ts'
import {
  HarnessOfflineError,
  type HarnessConnection,
  type HarnessRequestInput,
} from '../src/harness/types.ts'
import { HistoryService } from '../src/history/service.ts'
import { SpaceStore } from '../src/spaces/store.ts'
import { closeDatabase, openDatabase } from '../src/store/database.ts'
import { SettingsStore } from '../src/store/settings.ts'
import { ThreadDeletionService } from '../src/threads/deletions.ts'
import { ThreadNotesStore } from '../src/threads/notes.ts'
import { ThreadStarsStore } from '../src/threads/stars.ts'

const HARNESS = 'harness-a'
const NATIVE_ID = 'ses_delete_target'
const TOKEN = 'secret'

type AdapterBehavior = 'ok' | 'not-found' | 'server-error' | 'auth-error' | 'offline' | 'missing'

const cleanups: Array<() => Promise<void> | void> = []

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function request(path: string, init: RequestInit = {}): Request {
  const headers = new Headers(init.headers)
  if (!headers.has('authorization')) headers.set('authorization', `Bearer ${TOKEN}`)
  return new Request(`http://clara.local${path}`, { ...init, headers })
}

function createFixture() {
  const dir = mkdtempSync(join(tmpdir(), 'clara-thread-delete-'))
  const db = openDatabase(join(dir, 'clara.db'))
  db.prepare(
    `INSERT INTO harness_identities (harness_id, kind, first_seen_at, last_seen_at)
     VALUES (?, 'opencode', 1, 1)`
  ).run(HARNESS)
  const spaces = new SpaceStore(db)
  const metadata = new HarnessMetadataStore(db, spaces)
  const settings = new SettingsStore(db)
  settings.setHistoryEnabled(true)
  const notes = new ThreadNotesStore(db)
  const stars = new ThreadStarsStore(db)
  const requests: Array<{ method: string; path: string }> = []
  const logs: Array<{ message: string; detail?: unknown }> = []
  const publicEvents: ClaraEvent[] = []
  const messages: ClaraThreadMessage[] = [
    { id: 'u1', type: 'user', time: { created: 1 }, text: 'hello' },
  ]
  let behavior: AdapterBehavior = 'ok'

  const connection: HarnessConnection = {
    id: `connection-${HARNESS}`,
    harnessId: HARNESS,
    kind: 'opencode',
    label: 'Fake',
    transport: 'local',
    online: true,
    capabilities: {},
    credentialConfigured: true,
    createdAt: 1,
    updatedAt: 1,
  }
  const manager = {
    configured: true,
    spaces,
    metadata,
    list: () => (behavior === 'missing' ? [] : [{ ...connection, online: behavior !== 'offline' }]),
    connection: (harnessID: string) =>
      harnessID === HARNESS && behavior !== 'missing'
        ? { ...connection, online: behavior !== 'offline' }
        : undefined,
    subscribe: () => () => undefined,
    requestFor: async (harnessID: string, input: HarnessRequestInput) => {
      requests.push({ method: input.method, path: input.path })
      if (harnessID !== HARNESS)
        return json({ error: { code: 'not_found', message: 'not found' } }, 404)
      if (behavior === 'offline') throw new HarnessOfflineError()
      if (input.method === 'GET' && input.path === `/threads/${NATIVE_ID}/messages`) {
        return json({ data: messages, cursor: { previous: null, next: null } })
      }
      if (input.method === 'GET' && input.path === '/threads/active') {
        return json({ data: { [NATIVE_ID]: { type: 'running' } } })
      }
      if (input.method === 'DELETE' && input.path === `/threads/${NATIVE_ID}`) {
        if (behavior === 'not-found') {
          return json({ error: { code: 'not_found', message: 'not found' } }, 404)
        }
        if (behavior === 'server-error') {
          return json({ error: { code: 'upstream_error', message: 'boom' } }, 500)
        }
        if (behavior === 'auth-error') {
          return json({ error: { code: 'unauthorized', message: 'bad token' } }, 401)
        }
        return new Response(null, { status: 204 })
      }
      return json({ error: { code: 'not_found', message: 'not found' } }, 404)
    },
  } as unknown as HarnessManager

  const events = {
    subscribe: () => () => undefined,
    publishPublic: (event: ClaraEvent) => publicEvents.push(event),
  } as unknown as HarnessEventHub
  const history = new HistoryService({
    db,
    harness: manager,
    settings,
    events,
    dataDir: dir,
    canAccess: () => true,
    log: (message, detail) => logs.push({ message, ...(detail ? { detail } : {}) }),
  })
  history.start()
  let closed = false
  cleanups.push(async () => {
    if (closed) return
    closed = true
    await history.stop()
    closeDatabase(db)
    rmSync(dir, { recursive: true, force: true })
  })

  const deletions = new ThreadDeletionService({
    harness: manager,
    history: () => history,
    notes: () => notes,
    stars: () => stars,
    events: () => events,
    log: (message, detail) => logs.push({ message, ...(detail !== undefined ? { detail } : {}) }),
  })

  const deps: ApiDependencies = {
    harness: manager,
    info: { version: '0.1.0', protocol: 1 },
    startedAt: 1,
    canAccess: () => true,
    sessionCount: () => 0,
    history: () => history,
    threadNotes: () => notes,
    threadStars: () => stars,
    events: () => events,
    log: (message, detail) => logs.push({ message, ...(detail !== undefined ? { detail } : {}) }),
  }

  const publicID = metadata.ensureThread(HARNESS, NATIVE_ID)
  const logPath = join(history.logRoot, 'threads', publicID)

  return {
    api: createApiApp(deps, { token: TOKEN }),
    deletions,
    history,
    metadata,
    notes,
    stars,
    requests,
    logs,
    publicEvents,
    publicID,
    logPath,
    setBehavior: (next: AdapterBehavior) => {
      behavior = next
    },
  }
}

type Fixture = ReturnType<typeof createFixture>

async function seedLocalData(fixture: Fixture): Promise<void> {
  await fixture.history.captureThread(fixture.publicID)
  await fixture.history.flush()
  fixture.notes.write(fixture.publicID, { body: 'keep me', expectedRevision: 0 })
  fixture.stars.add(fixture.publicID, 'u1')

  expect(fixture.history.threadKnown(fixture.publicID)).toBe(true)
  expect(existsSync(fixture.logPath)).toBe(true)
  expect(fixture.notes.read(fixture.publicID).body).toBe('keep me')
  expect(fixture.stars.list(fixture.publicID).messageIDs).toEqual(['u1'])
}

function deleteRequest(publicID: string): Request {
  return request(`/v1/threads/${encodeURIComponent(publicID)}`, { method: 'DELETE' })
}

describe('DELETE /v1/threads/:threadID', () => {
  it('deletes locally and confirms an online adapter delete', async () => {
    const fixture = createFixture()
    await seedLocalData(fixture)

    const response = await fixture.api.fetch(deleteRequest(fixture.publicID))

    expect(response.status).toBe(204)
    expect(fixture.requests).toContainEqual({
      method: 'DELETE',
      path: `/threads/${NATIVE_ID}`,
    })
    expect(fixture.notes.read(fixture.publicID).body).toBe('')
    expect(fixture.stars.list(fixture.publicID).messageIDs).toEqual([])
    expect(fixture.history.threadKnown(fixture.publicID)).toBe(false)
    expect(fixture.metadata.threadForPublicId(fixture.publicID)).toBeUndefined()
    expect(existsSync(fixture.logPath)).toBe(false)
    await expect.poll(() => fixture.metadata.threadDeletion(fixture.publicID)).toBeUndefined()
  })

  it('treats an adapter 404 as already deleted and cleans up local data', async () => {
    const fixture = createFixture()
    await seedLocalData(fixture)
    fixture.setBehavior('not-found')

    const response = await fixture.api.fetch(deleteRequest(fixture.publicID))

    expect(response.status).toBe(204)
    expect(fixture.notes.read(fixture.publicID).body).toBe('')
    expect(fixture.stars.list(fixture.publicID).messageIDs).toEqual([])
    expect(fixture.history.threadKnown(fixture.publicID)).toBe(false)
    expect(fixture.metadata.threadForPublicId(fixture.publicID)).toBeUndefined()
    expect(existsSync(fixture.logPath)).toBe(false)
    await expect.poll(() => fixture.metadata.threadDeletion(fixture.publicID)).toBeUndefined()
    const detail = await fixture.api.fetch(
      request(`/v1/threads/${encodeURIComponent(fixture.publicID)}`)
    )
    expect(detail.status).toBe(404)
  })

  it.each([
    {
      label: 'server error',
      behavior: 'server-error' as AdapterBehavior,
      code: 'upstream_error',
      message: 'boom',
    },
    {
      label: 'auth error',
      behavior: 'auth-error' as AdapterBehavior,
      code: 'unauthorized',
      message: 'bad token',
    },
    {
      label: 'offline adapter',
      behavior: 'offline' as AdapterBehavior,
      code: 'harness_offline',
      message: 'That harness adapter is offline.',
    },
    {
      label: 'missing harness',
      behavior: 'missing' as AdapterBehavior,
      code: 'harness_missing',
      message: 'That harness is no longer paired.',
    },
  ])(
    'removes local data, hides the row, logs the failure, and queues it on $label',
    async ({ behavior, code, message }) => {
      const fixture = createFixture()
      await seedLocalData(fixture)
      fixture.setBehavior(behavior)

      const response = await fixture.api.fetch(deleteRequest(fixture.publicID))

      expect(response.status).toBe(204)
      expect(fixture.notes.read(fixture.publicID).body).toBe('')
      expect(fixture.stars.list(fixture.publicID).messageIDs).toEqual([])
      expect(fixture.history.threadKnown(fixture.publicID)).toBe(false)
      expect(fixture.metadata.threadForPublicId(fixture.publicID)).toBeUndefined()
      expect(existsSync(fixture.logPath)).toBe(false)

      const pending = fixture.metadata.threadDeletion(fixture.publicID)
      expect(pending).toMatchObject({
        publicID: fixture.publicID,
        harnessID: HARNESS,
        harnessThreadID: NATIVE_ID,
      })
      expect(pending?.lastError).toContain(`${code}:`)
      expect(pending?.lastError).toContain(message)
      expect(fixture.metadata.listThreadDeletions()).toHaveLength(1)

      await expect
        .poll(() =>
          fixture.logs.some(
            (entry) =>
              entry.message.includes(fixture.publicID) &&
              entry.message.includes(HARNESS) &&
              entry.message.includes(NATIVE_ID) &&
              entry.message.includes(code) &&
              entry.message.includes(message)
          )
        )
        .toBe(true)

      expect(fixture.publicEvents).toContainEqual(
        expect.objectContaining({
          type: 'thread.deleted',
          data: { threadID: fixture.publicID },
        })
      )
      expect(fixture.history.listIndexedThreads({ limit: 50 }).data).toEqual([])

      const detail = await fixture.api.fetch(
        request(`/v1/threads/${encodeURIComponent(fixture.publicID)}`)
      )
      expect(detail.status).toBe(404)
      const messages = await fixture.api.fetch(
        request(`/v1/threads/${encodeURIComponent(fixture.publicID)}/messages`)
      )
      expect(messages.status).toBe(404)
    }
  )

  it('retries a pending delete when the adapter returns and clears the tombstone', async () => {
    const fixture = createFixture()
    await seedLocalData(fixture)
    fixture.setBehavior('offline')

    await fixture.api.fetch(deleteRequest(fixture.publicID))
    expect(fixture.metadata.threadDeletion(fixture.publicID)).toBeDefined()

    fixture.setBehavior('ok')
    await fixture.deletions.retryPending(true)

    expect(fixture.requests.filter((item) => item.method === 'DELETE')).toEqual([
      { method: 'DELETE', path: `/threads/${NATIVE_ID}` },
    ])
    expect(fixture.metadata.threadDeletion(fixture.publicID)).toBeUndefined()
  })

  it('deletes a saved-history row whose live registry mapping is already gone', async () => {
    const fixture = createFixture()
    await seedLocalData(fixture)
    fixture.metadata.removeThread(fixture.publicID)
    fixture.setBehavior('offline')

    expect(fixture.metadata.threadForPublicId(fixture.publicID)).toBeUndefined()
    expect(fixture.history.getCapturedThread(fixture.publicID)).toBeDefined()

    const response = await fixture.api.fetch(deleteRequest(fixture.publicID))

    expect(response.status).toBe(204)
    expect(fixture.notes.read(fixture.publicID).body).toBe('')
    expect(fixture.stars.list(fixture.publicID).messageIDs).toEqual([])
    expect(fixture.history.threadKnown(fixture.publicID)).toBe(false)
    expect(fixture.metadata.threadDeletion(fixture.publicID)).toMatchObject({
      publicID: fixture.publicID,
      harnessID: HARNESS,
      harnessThreadID: NATIVE_ID,
    })
  })

  it('keeps a pending delete hidden from live active maps and stable IDs', async () => {
    const fixture = createFixture()
    await seedLocalData(fixture)
    fixture.setBehavior('server-error')

    await fixture.api.fetch(deleteRequest(fixture.publicID))
    expect(fixture.metadata.threadDeletion(fixture.publicID)).toBeDefined()

    const active = await fixture.api.fetch(
      request(`/v1/threads/active?harnessID=${encodeURIComponent(HARNESS)}`)
    )
    expect(active.status).toBe(200)
    expect(await active.json()).toEqual({})
    expect(fixture.metadata.ensureThread(HARNESS, NATIVE_ID)).toBe(fixture.publicID)
    expect(fixture.metadata.threadForPublicId(fixture.publicID)).toBeUndefined()
    expect(fixture.metadata.publicIdForThread(HARNESS, NATIVE_ID)).toBeUndefined()
  })

  it('returns 204 for an already unknown thread idempotently', async () => {
    const fixture = createFixture()

    const response = await fixture.api.fetch(deleteRequest('thread-does-not-exist'))

    expect(response.status).toBe(204)
    expect(fixture.metadata.listThreadDeletions()).toEqual([])
  })

  it('keeps the pending delete when local cleanup fails and finishes it on retry', async () => {
    const fixture = createFixture()
    await seedLocalData(fixture)
    const remove = fixture.notes.remove.bind(fixture.notes)
    let fail = true
    fixture.notes.remove = (threadID) => {
      if (fail) {
        fail = false
        throw new Error('notes disk full')
      }
      remove(threadID)
    }

    const response = await fixture.api.fetch(deleteRequest(fixture.publicID))

    expect(response.status).toBe(204)
    expect(fixture.metadata.threadDeletion(fixture.publicID)).toBeDefined()
    expect(
      fixture.logs.some(
        (entry) =>
          entry.message.includes(`could not remove notes for deleted thread ${fixture.publicID}`) &&
          entry.detail instanceof Error &&
          entry.detail.message === 'notes disk full'
      )
    ).toBe(true)
    expect(fixture.requests.some((item) => item.method === 'DELETE')).toBe(false)

    await fixture.deletions.retryPending(true)

    expect(fixture.requests).toContainEqual({
      method: 'DELETE',
      path: `/threads/${NATIVE_ID}`,
    })
    expect(fixture.notes.read(fixture.publicID).body).toBe('')
    expect(fixture.metadata.threadDeletion(fixture.publicID)).toBeUndefined()
  })
})

describe('pending thread deletion persistence', () => {
  it('survives a database reopen until explicitly cleared', () => {
    const dir = mkdtempSync(join(tmpdir(), 'clara-thread-deletion-store-'))
    const path = join(dir, 'clara.db')
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }))

    const first = openDatabase(path)
    const spaces = new SpaceStore(first)
    const metadata = new HarnessMetadataStore(first, spaces)
    metadata.recordThreadDeletion({
      publicID: 'thread-pending',
      harnessID: HARNESS,
      harnessThreadID: NATIVE_ID,
      now: 10,
    })
    closeDatabase(first)

    const reopened = openDatabase(path)
    try {
      const store = new HarnessMetadataStore(reopened, new SpaceStore(reopened))
      expect(store.threadDeletion('thread-pending')).toMatchObject({
        publicID: 'thread-pending',
        harnessID: HARNESS,
        harnessThreadID: NATIVE_ID,
        createdAt: 10,
        attempts: 0,
      })
      expect(store.pendingThreadDeletionForHarnessThread(HARNESS, NATIVE_ID)?.publicID).toBe(
        'thread-pending'
      )
      store.clearThreadDeletion('thread-pending')
      expect(store.threadDeletion('thread-pending')).toBeUndefined()
    } finally {
      closeDatabase(reopened)
    }
  })
})

describe('HarnessMetadataStore.pruneEmptyDraftThreads', () => {
  it('removes only untitled message-free drafts without history', () => {
    const fixture = createFixture()
    const draftID = fixture.metadata.ensureThread(HARNESS, 'ses_empty_draft')
    fixture.metadata.setSignals(HARNESS, 'ses_empty_draft', {
      last: 'none',
      awaitingInput: false,
      lastError: false,
      planReply: false,
    })
    const realID = fixture.metadata.ensureThread(HARNESS, 'ses_real')
    fixture.metadata.setSignals(HARNESS, 'ses_real', {
      last: 'user',
      awaitingInput: false,
      lastError: false,
      planReply: false,
    })
    const titledID = fixture.metadata.ensureThread(HARNESS, 'ses_titled')
    fixture.metadata.setTitle(HARNESS, 'ses_titled', 'Keep me')
    fixture.metadata.setSignals(HARNESS, 'ses_titled', {
      last: 'none',
      awaitingInput: false,
      lastError: false,
      planReply: false,
    })

    expect(fixture.metadata.pruneEmptyDraftThreads()).toBe(1)
    expect(fixture.metadata.threadForPublicId(draftID)).toBeUndefined()
    expect(fixture.metadata.threadForPublicId(realID)).toBeDefined()
    expect(fixture.metadata.threadForPublicId(titledID)).toBeDefined()
  })
})
