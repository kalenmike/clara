import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { ClaraThread } from '@clara/api-contract'
import { createApiApp } from '../src/api/app.ts'
import type { ApiDependencies } from '../src/api/context.ts'
import { HarnessMetadataStore } from '../src/harness/metadata.ts'
import type { HarnessManager } from '../src/harness/manager.ts'
import type { HarnessConnection, HarnessRequestInput } from '../src/harness/types.ts'
import { SpaceStore } from '../src/spaces/store.ts'
import { closeDatabase, openDatabase, type ClaraDatabase } from '../src/store/database.ts'

const HARNESS = 'harness-a'
const TOKEN = 'secret'
const cleanups: Array<() => void> = []

afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup()
})

function adapterThread(id: string, harnessProjectID: string, directory = '/repo/demo') {
  return {
    id,
    harnessProjectID,
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 100, updated: 200 },
    location: { directory },
  } satisfies ClaraThread
}

type RecordedRequest = {
  harnessID: string
  method: string
  path: string
  body?: unknown
}

class FakeHarness {
  online = true
  readonly requests: RecordedRequest[] = []
  readonly threads = new Map<string, ClaraThread>()
  readonly metadata: HarnessMetadataStore
  readonly spaces: SpaceStore
  readonly manager: HarnessManager
  onCreate?: () => ClaraThread

  constructor(metadata: HarnessMetadataStore, spaces: SpaceStore) {
    this.metadata = metadata
    this.spaces = spaces
    this.manager = this as unknown as HarnessManager
  }

  configured = true
  generation = 1
  lastError = undefined
  harnessId = HARNESS
  readonly active = this.connection(HARNESS)

  list(): HarnessConnection[] {
    return [
      this.connection(HARNESS) as HarnessConnection,
      this.connection('harness-b') as HarnessConnection,
    ]
  }

  connection(harnessID: string): HarnessConnection | undefined {
    if (harnessID !== HARNESS && harnessID !== 'harness-b') return undefined
    return {
      id: `connection-${harnessID}`,
      harnessId: harnessID,
      adapterId: `adapter-${harnessID}`,
      kind: 'opencode',
      label: harnessID,
      transport: 'local',
      online: this.online,
      capabilities: {},
      credentialConfigured: true,
      createdAt: 1,
      updatedAt: 1,
    }
  }

  overlayThread(
    harnessID: string,
    thread: ClaraThread,
    scope?: { spaceID?: string; projectID?: string },
    hint?: { spaceID?: string; projectID: string; locationID?: string }
  ) {
    return this.metadata.overlayThread(harnessID, thread, scope, hint)
  }

  publicThread(harnessID: string, thread: ClaraThread): ClaraThread {
    const harnessThreadID = thread.harnessThreadID ?? thread.id
    const publicID =
      (thread as { publicID?: string }).publicID ??
      this.metadata.publicIdForThread(harnessID, harnessThreadID) ??
      this.metadata.ensureThread(harnessID, harnessThreadID)
    return { ...thread, id: publicID, harnessThreadID }
  }

  async requestFor(harnessID: string, input: HarnessRequestInput): Promise<Response> {
    const body = input.body === undefined ? undefined : (JSON.parse(input.body) as unknown)
    this.requests.push({
      harnessID,
      method: input.method ?? 'GET',
      path: input.path,
      ...(body === undefined ? {} : { body }),
    })
    const search = new URLSearchParams(
      input.search?.startsWith('?') ? input.search.slice(1) : input.search
    )
    if (input.method === 'POST' && input.path === '/threads') {
      const created = this.onCreate?.() ?? adapterThread('ses_created', 'global')
      this.threads.set(created.id, created)
      return Response.json(created)
    }
    if (input.method === 'GET' && input.path === '/threads') {
      const project = search.get('project')
      const data = [...this.threads.values()]
        .filter((thread) => !project || thread.harnessProjectID === project)
        .map((thread) => structuredClone(thread))
      return Response.json({ data, cursor: { previous: null, next: null } })
    }
    const detail = /^\/threads\/([^/]+)$/.exec(input.path)
    if (input.method === 'GET' && detail) {
      const thread = this.threads.get(decodeURIComponent(detail[1]!))
      if (thread) return Response.json(structuredClone(thread))
      return Response.json({ error: { code: 'not_found', message: 'not found' } }, { status: 404 })
    }
    return Response.json({ error: { code: 'not_found', message: 'not found' } }, { status: 404 })
  }
}

