import { describe, expect, it, vi } from 'vitest'
import type { ClaraPermissionRequest, ClaraThread } from '@clara/api-contract'
import { createApiApp } from '../src/api/app.ts'
import type { ApiDependencies } from '../src/api/context.ts'
import { decodeMergedThreadCursor } from '../src/api/thread-pages.ts'
import { HarnessEventHub, type HarnessEvent } from '../src/harness/events.ts'
import type { HarnessManager } from '../src/harness/manager.ts'
import {
  HarnessOfflineError,
  type HarnessConnection,
  type HarnessRequestInput,
} from '../src/harness/types.ts'
import { archiveThreads, finishThreadArchive } from '../src/threads/archive.ts'
import type { SpaceStore, ProjectLocationState } from '../src/spaces/store.ts'

type LinkRow = {
  harness_id: string
  harness_project_id: string
  space_id: string
  project_id: string | null
  location_id: string | null
  last_seen_at: number
}

type RecordedRequest = {
  harnessID: string
  method: string
  path: string
  search: URLSearchParams
  body?: unknown
}

type MetadataCalls = {
  archived: Array<[string, string, boolean]>
  snoozed: Array<[string, string, boolean]>
  viewed: Array<[string, string, number | undefined]>
  unread: Array<[string, string, boolean]>
  titles: Array<[string, string, string | undefined]>
}

type FixtureOptions = {
  active?: string
  connections?: string[]
  offline?: string[]
  links?: Record<string, Array<[harnessID: string, harnessProjectID: string]>>
  threads?: Record<string, ClaraThread[]>
  children?: Record<string, ClaraThread[]>
  permissions?: Record<string, ClaraPermissionRequest[]>
  failingChildren?: string[]
  /** Status a harness answers when one thread is patched. */
  patchStatus?: Record<string, number>
  failing?: Array<[harnessID: string, harnessProjectID: string]>
  workspaces?: Array<{ harnessID: string; directory: string }>
}

type Fixture = {
  harness: HarnessManager
  requests: RecordedRequest[]
  metadata: MetadataCalls
}

/** Deterministic stand-in for the hub's public thread ID. */
function publicThreadID(harnessID: string, threadID: string): string {
  return `public:${harnessID}:${threadID}`
}

function publicTarget(publicID: string): { harnessID: string; threadID: string } | undefined {
  const match = /^public:([^:]+):(.+)$/.exec(publicID)
  return match ? { harnessID: match[1]!, threadID: match[2]! } : undefined
}

function threadPath(harnessID: string, threadID: string): string {
  return encodeURIComponent(publicThreadID(harnessID, threadID))
}

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function thread(id: string, projectID: string, updated: number): ClaraThread {
  return {
    id,
    harnessProjectID: projectID,
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated },
    location: { directory: '/repo/demo' },
  }
}

function child(
  id: string,
  parentID: string,
  projectID: string,
  updated: number,
  fork = false
): ClaraThread {
  return {
    ...thread(id, projectID, updated),
    parentID,
    ...(fork
      ? { fork: { threadID: parentID, boundary: { type: 'through' as const, messageID: 'm1' } } }
      : {}),
  }
}

