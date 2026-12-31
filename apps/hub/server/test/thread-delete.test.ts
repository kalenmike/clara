import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { ClaraThreadMessage } from '@clara/api-contract'
import { createApiApp } from '../src/api/app.ts'
import type { ApiDependencies } from '../src/api/context.ts'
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
import { ThreadNotesStore } from '../src/threads/notes.ts'
import { ThreadStarsStore } from '../src/threads/stars.ts'

const HARNESS = 'harness-a'
const NATIVE_ID = 'ses_delete_target'
const TOKEN = 'secret'

type AdapterBehavior = 'ok' | 'not-found' | 'server-error' | 'auth-error' | 'offline'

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
    list: () => [{ ...connection, online: behavior !== 'offline' }],
    connection: (harnessID: string) =>
      harnessID === HARNESS ? { ...connection, online: behavior !== 'offline' } : undefined,
    subscribe: () => () => undefined,
    requestFor: async (harnessID: string, input: HarnessRequestInput) => {
      requests.push({ method: input.method, path: input.path })
      if (harnessID !== HARNESS)
        return json({ error: { code: 'not_found', message: 'not found' } }, 404)
      if (behavior === 'offline') throw new HarnessOfflineError()
      if (input.method === 'GET' && input.path === `/threads/${NATIVE_ID}/messages`) {
        return json({ data: messages, cursor: { previous: null, next: null } })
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

  const events = { subscribe: () => () => undefined }
  const history = new HistoryService({
    db,
    harness: manager,
    settings,
    events,
    dataDir: dir,
    canAccess: () => true,
    log: () => undefined,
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

  const deps: ApiDependencies = {
    harness: manager,
    info: { version: '0.1.0', protocol: 1 },
    startedAt: 1,
    canAccess: () => true,
    sessionCount: () => 0,
    history: () => history,
    threadNotes: () => notes,
    threadStars: () => stars,
    log: () => undefined,
  }

  const publicID = metadata.ensureThread(HARNESS, NATIVE_ID)
  const logPath = join(history.logRoot, 'threads', publicID)

  return {
    api: createApiApp(deps, { token: TOKEN }),
    history,
    metadata,
    notes,
    stars,
    requests,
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

describe('DELETE /v1/threads/:threadID', () => {
  it('treats an adapter 404 as already deleted and cleans up local data', async () => {
    const fixture = createFixture()
    await seedLocalData(fixture)
    fixture.setBehavior('not-found')

    const response = await fixture.api.fetch(
      request(`/v1/threads/${encodeURIComponent(fixture.publicID)}`, { method: 'DELETE' })
    )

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
    expect(
      fixture.history
        .listIndexedThreads({ limit: 50 })
        .data.some((thread) => thread.threadID === fixture.publicID)
    ).toBe(false)
    const detail = await fixture.api.fetch(
      request(`/v1/threads/${encodeURIComponent(fixture.publicID)}`)
    )
    expect(detail.status).toBe(404)
  })

  it.each([
    {
      label: 'server error',
      behavior: 'server-error' as AdapterBehavior,
      status: 502,
      code: 'upstream_error',
    },
    {
      label: 'auth error',
      behavior: 'auth-error' as AdapterBehavior,
      status: 502,
      code: 'harness_auth',
    },
    {
      label: 'offline adapter',
      behavior: 'offline' as AdapterBehavior,
      status: 503,
      code: 'harness_offline',
    },
  ])('leaves local data intact on a non-404 $label', async ({ behavior, status, code }) => {
    const fixture = createFixture()
    await seedLocalData(fixture)
    fixture.setBehavior(behavior)

    const response = await fixture.api.fetch(
      request(`/v1/threads/${encodeURIComponent(fixture.publicID)}`, { method: 'DELETE' })
    )

    expect(response.status).toBe(status)
    expect(await response.json()).toMatchObject({ error: { code } })
    expect(fixture.notes.read(fixture.publicID).body).toBe('keep me')
    expect(fixture.stars.list(fixture.publicID).messageIDs).toEqual(['u1'])
    expect(fixture.history.threadKnown(fixture.publicID)).toBe(true)
    expect(fixture.metadata.threadForPublicId(fixture.publicID)).toBeDefined()
    expect(existsSync(fixture.logPath)).toBe(true)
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
