import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  claraThreadSchema,
  type ClaraEvent,
  type ClaraThread,
  type ClaraThreadMessage,
} from '@clara/api-contract'
import { createApiApp } from '../src/api/app.ts'
import type { ApiDependencies } from '../src/api/context.ts'
import { decodeMergedThreadCursor } from '../src/api/thread-pages.ts'
import type { HarnessEvent } from '../src/harness/events.ts'
import { HarnessMetadataStore } from '../src/harness/metadata.ts'
import type { HarnessManager } from '../src/harness/manager.ts'
import {
  HarnessOfflineError,
  type HarnessConnection,
  type HarnessRequestInput,
} from '../src/harness/types.ts'
import { HistoryService, type HistoryEventSource } from '../src/history/service.ts'
import { TranscriptLogReader } from '../src/history/log/index.ts'
import { HistoryMetadataStore } from '../src/history/store.ts'
import { SpaceStore, type ProjectLocationState } from '../src/spaces/store.ts'
import { closeDatabase, openDatabase } from '../src/store/database.ts'
import { SettingsStore } from '../src/store/settings.ts'

const HARNESS_A = 'harness-a'
const HARNESS_B = 'harness-b'
const TOKEN = 'secret'
const cleanups: Array<() => Promise<void> | void> = []

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
  vi.restoreAllMocks()
})

