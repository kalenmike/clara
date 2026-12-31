import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { ClaraEvent, ClaraThread, ClaraThreadMessage } from '@clara/api-contract'
import { createApiApp } from '../src/api/app.ts'
import type { ApiDependencies } from '../src/api/context.ts'
import {
  decodeMergedThreadCursor,
  mergeScopedThreadList,
  type ThreadPage,
} from '../src/api/thread-pages.ts'
import type { HarnessEvent } from '../src/harness/events.ts'
import { HarnessMetadataStore } from '../src/harness/metadata.ts'
import type { HarnessManager } from '../src/harness/manager.ts'
import {
  HarnessOfflineError,
  type HarnessConnection,
  type HarnessRequestInput,
} from '../src/harness/types.ts'
import { HistoryService, type HistoryEventSource } from '../src/history/service.ts'
import { SpaceStore, type ProjectLocationState } from '../src/spaces/store.ts'
import { closeDatabase, openDatabase } from '../src/store/database.ts'
import { SettingsStore } from '../src/store/settings.ts'

const HARNESS_A = 'harness-a'
const HARNESS_B = 'harness-b'
const TOKEN = 'secret'
const cleanups: Array<() => Promise<void> | void> = []

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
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
    return Response.json({ error: { code: 'not_found', message: 'not found' } }, { status: 404 })
  }
}

function createFixture() {
  const dir = mkdtempSync(join(tmpdir(), 'clara-thread-list-saved-pagination-'))
  const db = openDatabase(join(dir, 'clara.db'))
  const insertHarness = db.prepare(
    `INSERT INTO harness_identities (harness_id, kind, first_seen_at, last_seen_at)
     VALUES (?, 'opencode', 1, 1)`
  )
  insertHarness.run(HARNESS_A)
  insertHarness.run(HARNESS_B)
  const settings = new SettingsStore(db)
  settings.setHistoryEnabled(true)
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

async function walkPages(
  fixture: Fixture,
  path: string,
  maxPages = 20
): Promise<{ pages: string[][]; cursors: Array<string | null>; next: string | null }> {
  const pages: string[][] = []
  const cursors: Array<string | null> = []
  let cursor: string | null = null
  for (let count = 0; count < maxPages; count += 1) {
    const separator = path.includes('?') ? '&' : '?'
    const suffix: string = cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''
    const response = await fixture.api.fetch(request(`${path}${separator}${suffix}`))
    expect(response.status).toBe(200)
    const body = (await response.json()) as {
      data: ClaraThread[]
      cursor: { next: string | null }
    }
    pages.push(body.data.map((thread) => thread.id))
    expect(body.cursor.next).not.toBe(cursor)
    cursors.push(cursor)
    cursor = body.cursor.next
    if (!cursor) return { pages, cursors, next: cursor }
  }
  throw new Error(`pagination did not finish within ${maxPages} pages`)
}

function thread(id: string, updated: number, options: { saved?: boolean } = {}): ClaraThread {
  return {
    id,
    harnessProjectID: 'hp',
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: updated, updated },
    location: { directory: '/repo/demo' },
    ...(options.saved ? { saved: true } : {}),
  }
}

function livePage(input: { data: ClaraThread[]; next: string | null }): ThreadPage {
  return {
    harnessID: HARNESS_A,
    harnessProjectID: 'hp',
    data: input.data,
    cursor: { previous: null, next: input.next },
  }
}

describe('merged saved-stream cursor advancement', () => {
  it('advances the saved cursor past rows already seen live and exhausted pages', () => {
    const savedCursor = { updatedAt: 100, threadID: 't1' }
    const merged = mergeScopedThreadList({
      pages: [livePage({ data: [thread('t1', 200)], next: 'live-next' })],
      explicit: [],
      priorSeenLive: [],
      savedPage: {
        data: [thread('t1', 200, { saved: true })],
        nextCursor: savedCursor,
        participated: true,
      },
    })
    expect(merged.data.map((item) => item.id)).toEqual(['t1'])
    expect(merged.data[0]?.saved).toBeUndefined()
    expect(decodeMergedThreadCursor(merged.cursor.next ?? undefined)?.saved).toEqual(savedCursor)

    const exhausted = mergeScopedThreadList({
      pages: [livePage({ data: [thread('t1', 200)], next: 'live-next' })],
      explicit: [],
      priorSeenLive: [],
      savedPage: { data: [], nextCursor: null, participated: true },
    })
    expect(decodeMergedThreadCursor(exhausted.cursor.next ?? undefined)?.saved).toBeNull()

    const done = mergeScopedThreadList({
      pages: [livePage({ data: [thread('t1', 200)], next: null })],
      explicit: [],
      priorSeenLive: [],
      savedPage: { data: [], nextCursor: null, participated: true },
    })
    expect(done.cursor.next).toBeNull()
  })

  it('keeps v2 cursor compatibility and skips live rows already emitted from saved', () => {
    const legacy = Buffer.from(
      JSON.stringify({ v: 2, projects: { [`${HARNESS_A}:hp`]: 'off:2' } }),
      'utf8'
    ).toString('base64url')
    expect(decodeMergedThreadCursor(legacy)).toEqual({
      v: 2,
      projects: { [`${HARNESS_A}:hp`]: 'off:2' },
    })

    const emittedSaved = mergeScopedThreadList({
      pages: [livePage({ data: [thread('t1', 200)], next: 'off:2' })],
      explicit: [],
      priorSeenLive: [],
      savedPage: {
        data: [thread('t2', 190, { saved: true }), thread('t3', 180, { saved: true })],
        nextCursor: { updatedAt: 180, threadID: 't3' },
        participated: true,
      },
    })
    const nextCursor = decodeMergedThreadCursor(emittedSaved.cursor.next ?? undefined)
    expect(nextCursor?.seenLive).toEqual(['t1', 't2', 't3'])

    const caughtUp = mergeScopedThreadList({
      pages: [livePage({ data: [thread('t2', 190), thread('t3', 180)], next: null })],
      explicit: [],
      priorSeenLive: nextCursor?.seenLive ?? [],
      savedPage: { data: [], nextCursor: null, participated: true },
    })
    expect(caughtUp.data).toEqual([])
    expect(caughtUp.cursor.next).toBeNull()
  })
})

