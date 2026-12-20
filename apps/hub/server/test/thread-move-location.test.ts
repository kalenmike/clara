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
import { SpaceStore, type ProjectLocationState, type ProjectState } from '../src/spaces/store.ts'
import { closeDatabase, openDatabase, type ClaraDatabase } from '../src/store/database.ts'

const HARNESS = 'harness-a'
const OTHER_HARNESS = 'harness-b'
const TOKEN = 'secret'
const cleanups: Array<() => void> = []

afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup()
})

function adapterThread(id: string, harnessProjectID: string, directory: string): ClaraThread {
  return {
    id,
    harnessProjectID,
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 100, updated: 200 },
    location: { directory },
  }
}

type RecordedRequest = {
  harnessID: string
  method: string
  path: string
  body?: unknown
}

type MoveError = {
  status: number
  code: string
  message: string
}

class FakeHarness {
  online = true
  readonly requests: RecordedRequest[] = []
  readonly threads = new Map<string, ClaraThread>()
  readonly metadata: HarnessMetadataStore
  readonly spaces: SpaceStore
  readonly manager: HarnessManager
  moveError?: MoveError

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
      this.connection(OTHER_HARNESS) as HarnessConnection,
    ]
  }

  connection(harnessID: string): HarnessConnection | undefined {
    if (harnessID !== HARNESS && harnessID !== OTHER_HARNESS) return undefined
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
    const move = /^\/threads\/([^/]+)\/move$/.exec(input.path)
    if (input.method === 'POST' && move) {
      if (this.moveError) {
        return Response.json(
          { error: { code: this.moveError.code, message: this.moveError.message } },
          { status: this.moveError.status }
        )
      }
      const key = `${harnessID}:${decodeURIComponent(move[1]!)}`
      const thread = this.threads.get(key)
      if (!thread) {
        return Response.json(
          { error: { code: 'not_found', message: 'not found' } },
          { status: 404 }
        )
      }
      const directory = (body as { directory: string }).directory
      this.threads.set(key, { ...thread, location: { directory } })
      return new Response(null, { status: 204 })
    }
    if (input.method === 'GET' && input.path === '/threads') {
      const search = new URLSearchParams(
        input.search?.startsWith('?') ? input.search.slice(1) : input.search
      )
      const project = search.get('project')
      const data = [...this.threads.entries()]
        .filter(([key]) => key.startsWith(`${harnessID}:`))
        .map(([, thread]) => thread)
        .filter((thread) => !project || thread.harnessProjectID === project)
        .map((thread) => structuredClone(thread))
      return Response.json({ data, cursor: { previous: null, next: null } })
    }
    const detail = /^\/threads\/([^/]+)$/.exec(input.path)
    if (input.method === 'GET' && detail) {
      const thread = this.threads.get(`${harnessID}:${decodeURIComponent(detail[1]!)}`)
      if (thread) return Response.json(structuredClone(thread))
      return Response.json({ error: { code: 'not_found', message: 'not found' } }, { status: 404 })
    }
    return Response.json({ error: { code: 'not_found', message: 'not found' } }, { status: 404 })
  }
}