function user(id: string, created: number, text = id): ClaraThreadMessage {
  return { id, type: 'user', time: { created }, text }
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

type HarnessState = { online: boolean; present: boolean }

class FakeHarness {
  readonly states = new Map<string, HarnessState>([
    [HARNESS_A, { online: true, present: true }],
    [HARNESS_B, { online: true, present: true }],
  ])
  requests: Array<{ harnessID: string; method: string; path: string; search?: string }> = []
  readonly threads = new Map<string, Map<string, ClaraThread>>([
    [HARNESS_A, new Map()],
    [HARNESS_B, new Map()],
  ])
  private readonly messages = new Map<string, ClaraThreadMessage[]>()
  private readonly listeners = new Set<() => void>()
  readonly metadata: HarnessMetadataStore
  readonly spaces: SpaceStore
  readonly manager: HarnessManager

  constructor(metadata: HarnessMetadataStore, spaces: SpaceStore) {
    this.metadata = metadata
    this.spaces = spaces
    this.manager = this as unknown as HarnessManager
  }

  setThread(harnessID: string, thread: ClaraThread): void {
    this.threads.get(harnessID)?.set(thread.id, thread)
  }

  setMessages(harnessID: string, threadID: string, messages: ClaraThreadMessage[]): void {
    this.messages.set(
      `${harnessID}:${threadID}`,
      messages.map((message) => structuredClone(message))
    )
  }

  list(): HarnessConnection[] {
    return [HARNESS_A, HARNESS_B]
      .filter((harnessID) => this.states.get(harnessID)?.present)
      .map((harnessID) => this.connection(harnessID) as HarnessConnection)
  }

  connection(harnessID: string): HarnessConnection | undefined {
    const state = this.states.get(harnessID)
    if (!state?.present) return undefined
    return {
      id: `connection-${harnessID}`,
      harnessId: harnessID,
      adapterId: `adapter-${harnessID}`,
      kind: 'opencode',
      label: `Fake ${harnessID}`,
      transport: 'local',
      online: state.online,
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
    return { ...thread, id: publicID, harnessThreadID }
  }

  async requestFor(harnessID: string, input: HarnessRequestInput): Promise<Response> {
    const state = this.states.get(harnessID)
    if (!state?.present || !state.online) throw new HarnessOfflineError()
    this.requests.push({
      harnessID,
      method: input.method,
      path: input.path,
      ...(input.search ? { search: input.search } : {}),
    })
    const search = new URLSearchParams(
      input.search?.startsWith('?') ? input.search.slice(1) : input.search
    )
    if (input.method === 'GET' && input.path === '/threads') {
      if (search.get('parentID')) {
        return Response.json({ data: [], cursor: { previous: null, next: null } })
      }
      const project = search.get('project')
      let data = [...(this.threads.get(harnessID)?.values() ?? [])]
        .filter((thread) => !project || thread.harnessProjectID === project)
        .map((thread) => structuredClone(thread))
      const term = search.get('search')?.trim().toLowerCase()
      if (term) {
        data = data.filter((thread) =>
          [thread.title, thread.id].some((value) => value?.toLowerCase().includes(term))
        )
      }
      const ascending = search.get('order') === 'asc'
      data.sort((left, right) => {
        const byTime = ascending
          ? left.time.updated - right.time.updated
          : right.time.updated - left.time.updated
        return byTime !== 0 ? byTime : left.id.localeCompare(right.id)
      })
      const limit = Number(search.get('limit') ?? 0)
      const cursor = search.get('cursor')
      const offset = cursor?.startsWith('offset:') ? Number(cursor.slice(7)) : 0
      const page = limit > 0 ? data.slice(offset, offset + limit) : data.slice(offset)
      const next = limit > 0 && offset + limit < data.length ? `offset:${offset + limit}` : null
      return Response.json({ data: page, cursor: { previous: null, next } })
    }
    const detailMatch = /^\/threads\/([^/]+)$/.exec(input.path)
    if (detailMatch && input.method === 'GET') {
      const thread = this.threads.get(harnessID)?.get(decodeURIComponent(detailMatch[1]!))
      if (!thread) {
        return Response.json(
          { error: { code: 'not_found', message: 'not found' } },
          { status: 404 }
        )
      }
      return Response.json({ data: structuredClone(thread) })
    }
    const messagesMatch = /^\/threads\/([^/]+)\/messages$/.exec(input.path)
    if (messagesMatch && input.method === 'GET') {
      const threadID = decodeURIComponent(messagesMatch[1]!)
      let messages = [...(this.messages.get(`${harnessID}:${threadID}`) ?? [])]
      const type = search.get('type')
      if (type) messages = messages.filter((message) => message.type === type)
      const ordered = search.get('order') === 'asc' ? messages : [...messages].reverse()
      return Response.json({ data: ordered, cursor: { previous: null, next: null } })
    }
    const contextMatch = /^\/threads\/([^/]+)\/context$/.exec(input.path)
    if (contextMatch && input.method === 'GET') {
      return Response.json(
        this.messages.get(`${harnessID}:${decodeURIComponent(contextMatch[1]!)}`) ?? []
      )
    }
    return Response.json({ error: { code: 'not_found', message: 'not found' } }, { status: 404 })
  }
}

function createFixture(options: { history?: boolean } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'clara-thread-list-saved-merge-'))
  const db = openDatabase(join(dir, 'clara.db'))
  const insertHarness = db.prepare(
    `INSERT INTO harness_identities (harness_id, kind, first_seen_at, last_seen_at)
     VALUES (?, 'opencode', 1, 1)`
  )
  insertHarness.run(HARNESS_A)
  insertHarness.run(HARNESS_B)
  const settings = new SettingsStore(db)
  if (options.history) settings.setHistoryEnabled(true)
  const spaces = new SpaceStore(db)
  const metadata = new HarnessMetadataStore(db, spaces)
  const fake = new FakeHarness(metadata, spaces)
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
    history: () => service,
    log: () => undefined,
  }
  return {
    api: createApiApp(deps, { token: TOKEN }),
    db,
    fake,
    metadata,
    service,
    spaces,
  }
}

type Fixture = ReturnType<typeof createFixture>

function request(path: string): Request {
  return new Request(`http://clara.local${path}`, {
    headers: { authorization: `Bearer ${TOKEN}` },
  })
}

function linkHarness(
  fixture: Fixture,
  spaceID: string,
  harnessID: string,
  harnessProjectID = `hp-${harnessID}`,
  directory = '/repo/demo',
  projectID?: string
): ProjectLocationState {
  const location = fixture.spaces.addProject(spaceID, {
    harnessID,
    directory,
    ...(projectID ? { projectID } : {}),
  })
  fixture.spaces.linkHarnessProject({
    harnessID,
    harnessProjectID,
    spaceID,
    projectID: location.projectID,
    locationID: location.id,
  })
  return { ...location, canonical: directory }
}