describe('archived saved-thread pagination', () => {
  it('walks every saved-only archived page without repeating rows', async () => {
    const fixture = createFixture()
    const space = fixture.spaces.create({ name: 'Saved Only Archived' })
    const location = linkHarness(fixture, space.id, HARNESS_A)
    const archived = [90, 80, 70, 60, 50].map((updated, index) => {
      const thread = addThread(fixture, {
        harnessID: HARNESS_A,
        adapterID: `ses_archived_${index}`,
        spaceID: space.id,
        location,
        title: `Archived ${index}`,
        updated,
        live: false,
      })
      fixture.metadata.setArchived(HARNESS_A, thread.thread.id, true)
      return thread
    })
    addThread(fixture, {
      harnessID: HARNESS_A,
      adapterID: 'ses_active',
      spaceID: space.id,
      location,
      title: 'Active',
      updated: 100,
      live: false,
    })
    await captureAll(fixture)
    setOnline(fixture, HARNESS_A, false)

    const result = await walkPages(
      fixture,
      `/v1/threads?space=${encodeURIComponent(space.id)}&archived=true&limit=2`,
      10
    )
    const seen = result.pages.flat()
    expect(result.next).toBeNull()
    expect(result.pages.length).toBeGreaterThanOrEqual(3)
    expect(new Set(seen).size).toBe(seen.length)
    expect(seen.slice().sort()).toEqual(archived.map((thread) => thread.publicID).sort())
  })

  it('walks live archived pages when the saved stream scans past already-seen live rows', async () => {
    const fixture = createFixture()
    const space = fixture.spaces.create({ name: 'Live Archived Leapfrog' })
    const location = linkHarness(fixture, space.id, HARNESS_A)
    const live = [90, 80, 70, 60, 50, 40].map((updated, index) => {
      const thread = addThread(fixture, {
        harnessID: HARNESS_A,
        adapterID: `ses_live_archived_${index}`,
        spaceID: space.id,
        location,
        title: `Live archived ${index}`,
        updated,
      })
      fixture.metadata.setArchived(HARNESS_A, thread.thread.id, true)
      return thread
    })
    await captureAll(fixture)

    const result = await walkPages(
      fixture,
      `/v1/threads?space=${encodeURIComponent(space.id)}&archived=true&limit=2`,
      10
    )
    const seen = result.pages.flat()
    expect(result.next).toBeNull()
    expect(new Set(seen).size).toBe(seen.length)
    expect(seen.slice().sort()).toEqual(live.map((thread) => thread.publicID).sort())
  })

  it('walks mixed live and offline pages with overlapping saved rows', async () => {
    const fixture = createFixture()
    const space = fixture.spaces.create({ name: 'Mixed Archived Pagination' })
    const locationA = linkHarness(fixture, space.id, HARNESS_A)
    const locationB = linkHarness(
      fixture,
      space.id,
      HARNESS_B,
      undefined,
      undefined,
      locationA.projectID
    )
    const live = [
      { id: 'ses_live_1', updated: 90 },
      { id: 'ses_live_2', updated: 70 },
      { id: 'ses_live_3', updated: 50 },
    ].map((item) => {
      const thread = addThread(fixture, {
        harnessID: HARNESS_A,
        adapterID: item.id,
        spaceID: space.id,
        location: locationA,
        title: item.id,
        updated: item.updated,
      })
      fixture.metadata.setArchived(HARNESS_A, item.id, true)
      return thread
    })
    const saved = [
      { harnessID: HARNESS_A, location: locationA, id: 'ses_saved_1', updated: 80 },
      { harnessID: HARNESS_A, location: locationA, id: 'ses_saved_2', updated: 60 },
      { harnessID: HARNESS_B, location: locationB, id: 'ses_saved_3', updated: 85 },
      { harnessID: HARNESS_B, location: locationB, id: 'ses_saved_4', updated: 55 },
    ].map((item) => {
      const thread = addThread(fixture, {
        harnessID: item.harnessID,
        adapterID: item.id,
        spaceID: space.id,
        location: item.location,
        title: item.id,
        updated: item.updated,
        live: false,
      })
      fixture.metadata.setArchived(item.harnessID, item.id, true)
      return thread
    })
    addThread(fixture, {
      harnessID: HARNESS_A,
      adapterID: 'ses_live_active',
      spaceID: space.id,
      location: locationA,
      title: 'Active live',
      updated: 95,
    })
    await captureAll(fixture)
    setOnline(fixture, HARNESS_B, false)

    const result = await walkPages(
      fixture,
      `/v1/threads?space=${encodeURIComponent(space.id)}&archived=true&limit=2`,
      12
    )
    const seen = result.pages.flat()
    const expected = [...live, ...saved].map((thread) => thread.publicID)
    expect(result.next).toBeNull()
    expect(result.pages.length).toBeGreaterThanOrEqual(2)
    expect(new Set(seen).size).toBe(seen.length)
    expect(seen.slice().sort()).toEqual(expected.sort())
  })
})