function fixture(options: FixtureOptions = {}): Fixture {
  const activeID = options.active ?? 'harness-a'
  const ids = options.connections ?? ['harness-a', 'harness-b']
  const offline = new Set(options.offline ?? [])
  const requests: RecordedRequest[] = []
  const metadata: MetadataCalls = { archived: [], snoozed: [], viewed: [], unread: [], titles: [] }
  const links = options.links ?? {}
  const threads = options.threads ?? {}
  const children = options.children ?? {}
  const permissions = options.permissions ?? {}
  const failingChildren = new Set(options.failingChildren ?? [])
  const failing = new Set(
    (options.failing ?? []).map(([harnessID, projectID]) => `${harnessID}:${projectID}`)
  )
  const workspaces = options.workspaces ?? []

  const connections: HarnessConnection[] = ids.map((harnessID) => ({
    id: `connection-${harnessID}`,
    harnessId: harnessID,
    kind: 'opencode',
    label: `Harness ${harnessID}`,
    transport: 'local',
    online: !offline.has(harnessID),
    capabilities: {},
    isActive: harnessID === activeID,
    credentialConfigured: true,
    createdAt: 1,
    updatedAt: 1,
  }))
  const active = connections.find((connection) => connection.harnessId === activeID)

  const threadHarness = new Map<string, string>()
  for (const [key, items] of Object.entries(threads)) {
    const harnessID = key.split(':')[0] ?? ''
    for (const item of items) threadHarness.set(item.id, harnessID)
  }

  const projectStore = {
    list: () => [],
    get: () => undefined,
    linksForSpace: (spaceID: string): LinkRow[] =>
      (links[spaceID === 's_demo' ? 'p_demo' : spaceID] ?? []).map(
        ([harnessID, harnessProjectID], index) => ({
          harness_id: harnessID,
          harness_project_id: harnessProjectID,
          space_id: 's_demo',
          project_id: 'p_demo',
          location_id: `location-${harnessID}-${index}`,
          last_seen_at: 1,
        })
      ),
    locationsForDirectory: (directory: string): ProjectLocationState[] =>
      workspaces
        .filter((workspace) => workspace.directory === directory)
        .map((workspace, index) => ({
          id: `location-${workspace.harnessID}-${index}`,
          projectID: 'p_demo',
          harnessID: workspace.harnessID,
          directory: workspace.directory,
          canonical: workspace.directory,
          createdAt: 1,
          updatedAt: 1,
        })),
  } as unknown as SpaceStore

  const findThread = (harnessID: string, threadID: string): ClaraThread | undefined => {
    for (const [key, items] of Object.entries(threads)) {
      if (!key.startsWith(`${harnessID}:`)) continue
      const found = items.find((item) => item.id === threadID)
      if (found) return found
    }
    return undefined
  }

  const harness = {
    configured: true,
    generation: 1,
    active,
    lastError: undefined,
    harnessId: active?.harnessId,
    list: () => connections,
    connection: (harnessID: string) =>
      connections.find((connection) => connection.harnessId === harnessID),
    spaces: projectStore,
    metadata: {
      harnessIdForThread: (threadID: string) => threadHarness.get(threadID),
      ensureThread: (harnessID: string, threadID: string) => publicThreadID(harnessID, threadID),
      publicIdForThread: (harnessID: string, threadID: string) =>
        publicThreadID(harnessID, threadID),
      threadForPublicId: (publicID: string) => publicTarget(publicID),
      signals: () => undefined,
      setSignals: () => undefined,
      setArchived: (harnessID: string, threadID: string, archived: boolean) =>
        metadata.archived.push([harnessID, threadID, archived]),
      thread: (harnessID: string, threadID: string) => {
        const last = metadata.archived.findLast(
          (call) => call[0] === harnessID && call[1] === threadID
        )
        return { metadata: {}, ...(last?.[2] ? { archivedAt: 1 } : {}) }
      },
      setSnoozed: (harnessID: string, threadID: string, snoozed: boolean) =>
        metadata.snoozed.push([harnessID, threadID, snoozed]),
      setViewed: (harnessID: string, threadID: string, idle?: number) =>
        metadata.viewed.push([harnessID, threadID, idle]),
      setUnread: (harnessID: string, threadID: string, unread: boolean) =>
        metadata.unread.push([harnessID, threadID, unread]),
      setTitle: (harnessID: string, threadID: string, title: string | undefined) =>
        metadata.titles.push([harnessID, threadID, title]),
    },
    overlayThread: (harnessID: string, item: ClaraThread): ClaraThread => ({
      ...item,
      harnessID,
    }),
    publicThread: (harnessID: string, item: ClaraThread): ClaraThread => ({
      ...item,
      id: publicThreadID(harnessID, item.harnessThreadID ?? item.id),
      harnessThreadID: item.harnessThreadID ?? item.id,
    }),
    overlayThreadList: (value: { data: ClaraThread[]; cursor: unknown }) => value,
    requestFor: async (harnessID: string, input: HarnessRequestInput): Promise<Response> => {
      const search = new URLSearchParams(input.search ?? '')
      requests.push({
        harnessID,
        method: input.method,
        path: input.path,
        search,
        ...(input.body === undefined ? {} : { body: JSON.parse(input.body) as unknown }),
      })
      const connection = connections.find((item) => item.harnessId === harnessID)
      if (!connection?.online) throw new HarnessOfflineError()
      const patchStatus = options.patchStatus?.[input.path.replace('/threads/', '')]
      if (input.method === 'PATCH' && patchStatus) {
        return json({ error: { code: 'patch_failed', message: 'patch failed' } }, patchStatus)
      }
      return respond(
        harnessID,
        input,
        search,
        findThread,
        threads,
        children,
        permissions,
        failingChildren,
        failing
      )
    },
  } as unknown as HarnessManager

  return { harness, requests, metadata }
}