function createFixture() {
  const dir = mkdtempSync(join(tmpdir(), 'clara-thread-project-hint-'))
  const db: ClaraDatabase = openDatabase(join(dir, 'clara.db'))
  const insertIdentity = db.prepare(
    `INSERT INTO harness_identities (harness_id, kind, first_seen_at, last_seen_at)
     VALUES (?, 'opencode', 1, 1)`
  )
  insertIdentity.run(HARNESS)
  insertIdentity.run('harness-b')
  const spaces = new SpaceStore(db)
  const metadata = new HarnessMetadataStore(db, spaces)
  const fake = new FakeHarness(metadata, spaces)
  const deps: ApiDependencies = {
    harness: fake.manager,
    info: { version: '0.1.0', protocol: 1 },
    startedAt: 1000,
    canAccess: () => true,
    sessionCount: () => 0,
    log: () => undefined,
  }
  cleanups.push(() => {
    closeDatabase(db)
    rmSync(dir, { recursive: true, force: true })
  })
  return {
    api: createApiApp(deps, { token: TOKEN }),
    db,
    fake,
    metadata,
    spaces,
  }
}

type Fixture = ReturnType<typeof createFixture>

function addLocation(
  fixture: Fixture,
  spaceID: string,
  directory = '/repo/demo',
  harnessID = HARNESS
) {
  const location = fixture.spaces.addProject(spaceID, { harnessID, directory })
  const project = fixture.spaces.projectState(location.projectID)
  if (!project) throw new Error('expected project')
  return { location, project }
}

function request(path: string, init: RequestInit = {}): Request {
  return new Request(`http://clara.local${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${TOKEN}`,
      'content-type': 'application/json',
      ...init.headers,
    },
  })
}

function post(path: string, body: unknown): Request {
  return request(path, { method: 'POST', body: JSON.stringify(body) })
}

async function createHintedThread(
  fixture: Fixture,
  body: Record<string, unknown>
): Promise<{ response: Response; thread: ClaraThread & { locationID?: string } }> {
  const response = await fixture.api.fetch(post('/v1/threads', body))
  const thread = (await response.json()) as ClaraThread & { locationID?: string }
  return { response, thread }
}

