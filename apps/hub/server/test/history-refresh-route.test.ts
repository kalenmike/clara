import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { ClaraThreadMessage, ClaraThreadMessagesResponse } from '@clara/api-contract'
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

class FakeEvents implements HistoryEventSource {
  subscribe(listener: (frame: HarnessEvent) => void): () => void {
    void listener
    return () => undefined
  }
}

class FakeHarness {
  online = true
  requests: Array<{ harnessID: string; method: string; path: string; search?: string }> = []
  private readonly threads = new Map<string, ClaraThreadMessage[]>()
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

  subscribe(): () => void {
    return () => undefined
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
    const messagesMatch = /^\/threads\/([^/]+)\/messages$/.exec(input.path)
    if (messagesMatch && method === 'GET') {
      const threadID = decodeURIComponent(messagesMatch[1]!)
      return Response.json({
        data: [...(this.threads.get(threadID) ?? [])].reverse(),
        cursor: { previous: null, next: null },
      })
    }
    return Response.json({ error: { code: 'not_found', message: 'not found' } }, { status: 404 })
  }
}

function createFixture(options: { history?: boolean; historyAvailable?: boolean } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'clara-history-refresh-route-'))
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
  const service = new HistoryService({
    backfillOnStart: true,
    db,
    harness: fake.manager,
    settings,
    events: new FakeEvents(),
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
    ...(options.historyAvailable === false ? {} : { history: () => service }),
    log: () => undefined,
  }
  return {
    api: createApiApp(deps, { token: TOKEN }),
    fake,
    metadata,
    service,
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

describe('history capture refresh route', () => {
  it('captures a pending thread on demand so the next log read is complete', async () => {
    const fixture = createFixture({ history: true })
    fixture.service.start()
    const publicID = fixture.metadata.ensureThread(HARNESS, 'ses_refresh')
    const messages = [user('u1', 1, 'hello'), assistant('a1', 2, 'hi')]
    fixture.fake.setMessages('ses_refresh', messages)

    const before = await fixture.api.fetch(
      request(`/v1/threads/${encodeURIComponent(publicID)}/messages?order=asc`)
    )
    expect(before.status).toBe(200)
    const beforeBody = messagePage(await before.json())
    expect(beforeBody.data).toEqual([...messages].reverse())
    expect(beforeBody.history).toBeUndefined()
    expect(fixture.fake.requests).toHaveLength(1)
    expect(fixture.fake.requests[0]).toMatchObject({
      harnessID: HARNESS,
      method: 'GET',
      path: '/threads/ses_refresh/messages',
    })

    fixture.fake.online = false
    const pending = await fixture.api.fetch(
      request(`/v1/threads/${encodeURIComponent(publicID)}/messages?order=asc`)
    )
    expect(pending.status).toBe(200)
    const pendingBody = messagePage(await pending.json())
    expect(pendingBody.data).toEqual([])
    expect(pendingBody.history).toEqual({ source: 'log', status: 'pending' })
    expect(fixture.fake.requests).toHaveLength(1)

    fixture.fake.online = true
    fixture.fake.requests.length = 0
    const capture = await fixture.api.fetch(
      request(`/v1/history/threads/${encodeURIComponent(publicID)}/capture`, { method: 'POST' })
    )
    expect(capture.status).toBe(204)
    expect(await capture.text()).toBe('')
    expect(fixture.fake.requests).toHaveLength(1)
    expect(fixture.fake.requests[0]).toMatchObject({
      harnessID: HARNESS,
      method: 'GET',
      path: '/threads/ses_refresh/messages',
    })

    fixture.fake.online = false
    const after = await fixture.api.fetch(
      request(`/v1/threads/${encodeURIComponent(publicID)}/messages?order=asc`)
    )
    expect(after.status).toBe(200)
    const afterBody = messagePage(await after.json())
    expect(afterBody.data).toEqual(messages)
    expect(afterBody.history).toMatchObject({ source: 'log', status: 'ready' })
    expect(fixture.fake.requests).toHaveLength(1)
  })

  it('returns 204 without contacting an adapter for unknown or disabled history', async () => {
    const fixture = createFixture({ history: true })
    fixture.service.start()

    const unknown = await fixture.api.fetch(
      request('/v1/history/threads/not-known/capture', { method: 'POST' })
    )
    expect(unknown.status).toBe(204)
    expect(fixture.fake.requests).toHaveLength(0)

    const disabled = createFixture()
    disabled.service.start()
    const publicID = disabled.metadata.ensureThread(HARNESS, 'ses_disabled')
    disabled.fake.setMessages('ses_disabled', [user('u1', 1)])
    const response = await disabled.api.fetch(
      request(`/v1/history/threads/${encodeURIComponent(publicID)}/capture`, { method: 'POST' })
    )
    expect(response.status).toBe(204)
    expect(disabled.fake.requests).toHaveLength(0)
  })

  it('requires authentication and reports unavailable history', async () => {
    const fixture = createFixture({ history: true, historyAvailable: false })
    const unauthenticated = await fixture.api.fetch(
      new Request('http://clara.local/v1/history/threads/thread-1/capture', { method: 'POST' })
    )
    expect(unauthenticated.status).toBe(401)
    expect(await unauthenticated.json()).toMatchObject({ error: { code: 'unauthorized' } })

    const unavailable = await fixture.api.fetch(
      request('/v1/history/threads/thread-1/capture', { method: 'POST' })
    )
    expect(unavailable.status).toBe(503)
    expect(await unavailable.json()).toMatchObject({ error: { code: 'history_unavailable' } })
  })

  it('registers the capture route in OpenAPI', async () => {
    const fixture = createFixture({ history: true })
    const response = await fixture.api.fetch(request('/openapi.json'))
    expect(response.status).toBe(200)
    const document = (await response.json()) as { paths: Record<string, unknown> }
    expect(document.paths['/v1/history/threads/{threadID}/capture']).toBeDefined()
  })
})
