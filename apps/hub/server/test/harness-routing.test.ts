import { describe, expect, it, vi } from 'vitest'
import type { ClaraEvent } from '@clara/api-contract'
import { createApiApp } from '../src/api/app.ts'
import type { ApiDependencies } from '../src/api/context.ts'
import { createEventStream, EVENT_HEARTBEAT_MS } from '../src/api/event-stream.ts'
import type { HarnessEvent, HarnessEventHub } from '../src/harness/events.ts'
import type { HarnessManager } from '../src/harness/manager.ts'
import type { SpaceStore } from '../src/spaces/store.ts'

const connection = (harnessID: string, active: boolean) => ({
  id: `connection-${harnessID}`,
  harnessId: harnessID,
  kind: 'opencode',
  label: harnessID,
  transport: 'local' as const,
  online: true,
  capabilities: {},
  isActive: active,
  credentialConfigured: true,
  createdAt: 1,
  updatedAt: 1,
})

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function createTestApi() {
  const calls: Array<{ harnessID: string; method: string; path: string; search?: string }> = []
  const connections = [connection('harness-a', true), connection('harness-b', false)]
  const listeners = new Set<(frame: HarnessEvent) => void>()
  const publicListeners = new Set<(event: ClaraEvent) => void>()

  const events = {
    subscribe: (listener: (frame: HarnessEvent) => void) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    subscribePublic: (listener: (event: ClaraEvent) => void) => {
      publicListeners.add(listener)
      return () => publicListeners.delete(listener)
    },
    publishPublic: (event: ClaraEvent) => {
      for (const listener of publicListeners) listener(event)
    },
  } as unknown as HarnessEventHub

  const harness = {
    configured: true,
    generation: 1,
    active: connections[0],
    lastError: undefined,
    harnessId: 'harness-a',
    list: () => connections,
    connection: (harnessID: string) => connections.find((item) => item.harnessId === harnessID),
    metadata: {
      ensureThread: (harnessID: string, threadID: string) => `public-${harnessID}-${threadID}`,
    },
    spaces: {
      locationsForDirectory: (directory: string) =>
        directory === '/repo/shared'
          ? [{ harnessID: 'harness-b', projectID: 'p_shared', directory }]
          : [],
    } as unknown as SpaceStore,
    requestFor: async (
      harnessID: string,
      input: { method: string; path: string; search?: string }
    ): Promise<Response> => {
      calls.push({ harnessID, method: input.method, path: input.path, search: input.search })
      if (input.path === '/commands') {
        return json({ location: { directory: '/repo/demo' }, data: [{ name: 'test' }] })
      }
      if (input.path === '/skills') {
        const directory = new URLSearchParams(input.search ?? '').get('directory') ?? '/repo/shared'
        return json({
          location: { directory },
          data: [{ id: 'skill', name: 'test', path: '/skill', content: 'body' }],
        })
      }
      if (input.path === '/git/log') {
        return json([
          {
            hash: 'abc123',
            authorName: 'Ada',
            authorEmail: 'ada@example.com',
            authoredAt: '2026-01-01T00:00:00.000Z',
            subject: 'Ship it',
            body: '',
          },
        ])
      }
      if (input.path === '/vcs/diff') {
        return json({ location: { directory: '/repo/demo' }, data: [] })
      }
      return json({ error: { code: 'not_found', message: 'not found' } }, 404)
    },
  } as unknown as HarnessManager

  const deps: ApiDependencies = {
    harness,
    info: { version: '0.1.0', protocol: 1 },
    startedAt: 1000,
    canAccess: () => true,
    sessionCount: () => 0,
    events: () => events,
    log: () => undefined,
  }
  const publish = (harnessID: string, event: unknown): void => {
    for (const listener of listeners) listener({ harnessID, event: event as ClaraEvent })
  }
  const publishPublic = (event: ClaraEvent): void => {
    for (const listener of publicListeners) listener(event)
  }
  return {
    api: createApiApp(deps, { token: 'secret' }),
    calls,
    publish,
    publishPublic,
    subscribers: () => listeners.size,
  }
}

function request(path: string): Request {
  return new Request(`http://clara.local${path}`, {
    headers: { authorization: 'Bearer secret' },
  })
}