function addThread(
  fixture: Fixture,
  input: {
    harnessID: string
    adapterID: string
    spaceID: string
    location: ProjectLocationState
    harnessProjectID?: string
    title?: string
    created?: number
    updated?: number
    live?: boolean
    parentID?: string
    fork?: ClaraThread['fork']
    messages?: ClaraThreadMessage[]
  }
) {
  const harnessProjectID = input.harnessProjectID ?? `hp-${input.harnessID}`
  const created = input.created ?? 100
  const updated = input.updated ?? 200
  const publicID = fixture.metadata.ensureThread(
    input.harnessID,
    input.adapterID,
    input.spaceID,
    input.location.projectID,
    input.location.id,
    {
      ...(input.title ? { adapterTitle: input.title } : {}),
      harnessProjectID,
      createdAt: created,
      updatedAt: updated,
    }
  )
  const thread: ClaraThread = {
    id: input.adapterID,
    ...(input.parentID ? { parentID: input.parentID } : {}),
    ...(input.fork ? { fork: input.fork } : {}),
    ...(input.title ? { title: input.title } : {}),
    harnessProjectID,
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created, updated },
    location: { directory: input.location.directory },
  }
  if (input.live !== false) fixture.fake.setThread(input.harnessID, thread)
  fixture.fake.setMessages(
    input.harnessID,
    input.adapterID,
    input.messages ?? [user('u1', created, input.title ?? input.adapterID)]
  )
  return { publicID, thread, harnessProjectID }
}

function setOnline(fixture: Fixture, harnessID: string, online: boolean): void {
  const state = fixture.fake.states.get(harnessID)
  if (state) state.online = online
}

async function captureAll(fixture: Fixture): Promise<void> {
  fixture.service.start()
  await fixture.service.flush()
}

