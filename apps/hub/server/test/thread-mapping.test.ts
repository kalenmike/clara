import { describe, expect, it } from 'vitest'
import type { ClaraHarnessProject, ClaraThread } from '@clara/api-contract'
import { createApiApp } from '../src/api/app.ts'
import type { ApiDependencies } from '../src/api/context.ts'
import {
  decodeMergedThreadCursor,
  mergeThreadPages,
  type ThreadPage,
} from '../src/api/thread-pages.ts'
import type { HarnessManager } from '../src/harness/manager.ts'

type HarnessRequest = { path: string; search: URLSearchParams }

/** Deterministic stand-in for the hub's public thread ID. */
function publicThreadID(harnessID: string, threadID: string): string {
  return `public:${harnessID}:${threadID}`
}

function publicTarget(publicID: string): { harnessID: string; threadID: string } | undefined {
  const match = /^public:([^:]+):(.+)$/.exec(publicID)
  return match ? { harnessID: match[1]!, threadID: match[2]! } : undefined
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

type FakeHarness = {
  harness: HarnessManager
  links: Map<string, string[]>
  requests: HarnessRequest[]
  threads: Map<string, ClaraThread[]>
  projects: ClaraHarnessProject[]
  cursors: Map<string, string>
}

type FakeHarnessOptions = {
  projects?: ClaraHarnessProject[]
  /** The harness record the location currently resolves to. */
  locationProjectID?: string
  /** Page `/threads` from its `limit` and cursor instead of returning one full list. */
  paged?: boolean
  /** Thread ids the hub overlay reports as archived. */
  archived?: ReadonlySet<string>
}

function fakeHarness(options: FakeHarnessOptions = {}): FakeHarness {
  const links = new Map<string, string[]>()
  const requests: HarnessRequest[] = []
  const threads = new Map<string, ClaraThread[]>()
  const cursors = new Map<string, string>()
  const projects = options.projects ?? []
  const locationProjectID = options.locationProjectID ?? 'project-a'
  const location = {
    id: 'l_demo',
    projectID: 'p_demo',
    harnessID: 'harness-a',
    directory: '/repo/demo',
    canonical: '/repo/demo',
    createdAt: 1,
    updatedAt: 2,
  }
  const projectState = {
    id: 'p_demo',
    spaceID: 's_demo',
    canonical: '/repo/demo',
    defaultLocationID: 'l_demo',
    createdAt: 1,
    updatedAt: 2,
    lastActiveAt: 3,
  }
  const spaceState = {
    id: 's_demo',
    defaultProjectID: 'p_demo',
    createdAt: 1,
    updatedAt: 2,
    lastActiveAt: 3,
  }
  const spaceRecord = {
    space: spaceState,
    projects: [{ project: projectState, locations: [location] }],
  }
  const projectStore = {
    get: (spaceID: string) => (spaceID === 's_demo' ? spaceRecord : undefined),
    projectState: (projectID: string) => (projectID === 'p_demo' ? projectState : undefined),
    projects: () => spaceRecord.projects,
    location: (locationID: string) => (locationID === 'l_demo' ? location : undefined),
    locations: () => [location],
    linksForSpace: (spaceID: string) =>
      spaceID === 's_demo'
        ? (links.get('p_demo') ?? []).map((harnessProjectID) => ({
            harness_id: 'harness-a',
            harness_project_id: harnessProjectID,
            space_id: 's_demo',
            project_id: 'p_demo',
            location_id: 'l_demo',
            last_seen_at: 3,
          }))
        : [],
    linksForProject: (projectID: string) =>
      (links.get(projectID) ?? []).map((harnessProjectID) => ({
        harness_id: 'harness-a',
        harness_project_id: harnessProjectID,
        space_id: 's_demo',
        project_id: projectID,
        location_id: 'l_demo',
        last_seen_at: 3,
      })),
    linksForLocation: (locationID: string) =>
      locationID === 'l_demo'
        ? (links.get('p_demo') ?? []).map((harnessProjectID) => ({
            harness_id: 'harness-a',
            harness_project_id: harnessProjectID,
            space_id: 's_demo',
            project_id: 'p_demo',
            location_id: 'l_demo',
            last_seen_at: 3,
          }))
        : [],
    linkHarnessProject: (input: {
      harnessProjectID: string
      projectID: string
      locationID?: string
    }) => {
      const current = links.get(input.projectID) ?? []
      if (!current.includes(input.harnessProjectID)) current.push(input.harnessProjectID)
      links.set(input.projectID, current)
    },
    reconcileLocationLinks: (input: {
      locationID: string
      harnessProjectIDs: string[]
    }): { linked: number; conflicts: string[] } => {
      const current = links.get('p_demo') ?? []
      links.set('p_demo', [...new Set([...current, ...input.harnessProjectIDs])])
      return { linked: input.harnessProjectIDs.length, conflicts: [] }
    },
    updateLocation: () => location,
    findLocationByCanonical: (harnessID: string, canonical: string) =>
      harnessID === 'harness-a' && canonical === '/repo/demo' ? location : undefined,
    linkForHarnessProject: (harnessID: string, harnessProjectID: string) =>
      harnessID === 'harness-a' && (links.get('p_demo') ?? []).includes(harnessProjectID)
        ? {
            harness_id: 'harness-a',
            harness_project_id: harnessProjectID,
            space_id: 's_demo',
            project_id: 'p_demo',
            location_id: 'l_demo',
          }
        : undefined,
  }

  const connection = {
    id: 'h1',
    harnessId: 'harness-a',
    kind: 'opencode',
    label: 'Test OpenCode',
    transport: 'local' as const,
    online: true,
    capabilities: {},
    credentialConfigured: true,
    createdAt: 1,
    updatedAt: 1,
  }
  const harness = {
    configured: true,
    generation: 1,
    lastError: undefined,
    spaces: projectStore,
    list: () => [connection],
    overlayThread: (harnessID: string, item: ClaraThread) => ({
      ...item,
      harnessID,
      ...(options.archived?.has(item.id)
        ? { time: { ...item.time, archived: item.time.archived ?? 1 } }
        : {}),
    }),
    publicThread: (harnessID: string, item: ClaraThread) => ({
      ...item,
      id: publicThreadID(harnessID, item.harnessThreadID ?? item.id),
      harnessThreadID: item.harnessThreadID ?? item.id,
    }),
    metadata: {
      ensureThread: (harnessID: string, threadID: string) => publicThreadID(harnessID, threadID),
      publicIdForThread: (harnessID: string, threadID: string) =>
        publicThreadID(harnessID, threadID),
      threadForPublicId: (publicID: string) => publicTarget(publicID),
    },
    connection: (harnessId: string) => (harnessId === 'harness-a' ? connection : undefined),
    request: async (action: { path: string; search?: string }) => {
      const search = new URLSearchParams(action.search ?? '')
      requests.push({ path: action.path, search })
      if (action.path === '/locations') {
        const directory = search.get('directory') ?? ''
        return json({
          directory,
          harnessProject: { id: locationProjectID, directory, canonical: directory },
        })
      }
      if (action.path === '/projects') return json(projects)
      if (action.path === '/threads') {
        const projectID = search.get('project') ?? ''
        const cursor = search.get('cursor')
        if (cursor) cursors.set(projectID, cursor)
        const all = threads.get(projectID) ?? []
        if (!options.paged) {
          return json({
            data: all,
            cursor: { previous: null, next: `${projectID}-next` },
          })
        }
        const offset = cursor ? Number(cursor.replace('offset:', '')) : 0
        const limit = Number(search.get('limit') ?? all.length)
        const page = all.slice(offset, offset + limit)
        const next = offset + limit < all.length ? `offset:${offset + limit}` : null
        return json({ data: page, cursor: { previous: null, next } })
      }
      if (action.path === '/worktrees') {
        const projectID = search.get('projectID') ?? ''
        return json([{ directory: '/repo/demo', strategy: projectID }])
      }
      return json({ error: { code: 'not_found', message: 'not found' } }, 404)
    },
  } as unknown as HarnessManager
  ;(
    harness as unknown as {
      requestFor: (harnessID: string, input: { path: string; search?: string }) => Promise<Response>
    }
  ).requestFor = (_harnessID, input) =>
    (
      harness as unknown as {
        request: (input: { path: string; search?: string }) => Promise<Response>
      }
    ).request(input)

  return { harness, links, requests, threads, projects, cursors }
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

function request(path: string): Request {
  return new Request(`http://clara.local${path}`, {
    headers: { authorization: 'Bearer secret' },
  })
}

const PROJECT: ClaraHarnessProject = {
  id: 'project-a',
  canonical: '/repo/demo',
  time: { created: 1, updated: 2, active: 3 },
  sandboxes: [],
}

describe('project thread mapping', () => {
  it('merges every linked harness record without forwarding the Clara id', async () => {
    const fake = fakeHarness()
    fake.links.set('p_demo', ['project-a', 'project-b'])
    fake.threads.set('project-a', [thread('s1', 'project-a', 10), thread('s2', 'project-a', 30)])
    fake.threads.set('project-b', [thread('s2', 'project-b', 30), thread('s3', 'project-b', 20)])
    const api = createTestApi(fake.harness)

    const response = await api.fetch(request('/v1/threads?project=p_demo&archived=false&limit=50'))
    expect(response.status).toBe(200)
    const body = (await response.json()) as {
      data: ClaraThread[]
      cursor: { next: string | null }
    }

    expect(body.data.map((item) => item.id)).toEqual([
      publicThreadID('harness-a', 's2'),
      publicThreadID('harness-a', 's3'),
      publicThreadID('harness-a', 's1'),
    ])
    expect(
      fake.requests
        .filter((item) => item.path === '/threads')
        .map((item) => item.search.get('project'))
    ).toEqual(['project-a', 'project-b'])
    expect(fake.requests.some((item) => item.search.get('project') === 'p_demo')).toBe(false)

    expect(decodeMergedThreadCursor(body.cursor.next ?? undefined)).toEqual({
      v: 2,
      projects: {
        'harness-a:project-a': 'project-a-next',
        'harness-a:project-b': 'project-b-next',
      },
    })
  })

  it('keeps a per-record cursor when paging a merged project', async () => {
    const fake = fakeHarness()
    fake.links.set('p_demo', ['project-a', 'project-b'])
    const api = createTestApi(fake.harness)
    const first = await api.fetch(request('/v1/threads?project=p_demo'))
    const { cursor } = (await first.json()) as { cursor: { next: string } }

    await api.fetch(request(`/v1/threads?project=p_demo&cursor=${encodeURIComponent(cursor.next)}`))

    expect(fake.requests.at(-2)?.search.get('project')).toBe('project-a')
    expect(fake.requests.at(-2)?.search.get('cursor')).toBe('project-a-next')
    expect(fake.requests.at(-1)?.search.get('project')).toBe('project-b')
    expect(fake.requests.at(-1)?.search.get('cursor')).toBe('project-b-next')
  })

  it('passes a legacy cursor through for a single linked record', async () => {
    const fake = fakeHarness()
    fake.links.set('p_demo', ['project-a'])
    const api = createTestApi(fake.harness)

    await api.fetch(request('/v1/threads?project=p_demo&cursor=opaque-open-curve'))

    const reads = fake.requests.filter((item) => item.path === '/threads')
    expect(reads).toHaveLength(1)
    expect(reads[0]?.search.get('project')).toBe('project-a')
    expect(reads[0]?.search.get('cursor')).toBe('opaque-open-curve')
  })

  it('reconciles a re-keyed harness project before listing threads', async () => {
    const rekeyed: ClaraHarnessProject = { ...PROJECT, id: 'project-b' }
    const fake = fakeHarness({
      projects: [PROJECT, rekeyed],
      locationProjectID: 'project-b',
    })
    fake.links.set('p_demo', ['project-a'])
    fake.threads.set('project-b', [thread('s1', 'project-b', 10)])
    const api = createTestApi(fake.harness)

    const response = await api.fetch(request('/v1/threads?project=p_demo&archived=false&limit=50'))
    expect(response.status).toBe(200)
    const body = (await response.json()) as { data: ClaraThread[] }

    expect(body.data.map((item) => item.id)).toEqual([publicThreadID('harness-a', 's1')])
    expect(fake.links.get('p_demo')).toContain('project-b')
    expect(fake.requests.some((item) => item.path === '/locations')).toBe(true)
    expect(
      fake.requests.some(
        (item) => item.path === '/threads' && item.search.get('project') === 'project-b'
      )
    ).toBe(true)
  })

  it('reconciles sibling records when the current record lists no threads', async () => {
    const rekeyed: ClaraHarnessProject = { ...PROJECT, id: 'project-b' }
    const fake = fakeHarness({ projects: [PROJECT, rekeyed] })
    fake.links.set('p_demo', ['project-a'])
    fake.threads.set('project-b', [thread('s1', 'project-b', 10)])
    const api = createTestApi(fake.harness)

    const response = await api.fetch(request('/v1/threads?project=p_demo&archived=false&limit=50'))
    expect(response.status).toBe(200)
    const body = (await response.json()) as { data: ClaraThread[] }

    expect(body.data.map((item) => item.id)).toEqual([publicThreadID('harness-a', 's1')])
    expect(fake.links.get('p_demo')).toContain('project-b')
  })

  it('scans harness pages until the archived page fills', async () => {
    const archived = new Set(Array.from({ length: 20 }, (_, index) => `s${index + 41}`))
    const fake = fakeHarness({ paged: true, archived })
    fake.links.set('p_demo', ['project-a'])
    fake.threads.set(
      'project-a',
      Array.from({ length: 60 }, (_, index) => thread(`s${index + 1}`, 'project-a', 60 - index))
    )
    const api = createTestApi(fake.harness)

    const response = await api.fetch(request('/v1/threads?project=p_demo&archived=true&limit=20'))
    expect(response.status).toBe(200)
    const body = (await response.json()) as {
      data: ClaraThread[]
      cursor: { next: string | null }
    }

    expect(body.data).toHaveLength(20)
    expect(body.data.every((item) => item.time.archived !== undefined)).toBe(true)
    expect(body.cursor.next).toBeNull()
    const reads = fake.requests.filter((item) => item.path === '/threads')
    expect(reads).toHaveLength(3)
    expect(reads.map((item) => item.search.get('cursor'))).toEqual([null, 'offset:20', 'offset:40'])
  })

  it('resumes an archived scan from the cursor when the bound is reached', async () => {
    const archived = new Set(Array.from({ length: 20 }, (_, index) => `s${index + 521}`))
    const fake = fakeHarness({ paged: true, archived })
    fake.links.set('p_demo', ['project-a'])
    fake.threads.set(
      'project-a',
      Array.from({ length: 540 }, (_, index) => thread(`s${index + 1}`, 'project-a', 540 - index))
    )
    const api = createTestApi(fake.harness)

    const first = await api.fetch(request('/v1/threads?project=p_demo&archived=true&limit=20'))
    const firstBody = (await first.json()) as {
      data: ClaraThread[]
      cursor: { next: string | null }
    }
    expect(firstBody.data).toEqual([])
    expect(firstBody.cursor.next).toBe('offset:500')

    const second = await api.fetch(
      request(
        `/v1/threads?project=p_demo&archived=true&limit=20&cursor=${encodeURIComponent(firstBody.cursor.next!)}`
      )
    )
    const secondBody = (await second.json()) as {
      data: ClaraThread[]
      cursor: { next: string | null }
    }
    expect(secondBody.data).toHaveLength(20)
    expect(secondBody.cursor.next).toBeNull()
  })

  it('syncs a project workspace from the harness location before failing', async () => {
    const fake = fakeHarness({ projects: [PROJECT] })
    fake.threads.set('project-a', [thread('s1', 'project-a', 10)])
    const api = createTestApi(fake.harness)

    const response = await api.fetch(request('/v1/threads?project=p_demo'))

    expect(response.status).toBe(200)
    const body = (await response.json()) as { data: ClaraThread[] }
    expect(body.data.map((item) => item.id)).toEqual([publicThreadID('harness-a', 's1')])
    expect(fake.requests[0]?.path).toBe('/locations')
    expect(fake.requests[0]?.search.get('directory')).toBe('/repo/demo')
    expect(fake.requests.some((item) => item.search.get('project') === 'p_demo')).toBe(false)
  })

  it('returns project_unmapped instead of an empty list when no record exists', async () => {
    const fake = fakeHarness()
    const api = createTestApi(fake.harness)

    const response = await api.fetch(request('/v1/threads?project=p_missing'))

    expect(response.status).toBe(409)
    const body = (await response.json()) as { error: { code: string } }
    expect(body.error.code).toBe('project_unmapped')
    expect(fake.requests.some((item) => item.search.get('project') === 'p_missing')).toBe(false)
  })

  it('merges worktrees across every linked record', async () => {
    const fake = fakeHarness()
    fake.links.set('p_demo', ['project-a', 'project-b'])
    const api = createTestApi(fake.harness)

    const response = await api.fetch(request('/v1/worktrees?project=p_demo'))

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual([{ directory: '/repo/demo', strategy: 'project-a' }])
    expect(
      fake.requests
        .filter((item) => item.path === '/worktrees')
        .map((item) => item.search.get('projectID'))
    ).toEqual(['project-a', 'project-b'])
  })
})

describe('mergeThreadPages', () => {
  it('orders ascending and keeps both records cursors', () => {
    const pages: ThreadPage[] = [
      {
        harnessID: 'harness-a',
        harnessProjectID: 'a',
        data: [thread('s2', 'a', 20)],
        cursor: { previous: null, next: 'a-next' },
      },
      {
        harnessID: 'harness-a',
        harnessProjectID: 'b',
        data: [thread('s1', 'b', 10)],
        cursor: { previous: null, next: null },
      },
    ]

    const merged = mergeThreadPages(pages, 'asc')

    expect(merged.data.map((item) => item.id)).toEqual(['s1', 's2'])
    expect(decodeMergedThreadCursor(merged.cursor.next ?? undefined)).toEqual({
      v: 2,
      projects: { 'harness-a:a': 'a-next', 'harness-a:b': null },
    })
  })
})