async function nextEvent(
  reader: ReadableStreamDefaultReader<Uint8Array>
): Promise<{ raw: string; event: ClaraEvent }> {
  const decoder = new TextDecoder()
  let buffer = ''
  while (true) {
    const { done, value } = await reader.read()
    if (done) throw new Error('the event stream ended before the next event')
    buffer += decoder.decode(value, { stream: true })
    const boundary = buffer.indexOf('\n\n')
    if (boundary < 0) continue
    const block = buffer.slice(0, boundary)
    buffer = buffer.slice(boundary + 2)
    const data = block
      .split('\n')
      .flatMap((line) => (line.startsWith('data:') ? [line.slice(5).trimStart()] : []))
      .join('\n')
    if (data) return { raw: block, event: JSON.parse(data) as ClaraEvent }
  }
}

describe('harness-scoped routes', () => {
  it('routes catalog requests to an explicit harness and rejects a missing one', async () => {
    const { api, calls } = createTestApi()

    const explicit = await api.fetch(request('/v1/commands?harnessID=harness-b'))
    expect(explicit.status).toBe(200)
    expect(calls.at(-1)).toMatchObject({ harnessID: 'harness-b', path: '/commands' })

    const missing = await api.fetch(request('/v1/commands'))
    expect(missing.status).toBe(409)
    expect((await missing.json()) as { error: { code: string } }).toMatchObject({
      error: { code: 'harness_required' },
    })
  })

  it('resolves skills by directory when exactly one harness matches', async () => {
    const { api, calls } = createTestApi()

    const response = await api.fetch(request('/v1/skills?directory=/repo/shared'))
    expect(response.status).toBe(200)
    expect(calls.at(-1)).toMatchObject({
      harnessID: 'harness-b',
      path: '/skills',
      search: '?directory=%2Frepo%2Fshared',
    })
  })

  it('streams hub-wide public events without naming a harness', async () => {
    const { api, publish, publishPublic, subscribers } = createTestApi()

    const response = await api.fetch(request('/v1/events'))
    expect(response.status).toBe(200)
    expect(await response.headers.get('content-type')).toContain('text/event-stream')
    expect(subscribers()).toBe(0)

    publish('harness-a', { type: 'thread.idle', data: { threadID: 'thread-a' } })
    const publicEvent: ClaraEvent = {
      id: 'hub_1',
      created: 1,
      type: 'thread.deleted',
      data: { threadID: 'public-harness-a-deleted' },
    }
    publishPublic(publicEvent)

    const reader = response.body!.getReader()
    const { event } = await nextEvent(reader)
    expect(event).toEqual(publicEvent)
    await reader.cancel()
  })

  it('streams hub events for the requested harness without opening an adapter stream', async () => {
    const { api, calls, publish, subscribers } = createTestApi()

    const response = await api.fetch(request('/v1/events?harnessID=harness-b'))
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('text/event-stream')
    expect(subscribers()).toBe(1)

    publish('harness-a', { type: 'thread.idle', data: { threadID: 'thread-a' } })
    publish('harness-b', { type: 'thread.idle', data: { threadID: 'thread-b' } })

    const reader = response.body!.getReader()
    const { event } = await nextEvent(reader)
    expect(event).toMatchObject({
      type: 'thread.idle',
      data: {
        threadID: 'public-harness-b-thread-b',
        harnessThreadID: 'thread-b',
      },
    })

    await reader.cancel()
    expect(subscribers()).toBe(0)
    expect(calls.filter((call) => call.path === '/events')).toHaveLength(0)
  })

  it('rewrites thread IDs on text deltas to public IDs', async () => {
    const { api, publish } = createTestApi()

    const response = await api.fetch(request('/v1/events?harnessID=harness-b'))
    const reader = response.body!.getReader()
    publish('harness-b', {
      type: 'thread.text.delta',
      data: {
        threadID: 'thread-b',
        assistantMessageID: 'message-1',
        ordinal: 0,
        delta: 'hello',
      },
    })

    const { event } = await nextEvent(reader)
    expect(event.data).toMatchObject({
      threadID: 'public-harness-b-thread-b',
      harnessThreadID: 'thread-b',
      delta: 'hello',
    })
    await reader.cancel()
  })

  it('rewrites a created thread parent ID to a public ID', async () => {
    const { api, publish } = createTestApi()

    const response = await api.fetch(request('/v1/events?harnessID=harness-b'))
    const reader = response.body!.getReader()
    publish('harness-b', {
      type: 'thread.created',
      data: {
        threadID: 'child',
        parentID: 'parent',
        harnessProjectID: 'project-1',
        location: { directory: '/repo/demo' },
        slug: 'child',
        version: '1',
      },
    })

    const { event } = await nextEvent(reader)
    expect(event.data).toMatchObject({
      threadID: 'public-harness-b-child',
      parentID: 'public-harness-b-parent',
      harnessThreadID: 'child',
    })
    await reader.cancel()
  })

  it('rewrites nested form and inbox thread IDs', async () => {
    const { api, publish } = createTestApi()

    const response = await api.fetch(request('/v1/events?harnessID=harness-b'))
    const reader = response.body!.getReader()

    publish('harness-b', {
      type: 'form.created',
      data: {
        form: { id: 'form-1', threadID: 'thread-b', title: 'Pick one', fields: [] },
      },
    })
    const form = await nextEvent(reader)
    expect(form.event.data).toMatchObject({
      harnessThreadID: 'thread-b',
      form: { threadID: 'public-harness-b-thread-b' },
    })

    publish('harness-b', {
      type: 'thread.inbox.delivered',
      data: {
        threadID: 'thread-b',
        inboxID: 'inbox-1',
        item: {
          id: 'item-1',
          threadID: 'thread-b',
          delivery: 'queue',
          time: { created: 1 },
          type: 'user',
          payload: { text: 'hi' },
        },
      },
    })
    const delivered = await nextEvent(reader)
    expect(delivered.event.data).toMatchObject({
      threadID: 'public-harness-b-thread-b',
      item: { threadID: 'public-harness-b-thread-b' },
    })

    await reader.cancel()
  })

  it('routes git history by explicit harness before directory', async () => {
    const { api, calls } = createTestApi()

    const response = await api.fetch(
      request('/v1/git/log?directory=/repo/shared&base=abc1234&harnessID=harness-a')
    )
    expect(response.status).toBe(200)
    expect(((await response.json()) as Array<{ hash: string }>)[0]?.hash).toBe('abc123')
    expect(calls.at(-1)).toMatchObject({ harnessID: 'harness-a', path: '/git/log' })
    expect(calls.at(-1)?.search).toContain('base=abc1234')
    expect(calls.at(-1)?.search).not.toContain('harnessID')
  })

  it('forwards branch diffs as GET with context 0', async () => {
    const { api, calls } = createTestApi()

    const response = await api.fetch(
      request(
        '/v1/vcs/diff?directory=/repo/demo&harnessID=harness-a&mode=branch&base=main&context=0'
      )
    )
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ location: { directory: '/repo/demo' }, data: [] })
    const call = calls.at(-1)
    expect(call).toMatchObject({ method: 'GET', path: '/vcs/diff' })
    const search = new URLSearchParams(call?.search ?? '')
    expect(search.get('directory')).toBe('/repo/demo')
    expect(search.get('mode')).toBe('branch')
    expect(search.get('base')).toBe('main')
    expect(search.get('context')).toBe('0')
  })

  it('returns an invalid_query error for malformed git log queries', async () => {
    const { api, calls } = createTestApi()

    const response = await api.fetch(request('/v1/git/log?directory=/repo/demo&base=not-a-hash'))
    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({
      error: { code: 'invalid_query', message: expect.any(String) },
    })
    expect(calls).toHaveLength(0)
  })

  it('rejects an invalid diff context with invalid_query', async () => {
    const { api } = createTestApi()

    const response = await api.fetch(
      request('/v1/vcs/diff?directory=/repo/demo&harnessID=harness-a&mode=branch&context=-1')
    )
    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({
      error: { code: 'invalid_query', message: expect.any(String) },
    })
  })
})

