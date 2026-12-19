import { describe, expect, it } from 'vitest'
import type { ClaraThread } from '@clara/api-contract'
import { createApiApp } from '../src/api/app.ts'
import type { ApiDependencies } from '../src/api/context.ts'
import type { HarnessManager } from '../src/harness/manager.ts'
import type { HarnessConnection, HarnessRequestInput } from '../src/harness/types.ts'

type RecordedRequest = {
  harnessID: string
  method: string
  path: string
  search: URLSearchParams
  body?: unknown
}

type Fixture = {
  harness: HarnessManager
  requests: RecordedRequest[]
  /** Register a harness thread and return its public ID. */
  ensure: (harnessID: string, threadID: string) => string
  publicIDFor: (harnessID: string, threadID: string) => string | undefined
}

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function thread(id: string): ClaraThread {
  return {
    id,
    harnessProjectID: 'project-a',
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 2 },
    location: { directory: '/repo/demo' },
  }
}

function connection(harnessID: string): HarnessConnection {
  return {
    id: `connection-${harnessID}`,
    harnessId: harnessID,
    kind: 'opencode',
    label: `Harness ${harnessID}`,
    transport: 'local',
    online: true,
    capabilities: {},
    credentialConfigured: true,
    createdAt: 1,
    updatedAt: 1,
  }
}

function fixture(): Fixture {
  const requests: RecordedRequest[] = []
  const connections = [connection('harness-a'), connection('harness-b')]
  const byPublic = new Map<string, { harnessID: string; threadID: string }>()
  const byThread = new Map<string, string>()
  let sequence = 0

  const ensure = (harnessID: string, threadID: string): string => {
    const key = `${harnessID}:${threadID}`
    const existing = byThread.get(key)
    if (existing) return existing
    const publicID = `public-thread-${(sequence += 1)}`
    byThread.set(key, publicID)
    byPublic.set(publicID, { harnessID, threadID })
    return publicID
  }

  const active: Record<string, Record<string, { type: 'running' }>> = {
    'harness-a': { ses_shared: { type: 'running' } },
    'harness-b': { ses_shared: { type: 'running' } },
  }

  const harness = {
    configured: true,
    generation: 1,
    lastError: undefined,
    list: () => connections,
    connection: (harnessID: string) => connections.find((item) => item.harnessId === harnessID),
    metadata: {
      ensureThread: ensure,
      publicIdForThread: (harnessID: string, threadID: string) =>
        byThread.get(`${harnessID}:${threadID}`),
      threadForPublicId: (publicID: string) => byPublic.get(publicID),
      signals: () => undefined,
      setSignals: () => undefined,
    },
    overlayThread: (harnessID: string, item: ClaraThread): ClaraThread => ({
      ...item,
      harnessID,
    }),
    publicThread: (harnessID: string, item: ClaraThread): ClaraThread => {
      const harnessThreadID = item.harnessThreadID ?? item.id
      return {
        ...item,
        id: ensure(harnessID, harnessThreadID),
        harnessThreadID,
      }
    },
    spaces: {},
    requestFor: async (harnessID: string, input: HarnessRequestInput): Promise<Response> => {
      const search = new URLSearchParams(input.search ?? '')
      requests.push({
        harnessID,
        method: input.method,
        path: input.path,
        search,
        ...(input.body === undefined ? {} : { body: JSON.parse(input.body) as unknown }),
      })
      if (input.path === '/threads/active') {
        return json({ data: active[harnessID] ?? {} })
      }
      if (input.path === '/threads' && input.method === 'GET') {
        return json({
          data: search.has('parentID') ? [thread('ses_child')] : [],
          cursor: { previous: null, next: null },
        })
      }
      if (input.path === '/threads' && input.method === 'POST') {
        return json({ data: thread('ses_new') })
      }
      const messages = /^\/threads\/([^/]+)\/messages$/.exec(input.path)
      if (messages && input.method === 'GET') {
        return json({ data: [], cursor: { previous: null, next: null } })
      }
      const detail = /^\/threads\/([^/]+)$/.exec(input.path)
      if (detail && input.method === 'GET') {
        return json({ data: thread(decodeURIComponent(detail[1]!)) })
      }
      return json({ error: { code: 'not_found', message: 'not found' } }, 404)
    },
  } as unknown as HarnessManager

  return {
    harness,
    requests,
    ensure,
    publicIDFor: (harnessID, threadID) => byThread.get(`${harnessID}:${threadID}`),
  }
}