function respond(
  harnessID: string,
  input: HarnessRequestInput,
  search: URLSearchParams,
  findThread: (harnessID: string, threadID: string) => ClaraThread | undefined,
  threads: Record<string, ClaraThread[]>,
  children: Record<string, ClaraThread[]>,
  permissions: Record<string, ClaraPermissionRequest[]>,
  failingChildren: Set<string>,
  failing: Set<string>
): Response {
  if (input.path === '/threads/active') {
    return json({ [`${harnessID}-running`]: { type: 'running' } })
  }
  if (input.path === '/threads' && input.method === 'GET') {
    const parentID = search.get('parentID')
    if (parentID) {
      if (failingChildren.has(parentID)) {
        return json({ error: { code: 'child_failed', message: 'child list failed' } }, 503)
      }
      return json({ data: children[parentID] ?? [], cursor: { previous: null, next: null } })
    }
    const projectID = search.get('project') ?? ''
    const key = `${harnessID}:${projectID}`
    if (failing.has(key)) {
      return json({ error: { code: 'record_failed', message: 'record failed' } }, 503)
    }
    return json({
      data: threads[key] ?? [],
      cursor: { previous: null, next: `${key}-next` },
    })
  }
  if (input.path === '/threads' && input.method === 'POST') {
    return json({ data: thread(`created-${harnessID}`, 'project-created', 100) })
  }
  const match = /^\/threads\/([^/]+)$/.exec(input.path)
  if (match && input.method === 'GET') {
    const found = findThread(harnessID, decodeURIComponent(match[1] ?? ''))
    if (found) return json({ data: found })
    return json({ error: { code: 'not_found', message: 'not found' } }, 404)
  }
  if (/^\/threads\/[^/]+\/view$/.test(input.path) && input.method === 'POST') {
    return new Response(null, { status: 204 })
  }
  if (match && (input.method === 'PATCH' || input.method === 'DELETE')) {
    return new Response(null, { status: 204 })
  }
  if (/^\/threads\/[^/]+\/retract\/commit$/.test(input.path) && input.method === 'POST') {
    return new Response(null, { status: 204 })
  }
  if (/^\/threads\/[^/]+\/retract$/.test(input.path)) {
    if (input.method === 'DELETE') return new Response(null, { status: 204 })
    return json({ kind: 'reverted', revert: { messageID: 'm1' } })
  }
  if (input.path === '/permissions') {
    const directory = search.get('directory') ?? '/repo/demo'
    return json({ location: { directory }, data: permissions[harnessID] ?? [] })
  }
  if (/^\/threads\/[^/]+\/permissions\/[^/]+\/reply$/.test(input.path) && input.method === 'POST') {
    return new Response(null, { status: 204 })
  }
  if (input.path === '/locations') {
    const directory = search.get('directory') ?? ''
    return json({ directory, project: { id: 'project-a', directory, canonical: directory } })
  }
  return json({ error: { code: 'not_found', message: 'not found' } }, 404)
}