describe('saved thread stream merged into scoped lists', () => {
  it('merges one online adapter and one offline adapter in the same space and project', async () => {
    const fixture = createFixture({ history: true })
    const space = fixture.spaces.create({ name: 'Mixed Space' })
    const locationA = linkHarness(fixture, space.id, HARNESS_A)
    const locationB = linkHarness(
      fixture,
      space.id,
      HARNESS_B,
      undefined,
      undefined,
      locationA.projectID
    )
    expect(locationA.projectID).toBe(locationB.projectID)
    const live = addThread(fixture, {
      harnessID: HARNESS_A,
      adapterID: 'ses_live_a',
      spaceID: space.id,
      location: locationA,
      title: 'Live A',
      updated: 300,
    })
    const saved = addThread(fixture, {
      harnessID: HARNESS_B,
      adapterID: 'ses_saved_b',
      spaceID: space.id,
      location: locationB,
      title: 'Saved B',
      updated: 200,
      live: false,
    })
    await captureAll(fixture)
    setOnline(fixture, HARNESS_B, false)

    for (const scope of [
      `/v1/threads?space=${encodeURIComponent(space.id)}&archived=false&limit=50`,
      `/v1/threads?project=${encodeURIComponent(locationA.projectID)}&archived=false&limit=50`,
    ]) {
      const response = await fixture.api.fetch(request(scope))
      expect(response.status).toBe(200)
      const body = (await response.json()) as {
        data: ClaraThread[]
        harnesses: Array<{ harnessID: string; online: boolean; ok: boolean; code?: string }>
      }
      expect(body.data.map((thread) => thread.id)).toEqual([live.publicID, saved.publicID])
      expect(body.data[0]).toMatchObject({ id: live.publicID })
      expect(body.data[0]?.saved).toBeUndefined()
      expect(body.data[1]).toMatchObject({
        id: saved.publicID,
        saved: true,
        title: 'Saved B',
        history: { source: 'log', status: 'ready' },
      })
      expect(body.data[1]?.signals).toBeUndefined()
      expect(body.harnesses.find((item) => item.harnessID === HARNESS_A)).toMatchObject({
        online: true,
        ok: true,
      })
      expect(body.harnesses.find((item) => item.harnessID === HARNESS_B)).toMatchObject({
        online: false,
        ok: false,
        code: 'harness_offline',
      })
    }
  })

  it('preserves saved child parentage and forks while an adapter is offline', async () => {
    const fixture = createFixture({ history: true })
    const space = fixture.spaces.create({ name: 'Structure' })
    const location = linkHarness(fixture, space.id, HARNESS_A)
    const parent = addThread(fixture, {
      harnessID: HARNESS_A,
      adapterID: 'ses_structure_parent',
      spaceID: space.id,
      location,
      title: 'Parent',
      updated: 400,
    })
    const child = addThread(fixture, {
      harnessID: HARNESS_A,
      adapterID: 'ses_structure_child',
      spaceID: space.id,
      location,
      title: 'Delegated child',
      updated: 300,
      parentID: 'ses_structure_parent',
    })
    const fork = addThread(fixture, {
      harnessID: HARNESS_A,
      adapterID: 'ses_structure_fork',
      spaceID: space.id,
      location,
      title: 'Forked thread',
      updated: 200,
      parentID: 'ses_structure_parent',
      fork: {
        threadID: 'ses_structure_parent',
        boundary: { type: 'before', messageID: 'm1' },
      },
    })
    await captureAll(fixture)

    // The online list registers structural classification from the adapter.
    const online = await fixture.api.fetch(
      request(`/v1/threads?space=${encodeURIComponent(space.id)}&archived=false`)
    )
    expect(online.status).toBe(200)

    setOnline(fixture, HARNESS_A, false)
    const offline = await fixture.api.fetch(
      request(`/v1/threads?space=${encodeURIComponent(space.id)}&archived=false`)
    )
    expect(offline.status).toBe(200)
    const body = (await offline.json()) as { data: ClaraThread[] }
    const childRow = body.data.find((thread) => thread.id === child.publicID)
    const forkRow = body.data.find((thread) => thread.id === fork.publicID)
    expect(body.data.map((thread) => thread.id).sort()).toEqual(
      [parent.publicID, child.publicID, fork.publicID].sort()
    )
    expect(childRow).toMatchObject({
      id: child.publicID,
      parentID: parent.publicID,
      saved: true,
    })
    expect(childRow?.fork).toBeUndefined()
    expect(forkRow).toMatchObject({
      id: fork.publicID,
      parentID: parent.publicID,
      fork: {
        threadID: parent.publicID,
        boundary: { type: 'through', messageID: '' },
      },
      saved: true,
    })
    expect(claraThreadSchema.parse(childRow)).toMatchObject({
      parentID: parent.publicID,
    })
    expect(claraThreadSchema.parse(forkRow).fork).toBeDefined()

    // The history snapshot keeps classification after the registry row is gone.
    fixture.db
      .prepare('DELETE FROM clara_threads WHERE id IN (?, ?)')
      .run(child.publicID, fork.publicID)
    const historyOnly = await fixture.api.fetch(
      request(`/v1/threads?space=${encodeURIComponent(space.id)}&archived=false`)
    )
    expect(historyOnly.status).toBe(200)
    const historyBody = (await historyOnly.json()) as { data: ClaraThread[] }
    expect(historyBody.data.find((thread) => thread.id === child.publicID)).toMatchObject({
      parentID: parent.publicID,
      saved: true,
    })
    expect(historyBody.data.find((thread) => thread.id === child.publicID)?.fork).toBeUndefined()
    expect(historyBody.data.find((thread) => thread.id === fork.publicID)).toMatchObject({
      parentID: parent.publicID,
      fork: { threadID: parent.publicID },
      saved: true,
    })

    const detail = await fixture.api.fetch(
      request(`/v1/threads/${encodeURIComponent(child.publicID)}`)
    )
    expect(detail.status).toBe(200)
    expect(await detail.json()).toMatchObject({
      id: child.publicID,
      parentID: parent.publicID,
      saved: true,
    })
  })

  it('returns offline saved rows when the online adapter returns an empty page', async () => {
    const fixture = createFixture({ history: true })
    const space = fixture.spaces.create({ name: 'Empty Online' })
    const locationA = linkHarness(fixture, space.id, HARNESS_A)
    const locationB = linkHarness(
      fixture,
      space.id,
      HARNESS_B,
      undefined,
      undefined,
      locationA.projectID
    )
    const saved = addThread(fixture, {
      harnessID: HARNESS_B,
      adapterID: 'ses_offline_only',
      spaceID: space.id,
      location: locationB,
      title: 'Offline only',
      live: false,
    })
    expect(locationA.projectID).toBe(locationB.projectID)
    await captureAll(fixture)
    setOnline(fixture, HARNESS_B, false)

    const response = await fixture.api.fetch(
      request(`/v1/threads?space=${encodeURIComponent(space.id)}&archived=false`)
    )
    expect(response.status).toBe(200)
    const body = (await response.json()) as {
      data: ClaraThread[]
      harnesses: Array<{ harnessID: string; online: boolean; ok: boolean }>
    }
    expect(body.data.map((thread) => thread.id)).toEqual([saved.publicID])
    expect(body.data[0]).toMatchObject({
      id: saved.publicID,
      saved: true,
      title: 'Offline only',
    })
    expect(body.harnesses.find((item) => item.harnessID === HARNESS_A)).toMatchObject({
      online: true,
      ok: true,
    })
    expect(body.harnesses.find((item) => item.harnessID === HARNESS_B)).toMatchObject({
      online: false,
      ok: false,
    })
  })

  it('returns saved rows when every adapter in the scope is offline', async () => {
    const fixture = createFixture({ history: true })
    const space = fixture.spaces.create({ name: 'All Offline' })
    const locationA = linkHarness(fixture, space.id, HARNESS_A)
    const locationB = linkHarness(fixture, space.id, HARNESS_B)
    const savedA = addThread(fixture, {
      harnessID: HARNESS_A,
      adapterID: 'ses_saved_a',
      spaceID: space.id,
      location: locationA,
      title: 'Saved A',
      updated: 300,
      live: false,
    })
    const savedB = addThread(fixture, {
      harnessID: HARNESS_B,
      adapterID: 'ses_saved_b',
      spaceID: space.id,
      location: locationB,
      title: 'Saved B',
      updated: 200,
      live: false,
    })
    await captureAll(fixture)
    setOnline(fixture, HARNESS_A, false)
    setOnline(fixture, HARNESS_B, false)

    const response = await fixture.api.fetch(
      request(`/v1/threads?space=${encodeURIComponent(space.id)}&archived=false`)
    )
    expect(response.status).toBe(200)
    const body = (await response.json()) as {
      data: ClaraThread[]
      harnesses: Array<{ harnessID: string; online: boolean; ok: boolean }>
    }
    expect(body.data.map((thread) => thread.id)).toEqual([savedA.publicID, savedB.publicID])
    expect(body.data.every((thread) => thread.saved === true)).toBe(true)
    expect(body.harnesses.map((item) => item.harnessID).sort()).toEqual(
      [HARNESS_A, HARNESS_B].sort()
    )
    expect(body.harnesses.every((item) => !item.online && !item.ok)).toBe(true)
  })

  it('returns an empty list for a Space with no linked locations yet', async () => {
    const fixture = createFixture({ history: true })
    const space = fixture.spaces.create({ name: 'New Space' })

    const response = await fixture.api.fetch(
      request(`/v1/threads?space=${encodeURIComponent(space.id)}&archived=false`)
    )
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ data: [] })
  })

  it('returns an empty 200 with offline statuses when adapters are offline and nothing is saved', async () => {
    const fixture = createFixture({ history: true })
    const space = fixture.spaces.create({ name: 'All Offline Empty' })
    linkHarness(fixture, space.id, HARNESS_A)
    linkHarness(fixture, space.id, HARNESS_B)
    setOnline(fixture, HARNESS_A, false)
    setOnline(fixture, HARNESS_B, false)

    const response = await fixture.api.fetch(
      request(`/v1/threads?space=${encodeURIComponent(space.id)}&archived=false`)
    )
    expect(response.status).toBe(200)
    const body = (await response.json()) as {
      data: ClaraThread[]
      harnesses: Array<{ harnessID: string; online: boolean; ok: boolean; code?: string }>
    }
    expect(body.data).toEqual([])
    expect(body.harnesses).toHaveLength(2)
    expect(body.harnesses).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ harnessID: HARNESS_A, online: false, ok: false }),
        expect.objectContaining({ harnessID: HARNESS_B, online: false, ok: false }),
      ])
    )
  })

  it('deduplicates a live row and its saved copy by public thread ID', async () => {
    const fixture = createFixture({ history: true })
    const space = fixture.spaces.create({ name: 'Duplicate' })
    const location = linkHarness(fixture, space.id, HARNESS_A)
    const live = addThread(fixture, {
      harnessID: HARNESS_A,
      adapterID: 'ses_duplicate',
      spaceID: space.id,
      location,
      title: 'Adapter title',
      updated: 300,
    })
    await captureAll(fixture)

    const response = await fixture.api.fetch(
      request(`/v1/threads?space=${encodeURIComponent(space.id)}&archived=false`)
    )
    expect(response.status).toBe(200)
    const body = (await response.json()) as { data: ClaraThread[] }
    expect(body.data).toHaveLength(1)
    expect(body.data[0]).toMatchObject({
      id: live.publicID,
      title: 'Adapter title',
      harnessID: HARNESS_A,
    })
    expect(body.data[0]?.saved).toBeUndefined()
  })

  it('applies search, archived filtering, order, and limit to saved rows', async () => {
    const fixture = createFixture({ history: true })
    const space = fixture.spaces.create({ name: 'Filters' })
    const location = linkHarness(fixture, space.id, HARNESS_A)
    const alpha = addThread(fixture, {
      harnessID: HARNESS_A,
      adapterID: 'ses_alpha',
      spaceID: space.id,
      location,
      title: 'Alpha Plan',
      updated: 400,
      live: false,
    })
    const beta = addThread(fixture, {
      harnessID: HARNESS_A,
      adapterID: 'ses_beta',
      spaceID: space.id,
      location,
      title: 'Beta Notes',
      updated: 200,
      live: false,
    })
    const gamma = addThread(fixture, {
      harnessID: HARNESS_A,
      adapterID: 'ses_gamma',
      spaceID: space.id,
      location,
      title: 'Gamma Alpha',
      updated: 300,
      live: false,
    })
    const delta = addThread(fixture, {
      harnessID: HARNESS_A,
      adapterID: 'ses_delta',
      spaceID: space.id,
      location,
      title: 'Delta',
      updated: 100,
      live: false,
    })
    fixture.metadata.setArchived(HARNESS_A, 'ses_gamma', true)
    await captureAll(fixture)
    setOnline(fixture, HARNESS_A, false)

    const list = async (query: string) => {
      const response = await fixture.api.fetch(
        request(`/v1/threads?space=${encodeURIComponent(space.id)}${query}`)
      )
      expect(response.status).toBe(200)
      return (await response.json()) as {
        data: ClaraThread[]
        cursor: { next: string | null }
      }
    }

    expect((await list('&search=alpha')).data.map((thread) => thread.id)).toEqual([
      alpha.publicID,
      gamma.publicID,
    ])
    expect((await list('&archived=false')).data.map((thread) => thread.id)).toEqual([
      alpha.publicID,
      beta.publicID,
      delta.publicID,
    ])
    expect((await list('&archived=true')).data.map((thread) => thread.id)).toEqual([gamma.publicID])
    expect((await list('&order=asc')).data.map((thread) => thread.id)).toEqual([
      delta.publicID,
      beta.publicID,
      gamma.publicID,
      alpha.publicID,
    ])

    const first = await list('&order=desc&limit=2')
    expect(first.data.map((thread) => thread.id)).toEqual([alpha.publicID, gamma.publicID])
    const decoded = decodeMergedThreadCursor(first.cursor.next ?? undefined)
    expect(decoded?.saved).toEqual({ updatedAt: 300, threadID: gamma.publicID })
    const second = await list(
      `&order=desc&limit=2&cursor=${encodeURIComponent(first.cursor.next!)}`
    )
    expect(second.data.map((thread) => thread.id)).toEqual([beta.publicID, delta.publicID])
    expect(second.cursor.next).toBeNull()
  })

  it('paginates mixed live and saved rows without duplicates or drops', async () => {
    const fixture = createFixture({ history: true })
    const space = fixture.spaces.create({ name: 'Paging' })
    const locationA = linkHarness(fixture, space.id, HARNESS_A)
    const locationB = linkHarness(
      fixture,
      space.id,
      HARNESS_B,
      undefined,
      undefined,
      locationA.projectID
    )
    const l1 = addThread(fixture, {
      harnessID: HARNESS_A,
      adapterID: 'ses_l1',
      spaceID: space.id,
      location: locationA,
      title: 'Live 1',
      updated: 90,
    })
    const l2 = addThread(fixture, {
      harnessID: HARNESS_A,
      adapterID: 'ses_l2',
      spaceID: space.id,
      location: locationA,
      title: 'Live 2',
      updated: 70,
    })
    const l3 = addThread(fixture, {
      harnessID: HARNESS_A,
      adapterID: 'ses_l3',
      spaceID: space.id,
      location: locationA,
      title: 'Live 3',
      updated: 50,
    })
    const s1 = addThread(fixture, {
      harnessID: HARNESS_A,
      adapterID: 'ses_s1',
      spaceID: space.id,
      location: locationA,
      title: 'Saved 1',
      updated: 80,
      live: false,
    })
    const s2 = addThread(fixture, {
      harnessID: HARNESS_A,
      adapterID: 'ses_s2',
      spaceID: space.id,
      location: locationA,
      title: 'Saved 2',
      updated: 60,
      live: false,
    })
    const b1 = addThread(fixture, {
      harnessID: HARNESS_B,
      adapterID: 'ses_b1',
      spaceID: space.id,
      location: locationB,
      title: 'Saved B1',
      updated: 85,
      live: false,
    })
    const b2 = addThread(fixture, {
      harnessID: HARNESS_B,
      adapterID: 'ses_b2',
      spaceID: space.id,
      location: locationB,
      title: 'Saved B2',
      updated: 55,
      live: false,
    })
    await captureAll(fixture)
    setOnline(fixture, HARNESS_B, false)

    const seen: string[] = []
    let cursor: string | null = null
    let pages = 0
    do {
      const suffix: string = cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''
      const response = await fixture.api.fetch(
        request(`/v1/threads?space=${encodeURIComponent(space.id)}&archived=false&limit=2${suffix}`)
      )
      expect(response.status).toBe(200)
      const body = (await response.json()) as {
        data: ClaraThread[]
        cursor: { next: string | null }
      }
      seen.push(...body.data.map((thread) => thread.id))
      cursor = body.cursor.next
      pages += 1
      expect(pages).toBeLessThan(20)
    } while (cursor)

    const expected = [
      l1.publicID,
      l2.publicID,
      l3.publicID,
      s1.publicID,
      s2.publicID,
      b1.publicID,
      b2.publicID,
    ]
    expect(pages).toBeGreaterThanOrEqual(2)
    expect(seen.slice().sort()).toEqual(expected.slice().sort())
    expect(new Set(seen).size).toBe(seen.length)
  })

  it('lists known hub threads while history capture is disabled', async () => {
    const fixture = createFixture()
    const space = fixture.spaces.create({ name: 'No Capture' })
    const location = linkHarness(fixture, space.id, HARNESS_A)
    const known = addThread(fixture, {
      harnessID: HARNESS_A,
      adapterID: 'ses_known_offline',
      spaceID: space.id,
      location,
      title: 'Known offline',
      live: false,
    })
    setOnline(fixture, HARNESS_A, false)

    const response = await fixture.api.fetch(
      request(`/v1/threads?space=${encodeURIComponent(space.id)}&archived=false`)
    )
    expect(response.status).toBe(200)
    const body = (await response.json()) as { data: ClaraThread[] }
    expect(body.data).toHaveLength(1)
    expect(body.data[0]).toMatchObject({
      id: known.publicID,
      title: 'Known offline',
      saved: true,
      history: { source: 'log', status: 'pending' },
    })
  })

  it('serves mixed lists without transcript reads, manifest reads, or history writes', async () => {
    const fixture = createFixture({ history: true })
    const space = fixture.spaces.create({ name: 'No Disk IO' })
    const locationA = linkHarness(fixture, space.id, HARNESS_A)
    const locationB = linkHarness(fixture, space.id, HARNESS_B)
    addThread(fixture, {
      harnessID: HARNESS_A,
      adapterID: 'ses_spy_live',
      spaceID: space.id,
      location: locationA,
      title: 'Live spy',
      updated: 300,
    })
    addThread(fixture, {
      harnessID: HARNESS_B,
      adapterID: 'ses_spy_saved',
      spaceID: space.id,
      location: locationB,
      title: 'Saved spy',
      updated: 200,
      live: false,
    })
    await captureAll(fixture)
    setOnline(fixture, HARNESS_B, false)
    const beforeRows = fixture.db.prepare('SELECT * FROM history_threads ORDER BY thread_id').all()

    const readSpy = vi.spyOn(TranscriptLogReader.prototype, 'read')
    const listSpy = vi.spyOn(TranscriptLogReader.prototype, 'listThreads')
    const manifestSpy = vi.spyOn(TranscriptLogReader.prototype, 'readManifest')
    const displaySpy = vi.spyOn(HistoryMetadataStore.prototype, 'setDisplayMetadata')

    const response = await fixture.api.fetch(
      request(`/v1/threads?space=${encodeURIComponent(space.id)}&archived=false&limit=10`)
    )
    expect(response.status).toBe(200)
    expect(readSpy).not.toHaveBeenCalled()
    expect(listSpy).not.toHaveBeenCalled()
    expect(manifestSpy).not.toHaveBeenCalled()
    expect(displaySpy).not.toHaveBeenCalled()
    expect(fixture.db.prepare('SELECT * FROM history_threads ORDER BY thread_id').all()).toEqual(
      beforeRows
    )
  })
})