describe('thread create project hints', () => {
  it('binds a global adapter record to the chosen project and lists it in scope', async () => {
    const fixture = createFixture()
    const space = fixture.spaces.create({ name: 'Demo' })
    const { location, project } = addLocation(fixture, space.id)
    fixture.fake.onCreate = () => adapterThread('ses_global', 'global', '/repo/demo-worktree')

    const { response, thread } = await createHintedThread(fixture, {
      harnessID: HARNESS,
      spaceID: space.id,
      projectID: project.id,
      locationID: location.id,
      title: 'Forwarded thread',
      location: { directory: '/repo/demo-worktree' },
    })

    expect(response.status).toBe(200)
    expect(thread).toMatchObject({
      harnessThreadID: 'ses_global',
      spaceID: space.id,
      projectID: project.id,
      locationID: location.id,
    })

    // Hub-owned hints never reach the adapter.
    const createRequest = fixture.fake.requests.find((item) => item.path === '/threads')
    expect(createRequest?.method).toBe('POST')
    expect(createRequest?.body).toEqual({
      title: 'Forwarded thread',
      location: { directory: '/repo/demo-worktree' },
    })
    expect(fixture.spaces.threadLocation(HARNESS, 'ses_global')).toEqual({
      spaceID: space.id,
      projectID: project.id,
      locationID: location.id,
    })

    const bySpace = await fixture.api.fetch(
      request(`/v1/threads?space=${encodeURIComponent(space.id)}`)
    )
    expect(bySpace.status).toBe(200)
    const spaceBody = (await bySpace.json()) as { data: ClaraThread[] }
    expect(spaceBody.data).toEqual([
      expect.objectContaining({
        id: thread.id,
        harnessID: HARNESS,
        harnessThreadID: 'ses_global',
        spaceID: space.id,
        projectID: project.id,
      }),
    ])

    const byProject = await fixture.api.fetch(
      request(`/v1/threads?project=${encodeURIComponent(project.id)}`)
    )
    expect(byProject.status).toBe(200)
    const projectBody = (await byProject.json()) as { data: ClaraThread[] }
    expect(projectBody.data.map((item) => item.id)).toEqual([thread.id])
  })

  it('claims an unlinked non-global harness record for the chosen project', async () => {
    const fixture = createFixture()
    const space = fixture.spaces.create({ name: 'Demo' })
    const { location, project } = addLocation(fixture, space.id)
    fixture.fake.onCreate = () => adapterThread('ses_rekeyed', 'hp-rekeyed', '/repo/worktree')

    const { response, thread } = await createHintedThread(fixture, {
      harnessID: HARNESS,
      spaceID: space.id,
      projectID: project.id,
      locationID: location.id,
      location: { directory: '/repo/worktree' },
    })

    expect(response.status).toBe(200)
    expect(thread).toMatchObject({
      harnessThreadID: 'ses_rekeyed',
      spaceID: space.id,
      projectID: project.id,
      locationID: location.id,
    })
    expect(fixture.spaces.linkForHarnessProject(HARNESS, 'hp-rekeyed', space.id)).toMatchObject({
      project_id: project.id,
      location_id: location.id,
      space_id: space.id,
    })

    const bySpace = await fixture.api.fetch(
      request(`/v1/threads?space=${encodeURIComponent(space.id)}`)
    )
    expect(bySpace.status).toBe(200)
    const body = (await bySpace.json()) as { data: ClaraThread[] }
    expect(body.data).toEqual([
      expect.objectContaining({
        id: thread.id,
        harnessThreadID: 'ses_rekeyed',
        spaceID: space.id,
        projectID: project.id,
      }),
    ])
  })

  it('does not steal a harness project link owned by another Clara project', async () => {
    const fixture = createFixture()
    const space = fixture.spaces.create({ name: 'Demo' })
    const first = addLocation(fixture, space.id, '/repo/first')
    const second = addLocation(fixture, space.id, '/repo/second')
    fixture.spaces.linkHarnessProject({
      harnessID: HARNESS,
      harnessProjectID: 'hp-shared',
      spaceID: space.id,
      projectID: first.project.id,
      locationID: first.location.id,
    })
    fixture.fake.onCreate = () => adapterThread('ses_shared', 'hp-shared', '/repo/second-worktree')

    const { response, thread } = await createHintedThread(fixture, {
      harnessID: HARNESS,
      spaceID: space.id,
      projectID: second.project.id,
      locationID: second.location.id,
      location: { directory: '/repo/second-worktree' },
    })

    expect(response.status).toBe(200)
    expect(thread).toMatchObject({
      spaceID: space.id,
      projectID: second.project.id,
      locationID: second.location.id,
    })
    expect(fixture.spaces.linkForHarnessProject(HARNESS, 'hp-shared', space.id)).toMatchObject({
      project_id: first.project.id,
      location_id: first.location.id,
    })
    expect(fixture.spaces.threadLocation(HARNESS, 'ses_shared')).toEqual({
      spaceID: space.id,
      projectID: second.project.id,
      locationID: second.location.id,
    })

    const byProject = await fixture.api.fetch(
      request(`/v1/threads?project=${encodeURIComponent(second.project.id)}`)
    )
    expect(byProject.status).toBe(200)
    const body = (await byProject.json()) as { data: ClaraThread[] }
    expect(body.data).toEqual([
      expect.objectContaining({
        id: thread.id,
        spaceID: space.id,
        projectID: second.project.id,
      }),
    ])
  })

  it('rejects mismatched or unknown hints before calling the adapter', async () => {
    const fixture = createFixture()
    const firstSpace = fixture.spaces.create({ name: 'First' })
    const otherSpace = fixture.spaces.create({ name: 'Other' })
    const first = addLocation(fixture, firstSpace.id, '/repo/first')
    const second = addLocation(fixture, firstSpace.id, '/repo/second')
    const otherHarness = addLocation(fixture, firstSpace.id, '/repo/other-harness', 'harness-b')
    fixture.fake.requests.length = 0

    const cases: Array<{ body: Record<string, unknown>; status: number; code: string }> = [
      {
        body: { harnessID: HARNESS, projectID: 'p_missing' },
        status: 400,
        code: 'invalid_project',
      },
      {
        body: { harnessID: HARNESS, spaceID: otherSpace.id, projectID: first.project.id },
        status: 400,
        code: 'invalid_project',
      },
      {
        body: {
          harnessID: HARNESS,
          projectID: first.project.id,
          locationID: second.location.id,
        },
        status: 400,
        code: 'invalid_location',
      },
      {
        body: { harnessID: HARNESS, projectID: first.project.id, locationID: 'l_missing' },
        status: 400,
        code: 'invalid_location',
      },
      {
        body: {
          harnessID: HARNESS,
          projectID: otherHarness.project.id,
          locationID: otherHarness.location.id,
        },
        status: 409,
        code: 'harness_mismatch',
      },
    ]

    for (const entry of cases) {
      const response = await fixture.api.fetch(post('/v1/threads', entry.body))
      const body = (await response.json()) as { error: { code: string } }
      expect(response.status, JSON.stringify(entry.body)).toBe(entry.status)
      expect(body.error.code).toBe(entry.code)
    }
    expect(fixture.fake.requests).toEqual([])
  })

  it('derives space from the project and harness from the location hint', async () => {
    const fixture = createFixture()
    const space = fixture.spaces.create({ name: 'Demo' })
    const { location, project } = addLocation(fixture, space.id)

    const { response, thread } = await createHintedThread(fixture, {
      projectID: project.id,
      locationID: location.id,
    })

    expect(response.status).toBe(200)
    expect(thread).toMatchObject({
      spaceID: space.id,
      projectID: project.id,
      locationID: location.id,
    })
  })
})