function createTestApi(harness: HarnessManager, events?: HarnessEventHub) {
  const deps: ApiDependencies = {
    harness,
    info: { version: '0.1.0', protocol: 1 },
    startedAt: 1000,
    canAccess: () => true,
    sessionCount: () => 0,
    log: () => undefined,
    ...(events ? { events: () => events } : {}),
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

describe('multi-harness threads and projects', () => {
  it('lists threads from every linked harness and reports per-harness status', async () => {
    const fake = fixture({
      links: {
        p_demo: [
          ['harness-a', 'project-a'],
          ['harness-b', 'project-b'],
        ],
      },
      threads: {
        'harness-a:project-a': [thread('s1', 'project-a', 10), thread('s2', 'project-a', 30)],
        'harness-b:project-b': [thread('s2', 'project-b', 30), thread('s3', 'project-b', 20)],
      },
    })
    const api = createTestApi(fake.harness)

    const response = await api.fetch(request('/v1/threads?space=s_demo'))
    expect(response.status).toBe(200)
    const body = (await response.json()) as {
      data: ClaraThread[]
      harnesses: Array<{
        harnessID: string
        label: string
        kind: string
        online: boolean
        ok: boolean
      }>
      cursor: { next: string | null }
    }

    expect(body.data.map((item) => item.id)).toEqual([
      publicThreadID('harness-a', 's2'),
      publicThreadID('harness-b', 's2'),
      publicThreadID('harness-b', 's3'),
      publicThreadID('harness-a', 's1'),
    ])
    expect(body.data.every((item) => item.harnessID !== undefined)).toBe(true)
    expect(body.harnesses.map((item) => item.harnessID).sort()).toEqual(['harness-a', 'harness-b'])
    expect(body.harnesses.every((item) => item.ok && item.online)).toBe(true)
    expect(fake.requests.map((item) => item.harnessID)).toEqual(['harness-a', 'harness-b'])
    expect(fake.requests.some((item) => item.search.get('project') === 'p_demo')).toBe(false)
    expect(decodeMergedThreadCursor(body.cursor.next ?? undefined)).toEqual({
      v: 2,
      projects: {
        'harness-a:project-a': 'harness-a:project-a-next',
        'harness-b:project-b': 'harness-b:project-b-next',
      },
    })
  })

  it('returns rows when only a non-active harness owns the project', async () => {
    const fake = fixture({
      links: { p_demo: [['harness-b', 'project-b']] },
      threads: { 'harness-b:project-b': [thread('s1', 'project-b', 10)] },
    })
    const api = createTestApi(fake.harness)

    const response = await api.fetch(request('/v1/threads?space=s_demo'))
    expect(response.status).toBe(200)
    const body = (await response.json()) as { data: ClaraThread[] }
    expect(body.data.map((item) => item.id)).toEqual([publicThreadID('harness-b', 's1')])
    expect(body.data[0]?.harnessID).toBe('harness-b')
    expect(fake.requests.map((item) => item.harnessID)).toEqual(['harness-b'])
  })

  it('lists threads from an explicitly requested harness without forwarding the hint', async () => {
    const fake = fixture()
    const api = createTestApi(fake.harness)

    const response = await api.fetch(request('/v1/threads?harnessID=harness-b'))
    expect(response.status).toBe(200)
    expect(fake.requests).toHaveLength(1)
    expect(fake.requests[0]?.harnessID).toBe('harness-b')
    expect(fake.requests[0]?.search.has('harnessID')).toBe(false)
  })

  it('resolves a non-project thread list by its workspace directory', async () => {
    const fake = fixture({
      workspaces: [{ harnessID: 'harness-b', directory: '/repo/only-b' }],
    })
    const api = createTestApi(fake.harness)

    const response = await api.fetch(request('/v1/threads?directory=%2Frepo%2Fonly-b'))
    expect(response.status).toBe(200)
    expect(fake.requests).toHaveLength(1)
    expect(fake.requests[0]?.harnessID).toBe('harness-b')
    expect(fake.requests[0]?.search.get('directory')).toBe('/repo/only-b')
    expect(fake.requests[0]?.search.has('harnessID')).toBe(false)
  })

  it('reports a failed record when a single harness owns several records', async () => {
    const fake = fixture({
      links: {
        p_demo: [
          ['harness-a', 'project-a'],
          ['harness-a', 'project-b'],
        ],
      },
      threads: { 'harness-a:project-a': [thread('s1', 'project-a', 10)] },
      failing: [['harness-a', 'project-b']],
    })
    const api = createTestApi(fake.harness)

    const response = await api.fetch(request('/v1/threads?space=s_demo'))
    expect(response.status).toBe(200)
    const body = (await response.json()) as {
      data: ClaraThread[]
      harnesses: Array<{
        harnessID: string
        online: boolean
        ok: boolean
        code?: string
        message?: string
      }>
    }
    expect(body.data.map((item) => item.id)).toEqual([publicThreadID('harness-a', 's1')])
    expect(body.harnesses).toEqual([
      {
        harnessID: 'harness-a',
        label: 'Harness harness-a',
        kind: 'opencode',
        online: true,
        ok: false,
        code: 'record_failed',
        message: 'record failed',
      },
    ])
  })

  it('creates a thread on the requested harness and strips harnessID', async () => {
    const fake = fixture()
    const api = createTestApi(fake.harness)

    const response = await api.fetch(
      post('/v1/threads', { harnessID: 'harness-b', title: 'New thread' })
    )
    expect(response.status).toBe(200)
    const body = (await response.json()) as ClaraThread
    expect(body.id).toBe(publicThreadID('harness-b', 'created-harness-b'))
    expect(body.harnessThreadID).toBe('created-harness-b')
    expect(body.harnessID).toBe('harness-b')
    expect(fake.requests).toHaveLength(1)
    expect(fake.requests[0]?.harnessID).toBe('harness-b')
    expect(fake.requests[0]?.body).toEqual({ title: 'New thread' })
  })

  it('creates a thread in the directory workspace when no harness is requested', async () => {
    const fake = fixture({
      workspaces: [{ harnessID: 'harness-b', directory: '/repo/only-b' }],
    })
    const api = createTestApi(fake.harness)

    const response = await api.fetch(
      post('/v1/threads', { location: { directory: '/repo/only-b' } })
    )
    expect(response.status).toBe(200)
    expect(fake.requests[0]?.harnessID).toBe('harness-b')
  })

  it('reads a thread from the harness that owns it, not the active one', async () => {
    const fake = fixture({
      links: { p_demo: [['harness-b', 'project-b']] },
      threads: { 'harness-b:project-b': [thread('s-b', 'project-b', 10)] },
    })
    const api = createTestApi(fake.harness)

    const response = await api.fetch(request(`/v1/threads/${threadPath('harness-b', 's-b')}`))
    expect(response.status).toBe(200)
    const body = (await response.json()) as ClaraThread
    expect(body.id).toBe(publicThreadID('harness-b', 's-b'))
    expect(body.harnessThreadID).toBe('s-b')
    expect(body.harnessID).toBe('harness-b')
    expect(fake.requests[0]?.harnessID).toBe('harness-b')
    expect(fake.requests[0]?.path).toBe('/threads/s-b')
  })

  it('writes thread metadata against the resolved harness', async () => {
    const fake = fixture({ threads: { 'harness-b:project-b': [thread('s-b', 'project-b', 10)] } })
    const api = createTestApi(fake.harness)

    const response = await api.fetch(
      request(`/v1/threads/${threadPath('harness-b', 's-b')}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ title: 'Renamed', archived: true }),
      })
    )
    expect(response.status).toBe(204)
    expect(fake.requests[0]?.harnessID).toBe('harness-b')
    expect(fake.metadata.titles).toEqual([['harness-b', 's-b', 'Renamed']])
    expect(fake.metadata.archived).toEqual([['harness-b', 's-b', true]])
  })

  it('archives every non-fork sub-agent thread with its parent', async () => {
    const fake = fixture({
      threads: { 'harness-b:project-b': [thread('s-b', 'project-b', 10)] },
      children: {
        's-b': [child('c1', 's-b', 'project-b', 11), child('fork', 's-b', 'project-b', 12, true)],
        c1: [child('c2', 'c1', 'project-b', 13)],
      },
    })
    const api = createTestApi(fake.harness)

    const response = await api.fetch(
      request(`/v1/threads/${threadPath('harness-b', 's-b')}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ archived: true }),
      })
    )
    expect(response.status).toBe(204)
    expect(fake.metadata.archived).toEqual([
      ['harness-b', 's-b', true],
      ['harness-b', 'c1', true],
      ['harness-b', 'c2', true],
    ])
    expect(
      fake.requests.filter((item) => item.method === 'PATCH').map((item) => [item.path, item.body])
    ).toEqual([
      ['/threads/s-b', { archived: true }],
      ['/threads/c1', { archived: true }],
      ['/threads/c2', { archived: true }],
    ])
    expect(fake.requests.some((item) => item.path === '/threads/fork')).toBe(false)
  })

  it('reopens every non-fork sub-agent thread with its parent', async () => {
    const fake = fixture({
      threads: { 'harness-b:project-b': [thread('s-b', 'project-b', 10)] },
      children: {
        's-b': [child('c1', 's-b', 'project-b', 11)],
        c1: [child('c2', 'c1', 'project-b', 13)],
      },
    })
    const api = createTestApi(fake.harness)

    const response = await api.fetch(
      request(`/v1/threads/${threadPath('harness-b', 's-b')}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ archived: false }),
      })
    )
    expect(response.status).toBe(204)
    expect(fake.metadata.archived).toEqual([
      ['harness-b', 's-b', false],
      ['harness-b', 'c1', false],
      ['harness-b', 'c2', false],
    ])
  })

  it('archives the parent when the sub-agent lookup fails', async () => {
    const fake = fixture({
      threads: { 'harness-b:project-b': [thread('s-b', 'project-b', 10)] },
      children: { 's-b': [child('c1', 's-b', 'project-b', 11)] },
      failingChildren: ['s-b'],
    })
    const api = createTestApi(fake.harness)

    const response = await api.fetch(
      request(`/v1/threads/${threadPath('harness-b', 's-b')}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ archived: true }),
      })
    )
    expect(response.status).toBe(204)
    expect(fake.metadata.archived).toEqual([['harness-b', 's-b', true]])
    expect(fake.metadata.archived).not.toContainEqual(['harness-b', 'c1', true])
  })

  it('archives a batch across harnesses, then mirrors sub-agents', async () => {
    const fake = fixture({ children: { 's-b': [child('c1', 's-b', 'project-b', 11)] } })
    const api = createTestApi(fake.harness)
    const ids = [publicThreadID('harness-a', 's-a'), publicThreadID('harness-b', 's-b')]

    const response = await api.fetch(
      post('/v1/threads/archive', { jobID: 'job-1', threadIDs: [...ids, ids[0]] })
    )

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ jobID: 'job-1', failed: [] })
    expect(fake.metadata.archived).toHaveLength(3)
    expect(fake.metadata.archived).toEqual(
      expect.arrayContaining([
        ['harness-a', 's-a', true],
        ['harness-b', 's-b', true],
        ['harness-b', 'c1', true],
      ])
    )
    await vi.waitFor(() =>
      expect(
        fake.requests.filter((item) => item.method === 'PATCH').map((item) => item.path)
      ).toEqual(expect.arrayContaining(['/threads/s-a', '/threads/s-b', '/threads/c1']))
    )
  })

  it('reports only the threads a batch could not archive', async () => {
    const fake = fixture({ offline: ['harness-b'], patchStatus: { rejected: 500, gone: 404 } })
    const api = createTestApi(fake.harness)
    const failed = [
      'unknown',
      publicThreadID('harness-b', 'offline'),
      publicThreadID('harness-a', 'rejected'),
    ]

    const response = await api.fetch(
      post('/v1/threads/archive', {
        jobID: 'job-2',
        threadIDs: [
          publicThreadID('harness-a', 'good'),
          ...failed,
          publicThreadID('harness-a', 'gone'),
        ],
      })
    )

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ jobID: 'job-2', failed })
    expect(fake.metadata.archived.map((call) => call[1]).sort()).toEqual(['gone', 'good'])
  })

  it('reports unfinished threads as failed once the job deadline passes', async () => {
    const fake = fixture()
    const logs: string[] = []

    const trees = await archiveThreads(
      { harness: fake.harness, log: (message) => logs.push(message) },
      [{ publicID: 'p1', harnessID: 'harness-a', harnessThreadID: 's-a' }],
      AbortSignal.abort()
    )

    expect(trees).toEqual([])
    expect(fake.requests).toEqual([])
    expect(fake.metadata.archived).toEqual([])
    expect(logs).toEqual(['could not archive thread p1'])
  })

  it('leaves a thread alone when it was reopened before the follow-up ran', async () => {
    const fake = fixture()
    const deps = { harness: fake.harness, log: () => undefined }
    const tree = {
      publicID: 'p1',
      harnessID: 'harness-a',
      harnessThreadID: 's-a',
      descendants: [child('c1', 's-a', 'project-a', 1)],
    }

    await finishThreadArchive(deps, [tree])
    expect(fake.requests).toEqual([])

    fake.harness.metadata.setArchived('harness-a', 's-a', true)
    fake.harness.metadata.setArchived('harness-a', 'c1', true)
    await finishThreadArchive(deps, [tree])
    expect(fake.requests.map((item) => item.path)).toEqual(['/threads/c1'])
  })

  it('rejects an empty archive batch', async () => {
    const api = createTestApi(fixture().harness)
    const response = await api.fetch(post('/v1/threads/archive', { jobID: 'job-3', threadIDs: [] }))
    expect(response.status).toBe(400)
  })

  it('keeps the unread marker in the hub instead of forwarding it', async () => {
    const fake = fixture({ threads: { 'harness-b:project-b': [thread('s-b', 'project-b', 10)] } })
    const api = createTestApi(fake.harness)

    const response = await api.fetch(
      request(`/v1/threads/${threadPath('harness-b', 's-b')}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ unread: true }),
      })
    )
    expect(response.status).toBe(204)
    expect(fake.requests).toEqual([])
    expect(fake.metadata.unread).toEqual([['harness-b', 's-b', true]])
  })

  it('marks a thread unread while its harness is offline', async () => {
    const fake = fixture({
      offline: ['harness-b'],
      threads: { 'harness-b:project-b': [thread('s-b', 'project-b', 10)] },
    })
    const api = createTestApi(fake.harness)

    const response = await api.fetch(
      request(`/v1/threads/${threadPath('harness-b', 's-b')}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ unread: true }),
      })
    )
    expect(response.status).toBe(204)
    expect(fake.requests).toEqual([])
    expect(fake.metadata.unread).toEqual([['harness-b', 's-b', true]])
  })

  it('forwards a numeric idle watermark and records it against the owning harness', async () => {
    const fake = fixture({ threads: { 'harness-b:project-b': [thread('s-b', 'project-b', 10)] } })
    const api = createTestApi(fake.harness)

    const response = await api.fetch(
      post(`/v1/threads/${threadPath('harness-b', 's-b')}/view`, { idle: 42 })
    )
    expect(response.status).toBe(204)
    expect(fake.requests[0]).toMatchObject({
      harnessID: 'harness-b',
      method: 'POST',
      path: '/threads/s-b/view',
      body: { idle: 42 },
    })
    expect(fake.metadata.viewed).toEqual([['harness-b', 's-b', 42]])
  })

  it('announces a manual unread mark to every event consumer', async () => {
    const fake = fixture({ threads: { 'harness-b:project-b': [thread('s-b', 'project-b', 10)] } })
    const events = new HarnessEventHub({ harness: fake.harness })
    const frames: HarnessEvent[] = []
    events.subscribe((frame) => frames.push(frame))
    const api = createTestApi(fake.harness, events)

    const response = await api.fetch(
      request(`/v1/threads/${threadPath('harness-b', 's-b')}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ unread: true }),
      })
    )
    expect(response.status).toBe(204)
    expect(frames).toMatchObject([
      {
        harnessID: 'harness-b',
        event: { type: 'thread.metadata.updated', data: { threadID: 's-b' } },
      },
    ])
  })

  it('announces a view to every event consumer', async () => {
    const fake = fixture({ threads: { 'harness-b:project-b': [thread('s-b', 'project-b', 10)] } })
    const events = new HarnessEventHub({ harness: fake.harness })
    const frames: HarnessEvent[] = []
    events.subscribe((frame) => frames.push(frame))
    const api = createTestApi(fake.harness, events)

    await api.fetch(post(`/v1/threads/${threadPath('harness-b', 's-b')}/view`, { idle: 42 }))
    expect(frames).toMatchObject([
      {
        harnessID: 'harness-b',
        event: { type: 'thread.viewed', data: { threadID: 's-b', idle: 42 } },
      },
    ])
  })

  it('clears only the manual unread mark when a view has no idle time', async () => {
    const fake = fixture({ threads: { 'harness-b:project-b': [thread('s-b', 'project-b', 10)] } })
    const api = createTestApi(fake.harness)

    const response = await api.fetch(post(`/v1/threads/${threadPath('harness-b', 's-b')}/view`, {}))
    expect(response.status).toBe(204)
    expect(fake.requests).toEqual([])
    expect(fake.metadata.viewed).toEqual([])
    expect(fake.metadata.unread).toEqual([['harness-b', 's-b', false]])
  })

  it('rejects a boolean idle flag at the view route', async () => {
    const fake = fixture({ threads: { 'harness-b:project-b': [thread('s-b', 'project-b', 10)] } })
    const api = createTestApi(fake.harness)

    const response = await api.fetch(
      post(`/v1/threads/${threadPath('harness-b', 's-b')}/view`, { idle: true })
    )
    expect(response.status).toBe(400)
    expect(fake.requests).toEqual([])
    expect(fake.metadata.viewed).toEqual([])
  })

  it('returns partial rows and an offline status when one harness cannot answer', async () => {
    const fake = fixture({
      offline: ['harness-b'],
      links: {
        p_demo: [
          ['harness-a', 'project-a'],
          ['harness-b', 'project-b'],
        ],
      },
      threads: { 'harness-a:project-a': [thread('s1', 'project-a', 10)] },
    })
    const api = createTestApi(fake.harness)

    const response = await api.fetch(request('/v1/threads?space=s_demo'))
    expect(response.status).toBe(200)
    const body = (await response.json()) as {
      data: ClaraThread[]
      harnesses: Array<{
        harnessID: string
        online: boolean
        ok: boolean
        code?: string
      }>
    }
    expect(body.data.map((item) => item.id)).toEqual([publicThreadID('harness-a', 's1')])
    const offline = body.harnesses.find((item) => item.harnessID === 'harness-b')
    expect(offline).toMatchObject({ online: false, ok: false, code: 'harness_offline' })
    expect(body.harnesses.find((item) => item.harnessID === 'harness-a')).toMatchObject({
      online: true,
      ok: true,
    })
  })

  it('returns an empty list with offline statuses when no linked harness can answer and nothing is saved', async () => {
    const fake = fixture({
      offline: ['harness-a', 'harness-b'],
      links: {
        p_demo: [
          ['harness-a', 'project-a'],
          ['harness-b', 'project-b'],
        ],
      },
    })
    const api = createTestApi(fake.harness)

    const response = await api.fetch(request('/v1/threads?space=s_demo'))
    expect(response.status).toBe(200)
    const body = (await response.json()) as {
      data: ClaraThread[]
      harnesses: Array<{
        harnessID: string
        online: boolean
        ok: boolean
        code?: string
      }>
    }
    expect(body.data).toEqual([])
    expect(body.harnesses).toHaveLength(2)
    expect(body.harnesses).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ harnessID: 'harness-a', online: false, ok: false }),
        expect.objectContaining({ harnessID: 'harness-b', online: false, ok: false }),
      ])
    )
  })

  it('merges active threads across online harnesses', async () => {
    const fake = fixture()
    const api = createTestApi(fake.harness)

    const response = await api.fetch(request('/v1/threads/active'))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      [publicThreadID('harness-a', 'harness-a-running')]: { type: 'running' },
      [publicThreadID('harness-b', 'harness-b-running')]: { type: 'running' },
    })
  })

  it('rejects an ambiguous directory instead of guessing a harness', async () => {
    const fake = fixture({
      active: 'harness-c',
      connections: ['harness-a', 'harness-b', 'harness-c'],
      workspaces: [
        { harnessID: 'harness-a', directory: '/repo/shared' },
        { harnessID: 'harness-b', directory: '/repo/shared' },
      ],
    })
    const api = createTestApi(fake.harness)

    const response = await api.fetch(
      post('/v1/threads', { location: { directory: '/repo/shared' } })
    )
    expect(response.status).toBe(409)
    const body = (await response.json()) as { error: { code: string } }
    expect(body.error.code).toBe('harness_ambiguous')
    expect(fake.requests).toHaveLength(0)
  })

  it('resolves permissions from an explicit harness', async () => {
    const fake = fixture()
    const api = createTestApi(fake.harness)

    const response = await api.fetch(request('/v1/permissions?harnessID=harness-b'))
    expect(response.status).toBe(200)
    expect(fake.requests[0]?.harnessID).toBe('harness-b')
    expect(fake.requests[0]?.path).toBe('/permissions')
  })

  it('returns pending permissions with public thread IDs and preserves harness thread IDs', async () => {
    const permission: ClaraPermissionRequest = {
      id: 'perm-1',
      threadID: 's-b',
      action: 'bash',
      resources: ['pnpm test'],
    }
    const fake = fixture({ permissions: { 'harness-b': [permission] } })
    const api = createTestApi(fake.harness)

    const response = await api.fetch(request('/v1/permissions?harnessID=harness-b'))
    expect(response.status).toBe(200)
    const body = (await response.json()) as {
      data: Array<ClaraPermissionRequest & { harnessThreadID?: string }>
    }
    expect(body.data).toHaveLength(1)
    expect(body.data[0]).toMatchObject({
      id: 'perm-1',
      threadID: publicThreadID('harness-b', 's-b'),
      harnessThreadID: 's-b',
      action: 'bash',
      resources: ['pnpm test'],
    })
    expect(body.data[0]?.threadID).not.toBe('s-b')

    const reply = await api.fetch(
      post(`/v1/threads/${threadPath('harness-b', 's-b')}/permissions/perm-1/reply`, {
        decision: 'once',
      })
    )
    expect(reply.status).toBe(204)
    expect(fake.requests.at(-1)).toMatchObject({
      harnessID: 'harness-b',
      method: 'POST',
      path: '/threads/s-b/permissions/perm-1/reply',
      body: { decision: 'once' },
    })
  })

  it('routes a parentID list through the parent thread harness', async () => {
    const fake = fixture({
      threads: {
        'harness-b:project-b': [thread('s-b', 'project-b', 10)],
      },
    })
    const api = createTestApi(fake.harness)

    const response = await api.fetch(
      request(`/v1/threads?parentID=${encodeURIComponent(publicThreadID('harness-b', 's-b'))}`)
    )
    expect(response.status).toBe(200)
    expect(fake.requests[0]?.harnessID).toBe('harness-b')
    expect(fake.requests[0]?.search.get('parentID')).toBe('s-b')
  })

  it('filters a project list to an explicit harness', async () => {
    const fake = fixture({
      links: {
        p_demo: [
          ['harness-a', 'project-a'],
          ['harness-b', 'project-b'],
        ],
      },
      threads: {
        'harness-a:project-a': [thread('s-a', 'project-a', 10)],
        'harness-b:project-b': [thread('s-b', 'project-b', 20)],
      },
    })
    const api = createTestApi(fake.harness)

    const response = await api.fetch(request('/v1/threads?space=s_demo&harnessID=harness-b'))
    expect(response.status).toBe(200)
    expect(fake.requests.map((item) => item.harnessID)).toEqual(['harness-b'])
    const body = (await response.json()) as { data: ClaraThread[] }
    expect(body.data.map((item) => item.id)).toEqual([publicThreadID('harness-b', 's-b')])
  })

  it('merges active threads only for the requested harness', async () => {
    const fake = fixture()
    const api = createTestApi(fake.harness)

    const response = await api.fetch(request('/v1/threads/active?harnessID=harness-b'))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      [publicThreadID('harness-b', 'harness-b-running')]: { type: 'running' },
    })
    expect(fake.requests.map((item) => item.harnessID)).toEqual(['harness-b'])
  })

  it('forwards retract, undo, and discard to the thread harness', async () => {
    const fake = fixture({
      threads: { 'harness-b:project-b': [thread('s-b', 'project-b', 20)] },
    })
    const api = createTestApi(fake.harness)

    const retracted = await api.fetch(
      post(`/v1/threads/${threadPath('harness-b', 's-b')}/retract`, {
        messageID: 'm1',
        files: false,
      })
    )
    expect(retracted.status).toBe(200)
    expect(await retracted.json()).toEqual({
      kind: 'reverted',
      revert: { messageID: 'm1' },
    })
    expect(fake.requests[0]).toMatchObject({
      harnessID: 'harness-b',
      method: 'POST',
      path: '/threads/s-b/retract',
      body: { messageID: 'm1', files: false },
    })

    const undone = await api.fetch(
      request(`/v1/threads/${threadPath('harness-b', 's-b')}/retract`, { method: 'DELETE' })
    )
    expect(undone.status).toBe(204)
    const discarded = await api.fetch(
      request(`/v1/threads/${threadPath('harness-b', 's-b')}/retract/commit`, { method: 'POST' })
    )
    expect(discarded.status).toBe(204)
    expect(fake.requests.slice(1).map((item) => `${item.method} ${item.path}`)).toEqual([
      'DELETE /threads/s-b/retract',
      'POST /threads/s-b/retract/commit',
    ])
  })
})
