import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type {
  ClaraEvent,
  ClaraThread,
  ClaraThreadMessage,
  ClaraThreadMessagesResponse,
} from '@clara/api-contract'
import { createApiApp } from '../src/api/app.ts'
import type { ApiDependencies } from '../src/api/context.ts'
import type { HarnessEvent } from '../src/harness/events.ts'
import { HarnessMetadataStore } from '../src/harness/metadata.ts'
import type { HarnessManager } from '../src/harness/manager.ts'
import {
  HarnessOfflineError,
  type HarnessConnection,
  type HarnessRequestInput,
} from '../src/harness/types.ts'
import {
  HistoryService,
  type HistoryEventSource,
  type HistoryReadResult,
} from '../src/history/service.ts'
import { SpaceStore } from '../src/spaces/store.ts'
import { closeDatabase, openDatabase } from '../src/store/database.ts'
import { SettingsStore } from '../src/store/settings.ts'

const HARNESS = 'harness-a'
const TOKEN = 'secret'

const cleanups: Array<() => Promise<void> | void> = []

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) {
    await cleanup()
  }
})

function user(id: string, created: number, text = id): ClaraThreadMessage {
  return { id, type: 'user', time: { created }, text }
}

function assistant(id: string, created: number, text = id): ClaraThreadMessage {
  return {
    id,
    type: 'assistant',
    time: { created, completed: created + 1 },
    agent: 'build',
    model: { id: 'model', providerID: 'provider' },
    content: [{ type: 'text', text }],
    finish: 'stop',
  }
}

function event(type: string, threadID: string): ClaraEvent {
  return {
    id: `${type}:${threadID}:${Math.random()}`,
    created: Date.now(),
    type,
    data: { threadID },
  } as unknown as ClaraEvent
}

class FakeEvents implements HistoryEventSource {
  private readonly listeners = new Set<(frame: HarnessEvent) => void>()

  subscribe(listener: (frame: HarnessEvent) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  emit(harnessID: string, value: ClaraEvent): void {
    for (const listener of this.listeners) listener({ harnessID, event: value })
  }
}

class FakeHarness {
  online = true
  truncated = false
  forkBehavior: 'copy' | 'empty' | 'shorter' = 'copy'
  forkCounter = 0
  requests: Array<{ harnessID: string; method: string; path: string; search?: string }> = []
  private readonly threads = new Map<string, ClaraThreadMessage[]>()
  private readonly listeners = new Set<() => void>()
  readonly metadata: HarnessMetadataStore
  readonly manager: HarnessManager

  constructor(metadata: HarnessMetadataStore) {
    this.metadata = metadata
    this.manager = this as unknown as HarnessManager
  }

  setMessages(threadID: string, messages: ClaraThreadMessage[]): void {
    this.threads.set(
      threadID,
      messages.map((message) => structuredClone(message))
    )
  }

  list(): HarnessConnection[] {
    return [this.connection(HARNESS) as HarnessConnection]
  }