describe('event stream', () => {
  it('writes a heartbeat comment every 15 seconds', async () => {
    vi.useFakeTimers()
    try {
      const stream = createEventStream()
      const reader = stream.response.body!.getReader()

      await vi.advanceTimersByTimeAsync(EVENT_HEARTBEAT_MS)
      const { value } = await reader.read()
      expect(new TextDecoder().decode(value)).toContain(': heartbeat')
      await reader.cancel()
    } finally {
      vi.useRealTimers()
    }
  })

  it('emits an event without waiting for a heartbeat', async () => {
    const stream = createEventStream()
    const reader = stream.response.body!.getReader()

    stream.send({ type: 'thread.idle', data: { threadID: 'public' } } as ClaraEvent)
    const { value } = await reader.read()
    const chunk = new TextDecoder().decode(value)
    expect(chunk).toContain('data:')
    expect(chunk).not.toContain(': heartbeat')
    await reader.cancel()
  })

  it('disconnects a client whose queue is full', () => {
    let closed = 0
    const stream = createEventStream({ maxQueued: 1, onClose: () => (closed += 1) })
    const event = { type: 'thread.idle', data: { threadID: 'public' } } as ClaraEvent

    stream.send(event)
    stream.send(event)

    expect(closed).toBe(1)
  })
})