function createTestApi(harness: HarnessManager) {
  const deps: ApiDependencies = {
    harness,
    info: { version: '0.1.0', protocol: 1 },
    startedAt: 1000,
    canAccess: () => true,
    sessionCount: () => 0,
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

function post(path: string, body: unknown): Request {
  return request(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

describe('public thread IDs on thread routes', () => {
  it('forwards the harness thread ID for messages and returns a public thread', async () => {
    const fake = fixture()
    const publicID = fake.ensure('harness-a', 'ses_1')
    const api = createTestApi(fake.harness)

    const messages = await api.fetch(
      request(`/v1/threads/${encodeURIComponent(publicID)}/messages`)
    )
    expect(messages.status).toBe(200)
    expect(fake.requests[0]).toMatchObject({
      harnessID: 'harness-a',
      method: 'GET',
      path: '/threads/ses_1/messages',
    })
    expect(fake.requests[0]?.path).not.toContain(publicID)

    const detail = await api.fetch(request(`/v1/threads/${encodeURIComponent(publicID)}`))
    expect(detail.status).toBe(200)
    const body = (await detail.json()) as ClaraThread
    expect(body.id).toBe(publicID)
    expect(body.harnessThreadID).toBe('ses_1')
    expect(fake.requests[1]).toMatchObject({ harnessID: 'harness-a', path: '/threads/ses_1' })
  })

  it('strips a client-supplied public id before creating the thread', async () => {
    const fake = fixture()
    const api = createTestApi(fake.harness)

    const response = await api.fetch(
      post('/v1/threads', { harnessID: 'harness-a', id: 'client-public-id', title: 'New' })
    )
    expect(response.status).toBe(200)
    expect(fake.requests[0]?.body).toEqual({ title: 'New' })

    const body = (await response.json()) as ClaraThread
    expect(body.id).toBe(fake.publicIDFor('harness-a', 'ses_new'))
    expect(body.id).not.toBe('client-public-id')
    expect(body.harnessThreadID).toBe('ses_new')
  })

  it('keys the active map by public ID so equal native IDs do not collide', async () => {
    const fake = fixture()
    const api = createTestApi(fake.harness)

    const response = await api.fetch(request('/v1/threads/active'))
    expect(response.status).toBe(200)
    const body = (await response.json()) as Record<string, { type: 'running' }>
    const harnessA = fake.publicIDFor('harness-a', 'ses_shared')!
    const harnessB = fake.publicIDFor('harness-b', 'ses_shared')!
    expect(harnessA).not.toBe(harnessB)
    expect(body).toEqual({
      [harnessA]: { type: 'running' },
      [harnessB]: { type: 'running' },
    })

    const single = await api.fetch(request('/v1/threads/active?harnessID=harness-b'))
    expect(single.status).toBe(200)
    expect(await single.json()).toEqual({ [harnessB]: { type: 'running' } })
  })

  it('translates a parentID filter and create parent to the harness thread ID', async () => {
    const fake = fixture()
    const parentID = fake.ensure('harness-a', 'ses_parent')
    const api = createTestApi(fake.harness)

    const listed = await api.fetch(request(`/v1/threads?parentID=${encodeURIComponent(parentID)}`))
    expect(listed.status).toBe(200)
    expect(fake.requests[0]?.harnessID).toBe('harness-a')
    expect(fake.requests[0]?.search.get('parentID')).toBe('ses_parent')
    expect(fake.requests[0]?.search.get('parentID')).not.toBe(parentID)
    const page = (await listed.json()) as { data: ClaraThread[] }
    expect(page.data[0]?.id).toBe(fake.publicIDFor('harness-a', 'ses_child'))
    expect(page.data[0]?.harnessThreadID).toBe('ses_child')

    const created = await api.fetch(
      post('/v1/threads', { harnessID: 'harness-a', parentID, title: 'Child' })
    )
    expect(created.status).toBe(200)
    expect(fake.requests.at(-1)?.body).toEqual({ title: 'Child', parentID: 'ses_parent' })
  })

  it('returns thread_unknown for an ID the hub has never recorded', async () => {
    const fake = fixture()
    const api = createTestApi(fake.harness)

    const response = await api.fetch(request('/v1/threads/not-a-thread'))
    expect(response.status).toBe(404)
    const body = (await response.json()) as { error: { code: string; message: string } }
    expect(body.error.code).toBe('thread_unknown')
    expect(body.error.message).toContain('not known')
    expect(fake.requests).toEqual([])
  })
})