  connection(harnessID: string): HarnessConnection | undefined {
    if (harnessID !== HARNESS) return undefined
    return {
      id: `connection-${HARNESS}`,
      harnessId: HARNESS,
      adapterId: 'adapter-a',
      kind: 'opencode',
      label: 'Fake',
      transport: 'local',
      online: this.online,
      capabilities: {},
      credentialConfigured: true,
      createdAt: 1,
      updatedAt: 1,
    }
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  overlayThread(
    harnessID: string,
    thread: ClaraThread,
    scope?: { spaceID?: string; projectID?: string }
  ): ClaraThread {
    return this.metadata.overlayThread(harnessID, thread, scope)
  }

  publicThread(harnessID: string, thread: ClaraThread): ClaraThread {
    const harnessThreadID = thread.harnessThreadID ?? thread.id
    const publicID =
      (thread as { publicID?: string }).publicID ??
      this.metadata.publicIdForThread(harnessID, harnessThreadID) ??
      this.metadata.ensureThread(harnessID, harnessThreadID)
    const parentID = thread.parentID
      ? (this.metadata.publicIdForThread(harnessID, thread.parentID) ??
        this.metadata.ensureThread(harnessID, thread.parentID))
      : undefined
    return {
      ...thread,
      id: publicID,
      harnessThreadID,
      ...(parentID ? { parentID } : {}),
    }
  }

  async requestFor(harnessID: string, input: HarnessRequestInput): Promise<Response> {
    if (!this.online) throw new HarnessOfflineError()
    const method = input.method
    this.requests.push({
      harnessID,
      method,
      path: input.path,
      ...(input.search ? { search: input.search } : {}),
    })
    const search = new URLSearchParams(
      input.search?.startsWith('?') ? input.search.slice(1) : input.search
    )
    const messagesMatch = /^\/threads\/([^/]+)\/messages$/.exec(input.path)
    if (messagesMatch && method === 'GET') {
      const threadID = decodeURIComponent(messagesMatch[1]!)
      const type = search.get('type')
      let messages = [...(this.threads.get(threadID) ?? [])]
      if (type) messages = messages.filter((message) => message.type === type)
      if (this.truncated) {
        const latest = messages.length > 0 ? [messages[messages.length - 1]!] : []
        return Response.json({ data: latest, cursor: { previous: null, next: 'more' } })
      }
      return Response.json({
        data: [...messages].reverse(),
        cursor: { previous: null, next: null },
      })
    }
    const contextMatch = /^\/threads\/([^/]+)\/context$/.exec(input.path)
    if (contextMatch && method === 'GET') {
      const threadID = decodeURIComponent(contextMatch[1]!)
      return Response.json(this.threads.get(threadID) ?? [])
    }
    const forkMatch = /^\/threads\/([^/]+)\/fork$/.exec(input.path)
    if (forkMatch && method === 'POST') {
      const parentHarnessID = decodeURIComponent(forkMatch[1]!)
      const body =
        typeof input.body === 'string' ? (JSON.parse(input.body) as { before?: unknown }) : {}
      const before = typeof body.before === 'string' ? body.before : undefined
      const parentMessages = this.threads.get(parentHarnessID) ?? []
      const boundaryIndex =
        before !== undefined ? parentMessages.findIndex((message) => message.id === before) : -1
      let copied =
        before !== undefined && boundaryIndex >= 0
          ? parentMessages.slice(0, boundaryIndex)
          : parentMessages.slice()
      if (this.forkBehavior === 'empty') copied = []
      else if (this.forkBehavior === 'shorter') {
        copied = copied.slice(0, Math.max(0, copied.length - 1))
      }
      const childHarnessID = `fork_${parentHarnessID}_${++this.forkCounter}`
      this.threads.set(
        childHarnessID,
        copied.map((message) => structuredClone(message))
      )
      const now = Date.now()
      return Response.json({
        id: childHarnessID,
        harnessProjectID: 'project-a',
        parentID: parentHarnessID,
        fork: {
          threadID: parentHarnessID,
          boundary: {
            type: 'before',
            messageID: before ?? '',
          },
        },
        cost: 0,
        tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
        time: { created: now, updated: now },
        location: { directory: '/tmp/fake-project' },
      })
    }
    return Response.json({ error: { code: 'not_found', message: 'not found' } }, { status: 404 })
  }
}

function createFixture(options: { history?: boolean } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'clara-history-routes-'))
  const db = openDatabase(join(dir, 'clara.db'))
  db.prepare(
    `INSERT INTO harness_identities (harness_id, kind, first_seen_at, last_seen_at)
     VALUES (?, 'opencode', 1, 1) ON CONFLICT(harness_id) DO NOTHING`
  ).run(HARNESS)
  const settings = new SettingsStore(db)
  if (options.history) settings.setHistoryEnabled(true)
  const spaces = new SpaceStore(db)
  const metadata = new HarnessMetadataStore(db, spaces)
  const fake = new FakeHarness(metadata)
  const events = new FakeEvents()
  const service = new HistoryService({
    backfillOnStart: true,
    db,
    harness: fake.manager,
    settings,
    events,
    dataDir: dir,
    canAccess: () => true,
    log: () => undefined,
  })
  let closed = false
  cleanups.push(async () => {
    if (closed) return
    closed = true
    await service.stop()
    closeDatabase(db)
    rmSync(dir, { recursive: true, force: true })
  })
  const deps: ApiDependencies = {
    harness: fake.manager,
    info: { version: '0.1.0', protocol: 1 },
    startedAt: 1000,
    canAccess: () => true,
    sessionCount: () => 0,
    history: () => service,
    log: () => undefined,
  }
  return {
    api: createApiApp(deps, { token: TOKEN }),
    fake,
    events,
    metadata,
    spaces,
    service,
    settings,
  }
}

function request(path: string, init: RequestInit = {}): Request {
  const headers = new Headers(init.headers)
  if (!headers.has('authorization')) headers.set('authorization', `Bearer ${TOKEN}`)
  return new Request(`http://clara.local${path}`, { ...init, headers })
}

function messagePage(body: unknown): ClaraThreadMessagesResponse {
  return body as ClaraThreadMessagesResponse
}

function logRead(result: HistoryReadResult) {
  if (!result.enabled) throw new Error('expected enabled log read')
  return result
}