function createFixture() {
  const dir = mkdtempSync(join(tmpdir(), 'clara-thread-move-location-'))
  const db: ClaraDatabase = openDatabase(join(dir, 'clara.db'))
  const insertIdentity = db.prepare(
    `INSERT INTO harness_identities (harness_id, kind, first_seen_at, last_seen_at)
     VALUES (?, 'opencode', 1, 1)`
  )
  insertIdentity.run(HARNESS)
  insertIdentity.run(OTHER_HARNESS)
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

function seedThread(
  fixture: Fixture,
  input: {
    spaceID: string
    project: ProjectState
    location: ProjectLocationState
    directory: string
    harnessProjectID?: string
  }
): { publicID: string; harnessID: string; threadID: string } {
  const threadID = 'ses_move'
  const thread = adapterThread(threadID, input.harnessProjectID ?? 'hp-demo', input.directory)
  const overlaid = fixture.metadata.overlayThread(HARNESS, thread, undefined, {
    spaceID: input.spaceID,
    projectID: input.project.id,
    locationID: input.location.id,
  })
  if (!overlaid.publicID) throw new Error('expected a public thread ID')
  fixture.fake.threads.set(`${HARNESS}:${threadID}`, thread)
  return { publicID: overlaid.publicID, harnessID: HARNESS, threadID }
}

async function moveThread(fixture: Fixture, publicID: string, directory: string) {
  return fixture.api.fetch(post(`/v1/threads/${encodeURIComponent(publicID)}/move`, { directory }))
}

describe('thread move location sync', () => {
  it('updates the stored location for a second registered location and overlays it', async () => {
    const fixture = createFixture()
    const space = fixture.spaces.create({ name: 'Demo' })
    const main = fixture.spaces.addProject(space.id, {
      harnessID: HARNESS,
      directory: '/repo/main',
      canonical: '/real/repo/main',
    })
    const project = fixture.spaces.projectState(main.projectID)
    if (!project) throw new Error('expected project')
    const second = fixture.spaces.addProject(space.id, {
      harnessID: HARNESS,
      directory: '/repo/second',
      canonical: '/real/repo/second',
      projectID: project.id,
    })
    const thread = seedThread(fixture, {
      spaceID: space.id,
      project,
      location: main,
      directory: '/repo/main',
    })

    const response = await moveThread(fixture, thread.publicID, '/repo/second')

    expect(response.status).toBe(204)
    expect(
      fixture.fake.requests.find((item) => item.path === `/threads/${thread.threadID}/move`)
    ).toMatchObject({
      harnessID: HARNESS,
      method: 'POST',
      body: { directory: '/repo/second' },
    })
    expect(fixture.spaces.threadLocation(HARNESS, thread.threadID)).toEqual({
      spaceID: space.id,
      projectID: project.id,
      locationID: second.id,
    })

    const detail = await fixture.api.fetch(
      request(`/v1/threads/${encodeURIComponent(thread.publicID)}`)
    )
    expect(detail.status).toBe(200)
    expect(await detail.json()).toMatchObject({
      id: thread.publicID,
      spaceID: space.id,
      projectID: project.id,
      locationID: second.id,
      location: { directory: '/repo/second' },
    })

    const list = await fixture.api.fetch(
      request(`/v1/threads?project=${encodeURIComponent(project.id)}`)
    )
    expect(list.status).toBe(200)
    const listBody = (await list.json()) as {
      data: Array<ClaraThread & { locationID?: string }>
    }
    expect(listBody.data).toEqual([
      expect.objectContaining({
        id: thread.publicID,
        spaceID: space.id,
        projectID: project.id,
        locationID: second.id,
      }),
    ])
  })

  it('matches a registered location by its stored canonical directory', async () => {
    const fixture = createFixture()
    const space = fixture.spaces.create({ name: 'Demo' })
    const main = fixture.spaces.addProject(space.id, {
      harnessID: HARNESS,
      directory: '/repo/main',
      canonical: '/real/repo/main',
    })
    const project = fixture.spaces.projectState(main.projectID)
    if (!project) throw new Error('expected project')
    const second = fixture.spaces.addProject(space.id, {
      harnessID: HARNESS,
      directory: '/repo/second',
      canonical: '/real/repo/second',
      projectID: project.id,
    })
    const thread = seedThread(fixture, {
      spaceID: space.id,
      project,
      location: main,
      directory: '/repo/main',
    })

    const response = await moveThread(fixture, thread.publicID, '/real/repo/second')

    expect(response.status).toBe(204)
    expect(fixture.spaces.threadLocation(HARNESS, thread.threadID)).toEqual({
      spaceID: space.id,
      projectID: project.id,
      locationID: second.id,
    })
  })

  it('leaves the stored home unchanged when moving into an unregistered worktree', async () => {
    const fixture = createFixture()
    const space = fixture.spaces.create({ name: 'Demo' })
    const main = fixture.spaces.addProject(space.id, {
      harnessID: HARNESS,
      directory: '/repo/main',
    })
    const project = fixture.spaces.projectState(main.projectID)
    if (!project) throw new Error('expected project')
    const second = fixture.spaces.addProject(space.id, {
      harnessID: HARNESS,
      directory: '/repo/second',
      projectID: project.id,
    })
    const thread = seedThread(fixture, {
      spaceID: space.id,
      project,
      location: main,
      directory: '/repo/main-worktree',
    })

    // Moving from an unregistered worktree onto the main location keeps main.
    const toMain = await moveThread(fixture, thread.publicID, '/repo/main')
    expect(toMain.status).toBe(204)
    expect(fixture.spaces.threadLocation(HARNESS, thread.threadID)).toEqual({
      spaceID: space.id,
      projectID: project.id,
      locationID: main.id,
    })

    const toSecond = await moveThread(fixture, thread.publicID, '/repo/second')
    expect(toSecond.status).toBe(204)
    expect(fixture.spaces.threadLocation(HARNESS, thread.threadID)).toEqual({
      spaceID: space.id,
      projectID: project.id,
      locationID: second.id,
    })

    // Moving away from a registered Location into an unregistered path keeps it.
    const toWorktree = await moveThread(fixture, thread.publicID, '/repo/unregistered-worktree')
    expect(toWorktree.status).toBe(204)
    expect(fixture.spaces.threadLocation(HARNESS, thread.threadID)).toEqual({
      spaceID: space.id,
      projectID: project.id,
      locationID: second.id,
    })

    const detail = await fixture.api.fetch(
      request(`/v1/threads/${encodeURIComponent(thread.publicID)}`)
    )
    expect(detail.status).toBe(200)
    expect(await detail.json()).toMatchObject({
      spaceID: space.id,
      projectID: project.id,
      locationID: second.id,
      location: { directory: '/repo/unregistered-worktree' },
    })
  })

  it('does not adopt a location from another project or harness', async () => {
    const fixture = createFixture()
    const space = fixture.spaces.create({ name: 'Demo' })
    const main = fixture.spaces.addProject(space.id, {
      harnessID: HARNESS,
      directory: '/repo/main',
    })
    const project = fixture.spaces.projectState(main.projectID)
    if (!project) throw new Error('expected project')
    fixture.spaces.addProject(space.id, {
      harnessID: HARNESS,
      directory: '/repo/other-project',
    })
    fixture.spaces.addProject(space.id, {
      harnessID: OTHER_HARNESS,
      directory: '/repo/other-harness',
      projectID: project.id,
    })
    const thread = seedThread(fixture, {
      spaceID: space.id,
      project,
      location: main,
      directory: '/repo/main',
    })

    const crossProject = await moveThread(fixture, thread.publicID, '/repo/other-project')
    expect(crossProject.status).toBe(204)
    expect(fixture.spaces.threadLocation(HARNESS, thread.threadID)).toEqual({
      spaceID: space.id,
      projectID: project.id,
      locationID: main.id,
    })

    const crossHarness = await moveThread(fixture, thread.publicID, '/repo/other-harness')
    expect(crossHarness.status).toBe(204)
    expect(fixture.spaces.threadLocation(HARNESS, thread.threadID)).toEqual({
      spaceID: space.id,
      projectID: project.id,
      locationID: main.id,
    })
  })

  it('leaves the stored home unchanged when the adapter move fails', async () => {
    const fixture = createFixture()
    const space = fixture.spaces.create({ name: 'Demo' })
    const main = fixture.spaces.addProject(space.id, {
      harnessID: HARNESS,
      directory: '/repo/main',
    })
    const project = fixture.spaces.projectState(main.projectID)
    if (!project) throw new Error('expected project')
    const second = fixture.spaces.addProject(space.id, {
      harnessID: HARNESS,
      directory: '/repo/second',
      projectID: project.id,
    })
    const thread = seedThread(fixture, {
      spaceID: space.id,
      project,
      location: main,
      directory: '/repo/main',
    })
    fixture.fake.moveError = {
      status: 409,
      code: 'move_rejected',
      message: 'The adapter rejected the move',
    }

    const response = await moveThread(fixture, thread.publicID, '/repo/second')

    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({
      error: { code: 'move_rejected', message: 'The adapter rejected the move' },
    })
    expect(fixture.spaces.threadLocation(HARNESS, thread.threadID)).toEqual({
      spaceID: space.id,
      projectID: project.id,
      locationID: main.id,
    })
    expect(fixture.spaces.location(second.id)).toBeDefined()
  })
})
