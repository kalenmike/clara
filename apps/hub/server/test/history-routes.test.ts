import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type {
  ClaraEvent,
  ClaraThreadMessage,
  ClaraThreadMessagesResponse,
} from '@clara/api-contract'
import { createApiApp } from '../src/api/app.ts'
import type { ApiDependencies } from '../src/api/context.ts'
import type { HarnessEvent } from '../src/harness/events.ts'
import { HarnessMetadataStore } from '../src/harness/metadata.ts'
import type { HarnessManager } from '../src/harness/manager.ts'
import type { HarnessConnection, HarnessRequestInput } from '../src/harness/types.ts'
import { HistoryService, type HistoryEventSource } from '../src/history/service.ts'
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

  async requestFor(harnessID: string, input: HarnessRequestInput): Promise<Response> {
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
  const metadata = new HarnessMetadataStore(db, new SpaceStore(db))
  const fake = new FakeHarness(metadata)
  const events = new FakeEvents()
  const service = new HistoryService({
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

describe('history-backed message routes', () => {
  it('serves ready messages and context from the log without calling the adapter', async () => {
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
    expect(body.data).toEqual(messages)
    expect(body.cursor).toEqual({ previous: null, next: null })
    expect(body.history).toMatchObject({ source: 'log', status: 'ready' })
    expect(body.history?.gap).toBeUndefined()
    expect(body.history?.lastError).toBeUndefined()
    expect(fixture.fake.requests).toHaveLength(0)

    const context = await fixture.api.fetch(
      request(`/v1/threads/${encodeURIComponent(publicID)}/context`)
    )
    expect(context.status).toBe(200)
    expect(await context.json()).toEqual(messages)
    expect(fixture.fake.requests).toHaveLength(0)
  })

  it('reports pending history explicitly with no adapter read', async () => {
    const fixture = createFixture({ history: true })
    const publicID = fixture.metadata.ensureThread(HARNESS, 'ses_pending')
    fixture.fake.setMessages('ses_pending', [user('adapter-only', 1)])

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

  it('keeps message events flowing into captures while reads stay log-only', async () => {
    const fixture = createFixture({ history: true })
    const publicID = fixture.metadata.ensureThread(HARNESS, 'ses_live')
    fixture.fake.setMessages('ses_live', [user('u1', 1, 'first')])
    fixture.service.start()
    await fixture.service.flush()
    fixture.fake.requests.length = 0

    const first = messagePage(
      await (
        await fixture.api.fetch(request(`/v1/threads/${encodeURIComponent(publicID)}/messages`))
      ).json()
    )
    expect(first.data.map((message) => message.id)).toEqual(['u1'])
    fixture.fake.setMessages('ses_live', [user('u1', 1, 'first'), assistant('a1', 2, 'second')])
    fixture.events.emit(HARNESS, event('thread.idle', 'ses_live'))
    await fixture.service.flush()
    fixture.fake.requests.length = 0

    const second = messagePage(
      await (
        await fixture.api.fetch(
          request(`/v1/threads/${encodeURIComponent(publicID)}/messages?order=asc`)
        )
      ).json()
    )
    expect(second.data.map((message) => message.id)).toEqual(['u1', 'a1'])
    expect(fixture.fake.requests).toHaveLength(0)
  })
})