describe('history-backed message routes', () => {
  it('serves ready messages from the adapter and context from the log without calling the adapter', async () => {
    const fixture = createFixture({ history: true })
    const publicID = fixture.metadata.ensureThread(HARNESS, 'ses_ready')
    const messages = [user('u1', 1, 'hello'), assistant('a1', 2, 'hi')]
    fixture.fake.setMessages('ses_ready', messages)
    fixture.service.start()
    await fixture.service.flush()
    fixture.fake.requests.length = 0

    const response = await fixture.api.fetch(
      request(`/v1/threads/${encodeURIComponent(publicID)}/messages?order=asc`)
    )
    expect(response.status).toBe(200)
    const body = messagePage(await response.json())
    expect(body.data).toEqual([...messages].reverse())
    expect(body.cursor).toEqual({ previous: null, next: null })
    expect(body.history).toBeUndefined()
    expect(fixture.fake.requests).toHaveLength(1)
    expect(fixture.fake.requests[0]).toMatchObject({
      harnessID: HARNESS,
      method: 'GET',
      path: '/threads/ses_ready/messages',
    })
    expect(new URLSearchParams(fixture.fake.requests[0]!.search).get('order')).toBe('asc')

    const context = await fixture.api.fetch(
      request(`/v1/threads/${encodeURIComponent(publicID)}/context`)
    )
    expect(context.status).toBe(200)
    expect(await context.json()).toEqual(messages)
    expect(fixture.fake.requests).toHaveLength(1)
  })

  it('reports pending history explicitly with no adapter read', async () => {
    const fixture = createFixture({ history: true })
    const publicID = fixture.metadata.ensureThread(HARNESS, 'ses_pending')
    fixture.fake.setMessages('ses_pending', [user('adapter-only', 1)])
    fixture.fake.online = false

    const response = await fixture.api.fetch(
      request(`/v1/threads/${encodeURIComponent(publicID)}/messages`)
    )
    expect(response.status).toBe(200)
    const body = messagePage(await response.json())
    expect(body.data).toEqual([])
    expect(body.cursor).toEqual({ previous: null, next: null })
    expect(body.history).toEqual({ source: 'log', status: 'pending' })
    expect(fixture.fake.requests).toHaveLength(0)

    const context = await fixture.api.fetch(
      request(`/v1/threads/${encodeURIComponent(publicID)}/context`)
    )
    expect(context.status).toBe(200)
    expect(await context.json()).toEqual([])
    expect(fixture.fake.requests).toHaveLength(0)

    const unknown = await fixture.api.fetch(request('/v1/threads/not-known/messages'))
    expect(unknown.status).toBe(404)
    expect(await unknown.json()).toMatchObject({ error: { code: 'thread_unknown' } })
    expect(fixture.fake.requests).toHaveLength(0)
  })

  it.each(['offline', 'missing'] as const)(
    'serves an uncaptured draft as empty when its adapter read is %s',
    async (failure) => {
      const fixture = createFixture({ history: true })
      const publicID = fixture.metadata.ensureThread(HARNESS, 'ses_draft')
      fixture.metadata.setSignals(HARNESS, 'ses_draft', {
        last: 'none',
        awaitingInput: false,
        lastError: false,
        planReply: false,
      })
      if (failure === 'offline') fixture.fake.online = false
      else {
        fixture.fake.requestFor = async () =>
          Response.json({ error: { code: 'not_found', message: 'not found' } }, { status: 404 })
      }
      const read = async () => {
        const response = await fixture.api.fetch(
          request(`/v1/threads/${encodeURIComponent(publicID)}/messages`)
        )
        expect(response.status).toBe(200)
        return messagePage(await response.json())
      }

      const draft = await read()
      expect(draft.data).toEqual([])
      expect(draft.history).toEqual({ source: 'log', status: 'ready' })

      // Once the thread has a message, a missing capture is a real import again.
      fixture.metadata.setSignals(HARNESS, 'ses_draft', {
        last: 'user',
        awaitingInput: false,
        lastError: false,
        planReply: false,
      })
      expect((await read()).history).toEqual({ source: 'log', status: 'pending' })
    }
  )

  it('reports incomplete history with partial or empty log data and no adapter read', async () => {
    const fixture = createFixture({ history: true })
    const partialID = fixture.metadata.ensureThread(HARNESS, 'ses_partial')
    const initial = [user('u1', 1, 'one'), assistant('a1', 2, 'two')]
    fixture.fake.setMessages('ses_partial', initial)
    fixture.service.start()
    await fixture.service.flush()

    fixture.fake.truncated = true
    fixture.fake.setMessages('ses_partial', [...initial, user('u3', 3, 'three')])
    await fixture.service.captureThread(partialID)

    const emptyID = fixture.metadata.ensureThread(HARNESS, 'ses_empty')
    fixture.fake.setMessages('ses_empty', [user('n1', 1, 'never captured')])
    await fixture.service.captureThread(emptyID)
    fixture.fake.requests.length = 0
    fixture.fake.online = false

    const partial = await fixture.api.fetch(
      request(`/v1/threads/${encodeURIComponent(partialID)}/messages?order=asc`)
    )
    expect(partial.status).toBe(200)
    const partialBody = messagePage(await partial.json())
    expect(partialBody.data).toEqual(initial)
    expect(partialBody.history).toMatchObject({
      source: 'log',
      status: 'incomplete',
      gap: 'snapshot_truncated',
    })
    expect(partialBody.history?.lastError).toBeTruthy()

    const empty = await fixture.api.fetch(
      request(`/v1/threads/${encodeURIComponent(emptyID)}/messages`)
    )
    expect(empty.status).toBe(200)
    const emptyBody = messagePage(await empty.json())
    expect(emptyBody.data).toEqual([])
    expect(emptyBody.history).toMatchObject({
      source: 'log',
      status: 'incomplete',
      gap: 'snapshot_truncated',
    })
    expect(emptyBody.history?.lastError).toBeTruthy()
    expect(fixture.fake.requests).toHaveLength(0)
  })

  it('forwards messages and context to the adapter while history is disabled', async () => {
    const fixture = createFixture()
    const publicID = fixture.metadata.ensureThread(HARNESS, 'ses_adapter')
    const messages = [
      user('u1', 1, 'adapter'),
      assistant('a1', 2, 'reply'),
      user('u2', 3, 'newest'),
    ]
    fixture.fake.setMessages('ses_adapter', messages)

    const response = await fixture.api.fetch(
      request(
        `/v1/threads/${encodeURIComponent(publicID)}/messages?order=desc&limit=2&type=user&cursor=offset%3A1`
      )
    )
    expect(response.status).toBe(200)
    const body = messagePage(await response.json())
    expect(body.data).toEqual([messages[2], messages[0]])
    expect(body.history).toBeUndefined()
    expect(fixture.fake.requests).toHaveLength(1)
    const forwarded = fixture.fake.requests[0]!
    expect(forwarded).toMatchObject({
      harnessID: HARNESS,
      method: 'GET',
      path: '/threads/ses_adapter/messages',
    })
    const search = new URLSearchParams(forwarded.search)
    expect(search.get('order')).toBe('desc')
    expect(search.get('limit')).toBe('2')
    expect(search.get('type')).toBe('user')
    expect(search.get('cursor')).toBe('offset:1')

    const context = await fixture.api.fetch(
      request(`/v1/threads/${encodeURIComponent(publicID)}/context`)
    )
    expect(context.status).toBe(200)
    expect(await context.json()).toEqual(messages)
    expect(fixture.fake.requests[1]).toMatchObject({
      harnessID: HARNESS,
      path: '/threads/ses_adapter/context',
    })

    const unknown = await fixture.api.fetch(request('/v1/threads/missing/messages'))
    expect(unknown.status).toBe(404)
    expect(await unknown.json()).toMatchObject({ error: { code: 'thread_unknown' } })
    expect(fixture.fake.requests).toHaveLength(2)
  })

  it('paginates log messages by order, limit, cursor, and type', async () => {
    const fixture = createFixture({ history: true })
    const publicID = fixture.metadata.ensureThread(HARNESS, 'ses_pages')
    const messages = [
      user('u1', 1, 'one'),
      assistant('a1', 2, 'two'),
      user('u2', 3, 'three'),
      assistant('a2', 4, 'four'),
    ]
    fixture.fake.setMessages('ses_pages', messages)
    fixture.service.start()
    await fixture.service.flush()
    fixture.fake.online = false
    fixture.fake.requests.length = 0

    const base = `/v1/threads/${encodeURIComponent(publicID)}/messages`

    const defaultOrder = await fixture.api.fetch(request(base))
    expect(defaultOrder.status).toBe(200)
    expect(messagePage(await defaultOrder.json()).data).toEqual([
      messages[3],
      messages[2],
      messages[1],
      messages[0],
    ])

    const ascFirst = messagePage(
      await (await fixture.api.fetch(request(`${base}?order=asc&limit=2`))).json()
    )
    expect(ascFirst.data).toEqual([messages[0], messages[1]])
    expect(ascFirst.cursor.next).toBeTruthy()
    expect(ascFirst.cursor.previous).toBeNull()
    const ascSecond = messagePage(
      await (
        await fixture.api.fetch(
          request(`${base}?limit=2&cursor=${encodeURIComponent(ascFirst.cursor.next!)}`)
        )
      ).json()
    )
    expect(ascSecond.data).toEqual([messages[2], messages[3]])
    expect(ascSecond.cursor.next).toBeNull()

    const descFirst = messagePage(
      await (await fixture.api.fetch(request(`${base}?order=desc&limit=2`))).json()
    )
    expect(descFirst.data).toEqual([messages[3], messages[2]])
    expect(descFirst.cursor.next).toBeTruthy()
    const descSecond = messagePage(
      await (
        await fixture.api.fetch(
          request(`${base}?limit=2&cursor=${encodeURIComponent(descFirst.cursor.next!)}`)
        )
      ).json()
    )
    expect(descSecond.data).toEqual([messages[1], messages[0]])
    expect(descSecond.cursor.next).toBeNull()

    const userFirst = messagePage(
      await (await fixture.api.fetch(request(`${base}?order=desc&limit=1&type=user`))).json()
    )
    expect(userFirst.data).toEqual([messages[2]])
    expect(userFirst.cursor.next).toBeTruthy()
    const userSecond = messagePage(
      await (
        await fixture.api.fetch(
          request(`${base}?limit=1&cursor=${encodeURIComponent(userFirst.cursor.next!)}`)
        )
      ).json()
    )
    expect(userSecond.data).toEqual([messages[0]])
    expect(userSecond.cursor.next).toBeNull()

    const malformed = await fixture.api.fetch(request(`${base}?cursor=not-a-cursor`))
    expect(malformed.status).toBe(400)
    expect(await malformed.json()).toMatchObject({
      error: { code: 'invalid_request', message: expect.any(String) },
    })

    const mismatched = await fixture.api.fetch(
      request(`${base}?order=asc&cursor=${encodeURIComponent(descFirst.cursor.next!)}`)
    )
    expect(mismatched.status).toBe(400)
    expect(await mismatched.json()).toMatchObject({
      error: { code: 'invalid_request' },
    })
    expect(fixture.fake.requests).toHaveLength(0)
  })

  it('keeps message events flowing into captures and serves the updated log while offline', async () => {
    const fixture = createFixture({ history: true })
    const publicID = fixture.metadata.ensureThread(HARNESS, 'ses_live')
    fixture.fake.setMessages('ses_live', [user('u1', 1, 'first')])
    fixture.service.start()
    await fixture.service.flush()
    fixture.fake.online = false
    fixture.fake.requests.length = 0

    const first = messagePage(
      await (
        await fixture.api.fetch(request(`/v1/threads/${encodeURIComponent(publicID)}/messages`))
      ).json()
    )
    expect(first.data.map((message) => message.id)).toEqual(['u1'])
    fixture.fake.online = true
    fixture.fake.setMessages('ses_live', [user('u1', 1, 'first'), assistant('a1', 2, 'second')])
    fixture.events.emit(HARNESS, event('thread.idle', 'ses_live'))
    await fixture.service.flush()
    fixture.fake.online = false
    fixture.fake.requests.length = 0

    const second = messagePage(
      await (
        await fixture.api.fetch(
          request(`/v1/threads/${encodeURIComponent(publicID)}/messages?order=asc`)
        )
      ).json()
    )
    expect(second.data.map((message) => message.id)).toEqual(['u1', 'a1'])
    expect(second.history).toMatchObject({ source: 'log', status: 'ready' })
    expect(fixture.fake.requests).toHaveLength(0)
  })

  it('lists captured threads from hub data while the adapter is offline', async () => {
    const fixture = createFixture({ history: true })
    const space = fixture.spaces.create({ name: 'Work' })
    const location = fixture.spaces.addProject(space.id, {
      harnessID: HARNESS,
      directory: '/repo/demo',
    })
    const readyID = fixture.metadata.ensureThread(
      HARNESS,
      'ses_ready_list',
      space.id,
      location.projectID
    )
    fixture.metadata.setTitle(HARNESS, 'ses_ready_list', 'Planning notes')
    fixture.fake.setMessages('ses_ready_list', [
      user('u1', 1, 'hello'),
      assistant('a1', 2, 'finished'),
    ])
    fixture.service.start()
    await fixture.service.flush()

    const pendingID = fixture.metadata.ensureThread(HARNESS, 'ses_pending_list')
    fixture.fake.online = false
    fixture.events.emit(HARNESS, event('thread.created', 'ses_pending_list'))
    await fixture.service.flush()
    fixture.fake.requests.length = 0

    const response = await fixture.api.fetch(request('/v1/history/threads'))
    expect(response.status).toBe(200)
    const body = (await response.json()) as {
      data: Array<Record<string, unknown>>
    }
    expect(body.data).toHaveLength(2)
    const ready = body.data.find((entry) => entry.threadID === readyID)
    expect(ready).toMatchObject({
      threadID: readyID,
      title: 'Planning notes',
      spaceID: space.id,
      projectID: location.projectID,
      status: 'ready',
      messageCount: 2,
      latestMessage: { preview: 'finished', author: 'build' },
    })
    expect(typeof ready?.createdAt).toBe('number')
    expect(typeof ready?.updatedAt).toBe('number')
    expect(typeof ready?.lastCaptureAt).toBe('number')
    const pending = body.data.find((entry) => entry.threadID === pendingID)
    expect(pending).toMatchObject({ threadID: pendingID, status: 'pending', messageCount: 0 })
    expect(pending?.latestMessage).toBeUndefined()
    expect(fixture.fake.requests).toHaveLength(0)

    const pendingOnly = await fixture.api.fetch(request('/v1/history/threads?status=pending'))
    expect(pendingOnly.status).toBe(200)
    expect(
      ((await pendingOnly.json()) as { data: Array<{ threadID: string }> }).data.map(
        (entry) => entry.threadID
      )
    ).toEqual([pendingID])

    const bySpace = await fixture.api.fetch(
      request(`/v1/history/threads?space=${encodeURIComponent(space.id)}`)
    )
    expect(
      ((await bySpace.json()) as { data: Array<{ threadID: string }> }).data.map(
        (entry) => entry.threadID
      )
    ).toEqual([readyID])

    const none = await fixture.api.fetch(request('/v1/history/threads?status=incomplete'))
    expect(((await none.json()) as { data: unknown[] }).data).toEqual([])
    expect(fixture.fake.requests).toHaveLength(0)
  })

  it('registers captured history routes in OpenAPI', async () => {
    const fixture = createFixture({ history: true })
    const response = await fixture.api.fetch(request('/openapi.json'))
    expect(response.status).toBe(200)
    const document = (await response.json()) as {
      paths: Record<string, unknown>
      components: { schemas: Record<string, unknown> }
    }
    expect(document.paths['/v1/history/threads']).toBeDefined()
    expect(document.components.schemas.ClaraHistoryThread).toBeDefined()
    expect(document.components.schemas.ClaraHistoryThreadsResponse).toBeDefined()
    expect(document.components.schemas.ClaraThreadMessagesHistory).toBeDefined()
  })

  it('requires authentication for the history listing', async () => {
    const fixture = createFixture({ history: true })
    const response = await fixture.api.fetch(new Request('http://clara.local/v1/history/threads'))
    expect(response.status).toBe(401)
    expect(await response.json()).toMatchObject({ error: { code: 'unauthorized' } })
  })

  it('serves superseded records only with an explicit history view', async () => {
    const fixture = createFixture({ history: true })
    const publicID = fixture.metadata.ensureThread(HARNESS, 'ses_superseded')
    const firstUser = user('m1', 1, 'hello')
    const originalAssistant = assistant('m2', 2, 'first')
    fixture.fake.setMessages('ses_superseded', [firstUser, originalAssistant])
    fixture.service.start()
    await fixture.service.flush()

    const editedAssistant = assistant('m2', 2, 'edited')
    const lastUser = user('m3', 3, 'after')
    fixture.fake.setMessages('ses_superseded', [firstUser, editedAssistant, lastUser])
    await fixture.service.captureThread(publicID)
    fixture.fake.online = false
    fixture.fake.requests.length = 0

    const base = `/v1/threads/${encodeURIComponent(publicID)}/messages`
    const current = messagePage(
      await (await fixture.api.fetch(request(`${base}?order=asc`))).json()
    )
    expect(current.data).toEqual([firstUser, editedAssistant, lastUser])
    expect(current.data.every((message) => !('superseded' in message))).toBe(true)
    expect(current.history).toMatchObject({ source: 'log', status: 'ready' })

    const all = messagePage(
      await (await fixture.api.fetch(request(`${base}?view=all&order=asc`))).json()
    )
    expect(all.data.map((message) => message.id)).toEqual(['m1', 'm2', 'm2', 'm3'])
    expect(all.data.map((message) => message.superseded)).toEqual([false, true, false, false])
    expect(all.history).toMatchObject({ source: 'log', status: 'ready' })

    const firstPage = messagePage(
      await (await fixture.api.fetch(request(`${base}?view=all&order=asc&limit=2`))).json()
    )
    expect(firstPage.data.map((message) => [message.id, message.superseded])).toEqual([
      ['m1', false],
      ['m2', true],
    ])
    expect(firstPage.cursor.next).toBeTruthy()
    const secondPage = messagePage(
      await (
        await fixture.api.fetch(
          request(`${base}?limit=2&cursor=${encodeURIComponent(firstPage.cursor.next!)}`)
        )
      ).json()
    )
    expect(secondPage.data.map((message) => [message.id, message.superseded])).toEqual([
      ['m2', false],
      ['m3', false],
    ])
    expect(secondPage.cursor.next).toBeNull()

    const filtered = messagePage(
      await (await fixture.api.fetch(request(`${base}?view=all&order=asc&type=assistant`))).json()
    )
    expect(filtered.data.map((message) => [message.id, message.superseded])).toEqual([
      ['m2', true],
      ['m2', false],
    ])

    const alias = messagePage(
      await (await fixture.api.fetch(request(`${base}?includeSuperseded=true&order=asc`))).json()
    )
    expect(alias.data).toHaveLength(4)

    const mismatch = await fixture.api.fetch(
      request(`${base}?view=current&cursor=${encodeURIComponent(firstPage.cursor.next!)}`)
    )
    expect(mismatch.status).toBe(400)
    expect(await mismatch.json()).toMatchObject({ error: { code: 'invalid_request' } })

    const unknown = await fixture.api.fetch(request('/v1/threads/not-known/messages?view=all'))
    expect(unknown.status).toBe(404)
    expect(await unknown.json()).toMatchObject({ error: { code: 'thread_unknown' } })
    expect(fixture.fake.requests).toHaveLength(0)
  })

  it('clears saved history for one thread or all threads without deleting identities', async () => {
    const fixture = createFixture({ history: true })
    const firstID = fixture.metadata.ensureThread(HARNESS, 'ses_clear_first')
    const secondID = fixture.metadata.ensureThread(HARNESS, 'ses_clear_second')
    fixture.fake.setMessages('ses_clear_first', [user('c1', 1, 'one')])
    fixture.fake.setMessages('ses_clear_second', [user('c2', 1, 'two')])
    fixture.service.start()
    await fixture.service.flush()
    expect(existsSync(join(fixture.service.logRoot, 'threads', firstID))).toBe(true)

    const one = await fixture.api.fetch(
      request(`/v1/history/threads/${encodeURIComponent(firstID)}`, { method: 'DELETE' })
    )
    expect(one.status).toBe(204)
    expect(existsSync(join(fixture.service.logRoot, 'threads', firstID))).toBe(false)
    expect(fixture.metadata.threadForPublicId(firstID)).toBeDefined()
    expect(existsSync(join(fixture.service.logRoot, 'threads', secondID))).toBe(true)

    const all = await fixture.api.fetch(request('/v1/history', { method: 'DELETE' }))
    expect(all.status).toBe(200)
    expect(await all.json()).toEqual({ cleared: 1 })
    expect(existsSync(join(fixture.service.logRoot, 'threads', secondID))).toBe(false)
    expect(fixture.metadata.threadForPublicId(secondID)).toBeDefined()
  })

  it('backfills a newly created thread that already has copied messages', async () => {
    const fixture = createFixture({ history: true })
    const threadID = fixture.metadata.ensureThread(HARNESS, 'ses_forked')
    fixture.fake.setMessages('ses_forked', [user('f1', 1, 'copied prompt')])
    fixture.service.start()
    fixture.events.emit(HARNESS, event('thread.created', 'ses_forked'))
    await fixture.service.flush()
    fixture.fake.online = false
    fixture.fake.requests.length = 0

    const response = await fixture.api.fetch(
      request(`/v1/threads/${encodeURIComponent(threadID)}/messages`)
    )
    expect(response.status).toBe(200)
    const body = messagePage(await response.json())
    expect(body.history).toMatchObject({ source: 'log', status: 'ready' })
    expect(body.data).toMatchObject([{ id: 'f1', type: 'user' }])
    expect(fixture.fake.requests).toHaveLength(0)
  })

  it('seeds a forked child log before returning and reads it ready from the log', async () => {
    const fixture = createFixture({ history: true })
    const parentID = fixture.metadata.ensureThread(HARNESS, 'ses_fork_parent')
    const messages = [
      user('u1', 1, 'hello'),
      assistant('a1', 2, 'reply'),
      user('u2', 3, 'after boundary'),
    ]
    fixture.fake.setMessages('ses_fork_parent', messages)
    fixture.service.start()
    await fixture.service.flush()
    fixture.fake.requests.length = 0

    const response = await fixture.api.fetch(
      request(`/v1/threads/${encodeURIComponent(parentID)}/fork`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ before: 'u2' }),
      })
    )
    expect(response.status).toBe(200)
    const forked = (await response.json()) as { id: string }
    expect(forked.id).not.toBe(parentID)
    const immediate = logRead(fixture.service.readThread(forked.id))
    expect(immediate).toMatchObject({ source: 'log', status: 'ready' })
    expect(immediate.messages.map((entry) => entry.message)).toEqual(messages.slice(0, 2))

    await fixture.service.flush()
    fixture.fake.online = false
    fixture.fake.requests.length = 0

    const childResponse = await fixture.api.fetch(
      request(`/v1/threads/${encodeURIComponent(forked.id)}/messages?order=asc`)
    )
    expect(childResponse.status).toBe(200)
    const childBody = messagePage(await childResponse.json())
    expect(childBody.data).toEqual(messages.slice(0, 2))
    expect(childBody.history).toMatchObject({ source: 'log', status: 'ready' })
    expect(fixture.fake.requests).toHaveLength(0)

    const parentResponse = await fixture.api.fetch(
      request(`/v1/threads/${encodeURIComponent(parentID)}/messages?order=asc`)
    )
    const parentBody = messagePage(await parentResponse.json())
    expect(parentBody.data).toEqual(messages)
    expect(parentBody.history).toMatchObject({ source: 'log', status: 'ready' })
    expect(fixture.fake.requests).toHaveLength(0)
  })

  it('falls back to queued capture when the fork boundary is missing from the parent log', async () => {
    const fixture = createFixture({ history: true })
    const parentID = fixture.metadata.ensureThread(HARNESS, 'ses_fork_missing_before')
    const messages = [user('u1', 1, 'hello'), assistant('a1', 2, 'reply')]
    fixture.fake.setMessages('ses_fork_missing_before', messages)
    fixture.service.start()
    await fixture.service.flush()
    fixture.fake.requests.length = 0

    const response = await fixture.api.fetch(
      request(`/v1/threads/${encodeURIComponent(parentID)}/fork`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ before: 'missing-message' }),
      })
    )
    expect(response.status).toBe(200)
    const forked = (await response.json()) as { id: string }
    await fixture.service.flush()
    fixture.fake.online = false
    fixture.fake.requests.length = 0

    const childResponse = await fixture.api.fetch(
      request(`/v1/threads/${encodeURIComponent(forked.id)}/messages?order=asc`)
    )
    const childBody = messagePage(await childResponse.json())
    expect(childBody.data).toEqual(messages)
    expect(childBody.history).toMatchObject({ source: 'log', status: 'ready' })
    expect(fixture.fake.requests).toHaveLength(0)
  })

  it('returns the fork when the parent is pending and queues capture fallback', async () => {
    const fixture = createFixture({ history: true })
    const parentID = fixture.metadata.ensureThread(HARNESS, 'ses_fork_pending_parent')
    const messages = [user('u1', 1, 'hello'), assistant('a1', 2, 'reply')]
    fixture.fake.setMessages('ses_fork_pending_parent', messages)
    fixture.service.start()
    await fixture.service.flush()
    expect(await fixture.service.clearThread(parentID)).toBe(true)
    fixture.fake.requests.length = 0

    const response = await fixture.api.fetch(
      request(`/v1/threads/${encodeURIComponent(parentID)}/fork`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({}),
      })
    )
    expect(response.status).toBe(200)
    const forked = (await response.json()) as { id: string }
    await fixture.service.flush()
    fixture.fake.online = false
    fixture.fake.requests.length = 0

    const childResponse = await fixture.api.fetch(
      request(`/v1/threads/${encodeURIComponent(forked.id)}/messages?order=asc`)
    )
    const childBody = messagePage(await childResponse.json())
    expect(childBody.data).toEqual(messages)
    expect(childBody.history).toMatchObject({ source: 'log', status: 'ready' })
    expect(fixture.fake.requests).toHaveLength(0)
  })

  it('returns the fork when seeding throws and still queues capture fallback', async () => {
    const fixture = createFixture({ history: true })
    const parentID = fixture.metadata.ensureThread(HARNESS, 'ses_fork_throw_parent')
    const messages = [user('u1', 1, 'hello'), assistant('a1', 2, 'reply')]
    fixture.fake.setMessages('ses_fork_throw_parent', messages)
    fixture.service.start()
    await fixture.service.flush()
    fixture.fake.requests.length = 0
    fixture.service.seedForkedThread = async () => {
      throw new Error('seed failed')
    }

    const response = await fixture.api.fetch(
      request(`/v1/threads/${encodeURIComponent(parentID)}/fork`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({}),
      })
    )
    expect(response.status).toBe(200)
    const forked = (await response.json()) as { id: string }
    await fixture.service.flush()
    fixture.fake.online = false
    fixture.fake.requests.length = 0

    const childResponse = await fixture.api.fetch(
      request(`/v1/threads/${encodeURIComponent(forked.id)}/messages?order=asc`)
    )
    const childBody = messagePage(await childResponse.json())
    expect(childBody.data).toEqual(messages)
    expect(childBody.history).toMatchObject({ source: 'log', status: 'ready' })
    expect(fixture.fake.requests).toHaveLength(0)
  })

  it('keeps seeded fork messages when the adapter briefly returns an empty copy', async () => {
    const fixture = createFixture({ history: true })
    const parentID = fixture.metadata.ensureThread(HARNESS, 'ses_fork_lag_parent')
    const messages = [user('u1', 1, 'hello'), assistant('a1', 2, 'reply')]
    fixture.fake.setMessages('ses_fork_lag_parent', messages)
    fixture.fake.forkBehavior = 'empty'
    fixture.service.start()
    await fixture.service.flush()
    fixture.fake.requests.length = 0

    const response = await fixture.api.fetch(
      request(`/v1/threads/${encodeURIComponent(parentID)}/fork`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({}),
      })
    )
    expect(response.status).toBe(200)
    const forked = (await response.json()) as { id: string }
    await fixture.service.flush()
    fixture.fake.online = false
    fixture.fake.requests.length = 0

    const childResponse = await fixture.api.fetch(
      request(`/v1/threads/${encodeURIComponent(forked.id)}/messages?order=asc`)
    )
    const childBody = messagePage(await childResponse.json())
    expect(childBody.data).toEqual(messages)
    expect(childBody.history).toMatchObject({ source: 'log', status: 'ready' })
    expect(fixture.fake.requests).toHaveLength(0)
  })
})
