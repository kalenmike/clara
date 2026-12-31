import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ClaraEvent, ClaraThread, ClaraThreadMessage } from '@clara/api-contract'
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
import { TranscriptLogReader } from '../src/history/log/index.ts'
import { HistoryMetadataStore } from '../src/history/store.ts'
import { SpaceStore } from '../src/spaces/store.ts'
import { closeDatabase, openDatabase } from '../src/store/database.ts'
import { SettingsStore } from '../src/store/settings.ts'

const HARNESS = 'harness-a'
const TOKEN = 'secret'
const cleanups: Array<() => Promise<void> | void> = []

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
  vi.restoreAllMocks()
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

function adapterThread(
  id: string,
  overrides: Partial<ClaraThread> & { harnessProjectID?: string } = {}
): ClaraThread {
  return {
    id,
    harnessProjectID: 'hp-demo',
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 100, updated: 200 },
    location: { directory: '/repo/demo' },
    ...overrides,
  }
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
  present = true
  requests: Array<{ harnessID: string; method: string; path: string; search?: string }> = []
  threads = new Map<string, ClaraThread>()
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

  setMessages(threadID: string, messages: ClaraThreadMessage[]): void {
    this.messages.set(
      threadID,
      messages.map((message) => structuredClone(message))
    )
  }

  list(): HarnessConnection[] {
    return this.present ? [this.connection(HARNESS) as HarnessConnection] : []
  }

  connection(harnessID: string): HarnessConnection | undefined {
    if (harnessID !== HARNESS || !this.present) return undefined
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

  overlayThread(
    harnessID: string,
    thread: ClaraThread,
    scope?: { spaceID?: string; projectID?: string }
  ) {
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
    if (!this.present || !this.online) throw new HarnessOfflineError()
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
      const project = search.get('project')
      const data = [...this.threads.values()]
        .filter((thread) => !project || thread.harnessProjectID === project)
        .map((thread) => structuredClone(thread))
      return Response.json({ data, cursor: { previous: null, next: null } })
    }
    const detailMatch = /^\/threads\/([^/]+)$/.exec(input.path)
    if (detailMatch && input.method === 'GET') {
      const thread = this.threads.get(decodeURIComponent(detailMatch[1]!))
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
      let messages = [...(this.messages.get(threadID) ?? [])]
      const type = search.get('type')
      if (type) messages = messages.filter((message) => message.type === type)
      const ordered = search.get('order') === 'asc' ? messages : [...messages].reverse()
      return Response.json({
        data: ordered,
        cursor: { previous: null, next: null },
      })
    }
    const contextMatch = /^\/threads\/([^/]+)\/context$/.exec(input.path)
    if (contextMatch && input.method === 'GET') {
      return Response.json(this.messages.get(decodeURIComponent(contextMatch[1]!)) ?? [])
    }
    return Response.json({ error: { code: 'not_found', message: 'not found' } }, { status: 404 })
  }
}

function createFixture(options: { history?: boolean } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'clara-thread-list-history-'))
  const db = openDatabase(join(dir, 'clara.db'))
  db.prepare(
    `INSERT INTO harness_identities (harness_id, kind, first_seen_at, last_seen_at)
     VALUES (?, 'opencode', 1, 1)`
  ).run(HARNESS)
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

function request(path: string): Request {
  return new Request(`http://clara.local${path}`, {
    headers: { authorization: `Bearer ${TOKEN}` },
  })
}

type Fixture = ReturnType<typeof createFixture>

function addSpaceThread(
  fixture: Fixture,
  input: {
    id: string
    directory?: string
    harnessProjectID?: string
    spaceID?: string
    thread?: Partial<ClaraThread>
    messages?: ClaraThreadMessage[]
  }
) {
  const directory = input.directory ?? '/repo/demo'
  const harnessProjectID = input.harnessProjectID ?? 'hp-demo'
  const space = input.spaceID
    ? fixture.spaces.space(input.spaceID)!
    : fixture.spaces.create({ name: `Space ${input.id}` })
  const location = fixture.spaces.addProject(space.id, {
    harnessID: HARNESS,
    directory,
  })
  fixture.spaces.linkHarnessProject({
    harnessID: HARNESS,
    harnessProjectID,
    spaceID: space.id,
    projectID: location.projectID,
    locationID: location.id,
  })
  const thread = adapterThread(input.id, {
    harnessProjectID,
    location: { directory },
    ...input.thread,
  })
  const overlaid = fixture.metadata.overlayThread(HARNESS, thread, { spaceID: space.id })
  const publicID = overlaid.publicID
  if (!publicID) throw new Error('expected a public thread ID')
  fixture.fake.threads.set(input.id, thread)
  fixture.fake.setMessages(input.id, input.messages ?? [])
  return {
    space,
    location,
    publicID,
    thread,
  }
}

describe('hub-owned normal thread list with retained history', () => {
  it('lists a saved hub thread once with routing metadata while the adapter is offline', async () => {
    const fixture = createFixture({ history: true })
    const saved = addSpaceThread(fixture, {
      id: 'ses_saved',
      thread: { title: 'Planning notes' },
      messages: [user('u1', 1, 'hello'), assistant('a1', 2, 'finished')],
    })
    fixture.service.start()
    await fixture.service.flush()
    fixture.fake.online = false
    fixture.fake.requests.length = 0

    const response = await fixture.api.fetch(
      request(`/v1/threads?space=${encodeURIComponent(saved.space.id)}&archived=false&limit=50`)
    )
    expect(response.status).toBe(200)
    const body = (await response.json()) as { data: ClaraThread[] }
    expect(body.data).toHaveLength(1)
    expect(body.data[0]).toMatchObject({
      id: saved.publicID,
      harnessID: HARNESS,
      harnessThreadID: 'ses_saved',
      spaceID: saved.space.id,
      projectID: saved.location.projectID,
      title: 'Planning notes',
      saved: true,
      history: { source: 'log', status: 'ready' },
      location: { directory: '/repo/demo' },
    })
    expect(body.data[0]?.time).toMatchObject({ created: 100, updated: 200 })

    const byProject = await fixture.api.fetch(
      request(`/v1/threads?project=${encodeURIComponent(saved.location.projectID)}`)
    )
    expect(byProject.status).toBe(200)
    expect(
      ((await byProject.json()) as { data: ClaraThread[] }).data.map((item) => item.id)
    ).toEqual([saved.publicID])

    fixture.fake.requests.length = 0
    const detail = await fixture.api.fetch(
      request(`/v1/threads/${encodeURIComponent(saved.publicID)}`)
    )
    expect(detail.status).toBe(200)
    expect(await detail.json()).toMatchObject({
      id: saved.publicID,
      title: 'Planning notes',
      saved: true,
      history: { source: 'log', status: 'ready' },
    })

    const messages = await fixture.api.fetch(
      request(`/v1/threads/${encodeURIComponent(saved.publicID)}/messages?order=asc`)
    )
    expect(messages.status).toBe(200)
    expect(await messages.json()).toMatchObject({
      data: [user('u1', 1, 'hello'), assistant('a1', 2, 'finished')],
      history: { source: 'log', status: 'ready' },
    })
    const context = await fixture.api.fetch(
      request(`/v1/threads/${encodeURIComponent(saved.publicID)}/context`)
    )
    expect(context.status).toBe(200)
    expect(await context.json()).toEqual([user('u1', 1, 'hello'), assistant('a1', 2, 'finished')])
    expect(fixture.fake.requests).toHaveLength(0)
  })

  it('merges an online live thread and its saved copy by hub public ID once', async () => {
    const fixture = createFixture({ history: true })
    const saved = addSpaceThread(fixture, {
      id: 'ses_duplicate',
      thread: { title: 'Adapter title' },
      messages: [user('u1', 1, 'hello')],
    })
    fixture.service.start()
    await fixture.service.flush()

    const response = await fixture.api.fetch(
      request(`/v1/threads?space=${encodeURIComponent(saved.space.id)}&archived=false&limit=50`)
    )
    expect(response.status).toBe(200)
    const body = (await response.json()) as { data: ClaraThread[] }
    expect(body.data).toHaveLength(1)
    expect(body.data[0]).toMatchObject({
      id: saved.publicID,
      title: 'Adapter title',
      harnessID: HARNESS,
    })
    expect(body.data[0]?.saved).toBeUndefined()
  })

  it('keeps the user title override and adapter title through adapter removal', async () => {
    const fixture = createFixture({ history: true })
    const saved = addSpaceThread(fixture, {
      id: 'ses_title',
      thread: { title: 'First adapter title' },
      messages: [user('u1', 1, 'hello')],
    })
    fixture.service.start()
    await fixture.service.flush()
    fixture.metadata.setTitle(HARNESS, 'ses_title', 'User title')
    fixture.fake.threads.set(
      'ses_title',
      adapterThread('ses_title', {
        title: 'Second adapter title',
        harnessProjectID: 'hp-demo',
      })
    )

    const live = await fixture.api.fetch(
      request(`/v1/threads?space=${encodeURIComponent(saved.space.id)}&archived=false`)
    )
    expect(live.status).toBe(200)
    const liveBody = (await live.json()) as { data: ClaraThread[] }
    expect(liveBody.data[0]?.title).toBe('User title')
    expect(fixture.metadata.threadInfoForPublicId(saved.publicID)).toMatchObject({
      title: 'User title',
      titleOverride: 'User title',
      adapterTitle: 'Second adapter title',
    })

    // Permanently remove the adapter identity; its cascade clears clara_threads,
    // so the saved row must come from the history snapshot and log.
    fixture.db.prepare('DELETE FROM harness_identities WHERE harness_id = ?').run(HARNESS)
    fixture.fake.present = false
    fixture.fake.requests.length = 0

    const offline = await fixture.api.fetch(
      request(`/v1/threads?space=${encodeURIComponent(saved.space.id)}&archived=false`)
    )
    expect(offline.status).toBe(200)
    const offlineBody = (await offline.json()) as { data: ClaraThread[] }
    expect(offlineBody.data).toHaveLength(1)
    expect(offlineBody.data[0]).toMatchObject({
      id: saved.publicID,
      spaceID: saved.space.id,
      projectID: saved.location.projectID,
      title: 'User title',
      saved: true,
      history: { source: 'log', status: 'ready' },
    })

    const detail = await fixture.api.fetch(
      request(`/v1/threads/${encodeURIComponent(saved.publicID)}`)
    )
    expect(detail.status).toBe(200)
    expect(await detail.json()).toMatchObject({
      id: saved.publicID,
      title: 'User title',
      saved: true,
    })
    const messages = await fixture.api.fetch(
      request(`/v1/threads/${encodeURIComponent(saved.publicID)}/messages?order=asc`)
    )
    expect(messages.status).toBe(200)
    expect(await messages.json()).toMatchObject({
      data: [user('u1', 1, 'hello')],
      history: { source: 'log', status: 'ready' },
    })
    expect(fixture.fake.requests).toHaveLength(0)
  })

  it('keeps the latest adapter-provided title after adapter removal without an override', async () => {
    const fixture = createFixture({ history: true })
    const saved = addSpaceThread(fixture, {
      id: 'ses_adapter_title',
      thread: { title: 'Adapter kept title' },
      messages: [user('u1', 1, 'hello')],
    })
    fixture.service.start()
    await fixture.service.flush()
    fixture.db.prepare('DELETE FROM harness_identities WHERE harness_id = ?').run(HARNESS)
    fixture.fake.present = false

    const response = await fixture.api.fetch(
      request(`/v1/threads?space=${encodeURIComponent(saved.space.id)}`)
    )
    expect(response.status).toBe(200)
    const body = (await response.json()) as { data: ClaraThread[] }
    expect(body.data[0]).toMatchObject({
      id: saved.publicID,
      title: 'Adapter kept title',
      saved: true,
    })
  })

  it('derives a title from the first user message and never invents one without messages', async () => {
    const fixture = createFixture({ history: true })
    const derived = addSpaceThread(fixture, {
      id: 'ses_derived',
      messages: [
        user('u1', 1, 'Fix the retained history UX\nwith more detail'),
        assistant('a1', 2, 'done'),
      ],
    })
    const empty = addSpaceThread(fixture, {
      id: 'ses_empty',
      directory: '/repo/empty',
      harnessProjectID: 'hp-empty',
      messages: [],
    })
    fixture.service.start()
    await fixture.service.flush()
    fixture.fake.online = false

    const derivedResponse = await fixture.api.fetch(
      request(`/v1/threads?project=${encodeURIComponent(derived.location.projectID)}`)
    )
    expect(derivedResponse.status).toBe(200)
    const derivedBody = (await derivedResponse.json()) as { data: ClaraThread[] }
    expect(derivedBody.data[0]).toMatchObject({
      id: derived.publicID,
      title: 'Fix the retained history UX',
      saved: true,
    })

    const emptyResponse = await fixture.api.fetch(
      request(`/v1/threads?project=${encodeURIComponent(empty.location.projectID)}`)
    )
    expect(emptyResponse.status).toBe(200)
    const emptyBody = (await emptyResponse.json()) as { data: ClaraThread[] }
    expect(emptyBody.data[0]).toMatchObject({ id: empty.publicID, saved: true })
    expect(emptyBody.data[0]?.title).toBeUndefined()
  })

  it('keeps existing adapter-only behavior when retained history is disabled', async () => {
    const fixture = createFixture()
    const saved = addSpaceThread(fixture, {
      id: 'ses_disabled',
      thread: { title: 'Live only' },
      messages: [user('u1', 1, 'hello')],
    })

    const live = await fixture.api.fetch(
      request(`/v1/threads?space=${encodeURIComponent(saved.space.id)}&archived=false`)
    )
    expect(live.status).toBe(200)
    const body = (await live.json()) as { data: ClaraThread[] }
    expect(body.data).toHaveLength(1)
    expect(body.data[0]?.id).toBe(saved.publicID)
    expect(body.data[0]?.saved).toBeUndefined()
  })

  it('lists saved threads from metadata without folding logs or writing history rows', async () => {
    const fixture = createFixture({ history: true })
    const first = addSpaceThread(fixture, {
      id: 'ses_perf_one',
      thread: { title: 'Planning notes' },
      messages: [user('u1', 1, 'Planning prompt'), assistant('a1', 2, 'Planning reply')],
    })
    const secondPublicID = fixture.metadata.ensureThread(
      HARNESS,
      'ses_perf_two',
      first.space.id,
      first.location.projectID,
      first.location.id,
      {
        adapterTitle: 'Second title',
        harnessProjectID: 'hp-demo',
        createdAt: 100,
        updatedAt: 200,
      }
    )
    fixture.fake.setMessages('ses_perf_two', [
      user('u2', 1, 'Second prompt'),
      assistant('a2', 2, 'Second reply'),
    ])
    const other = addSpaceThread(fixture, {
      id: 'ses_perf_other',
      thread: { title: 'Other space' },
      messages: [user('o1', 1, 'Other prompt')],
    })
    fixture.service.start()
    await fixture.service.flush()
    fixture.fake.online = false
    fixture.fake.requests.length = 0

    // Make live display metadata differ; the old read path mirrored it into
    // history_threads while listing.
    fixture.db
      .prepare('UPDATE clara_threads SET archived_at = ? WHERE id = ?')
      .run(1234, first.publicID)
    const beforeRows = fixture.db.prepare('SELECT * FROM history_threads ORDER BY thread_id').all()

    const readSpy = vi.spyOn(TranscriptLogReader.prototype, 'read')
    const listSpy = vi.spyOn(TranscriptLogReader.prototype, 'listThreads')
    const manifestSpy = vi.spyOn(TranscriptLogReader.prototype, 'readManifest')
    const writeSpy = vi.spyOn(HistoryMetadataStore.prototype, 'setDisplayMetadata')

    const response = await fixture.api.fetch(
      request(`/v1/threads?space=${encodeURIComponent(first.space.id)}&search=Planning&limit=50`)
    )
    expect(response.status).toBe(200)
    const body = (await response.json()) as { data: ClaraThread[] }
    expect(body.data.map((thread) => thread.id)).toEqual([first.publicID])
    expect(readSpy).not.toHaveBeenCalled()
    expect(listSpy).not.toHaveBeenCalled()
    expect(manifestSpy).not.toHaveBeenCalled()
    expect(writeSpy).not.toHaveBeenCalled()
    expect(fixture.db.prepare('SELECT * FROM history_threads ORDER BY thread_id').all()).toEqual(
      beforeRows
    )

    const allInSpace = await fixture.api.fetch(
      request(`/v1/threads?space=${encodeURIComponent(first.space.id)}&limit=50`)
    )
    expect(allInSpace.status).toBe(200)
    const spaceBody = (await allInSpace.json()) as { data: ClaraThread[] }
    expect(spaceBody.data.map((thread) => thread.id).sort()).toEqual(
      [first.publicID, secondPublicID].sort()
    )
    expect(readSpy).not.toHaveBeenCalled()
    expect(listSpy).not.toHaveBeenCalled()
    expect(manifestSpy).not.toHaveBeenCalled()
    expect(writeSpy).not.toHaveBeenCalled()
    expect(fixture.db.prepare('SELECT * FROM history_threads ORDER BY thread_id').all()).toEqual(
      beforeRows
    )

    // A scoped list whose metadata filter matches nothing does no manifest work.
    readSpy.mockClear()
    expect(fixture.service.listCapturedThreads({ spaceID: 'missing-space' })).toEqual([])
    expect(manifestSpy).not.toHaveBeenCalled()
    expect(readSpy).not.toHaveBeenCalled()

    const otherResponse = await fixture.api.fetch(
      request(`/v1/threads?space=${encodeURIComponent(other.space.id)}&limit=50`)
    )
    expect(otherResponse.status).toBe(200)
    expect(readSpy).not.toHaveBeenCalled()
    expect(listSpy).not.toHaveBeenCalled()
    expect(manifestSpy).not.toHaveBeenCalled()
    expect(writeSpy).not.toHaveBeenCalled()
    expect(fixture.db.prepare('SELECT * FROM history_threads ORDER BY thread_id').all()).toEqual(
      beforeRows
    )
  })

  it('derives legacy list projections only on single-thread detail reads', async () => {
    const fixture = createFixture({ history: true })
    const legacy = addSpaceThread(fixture, {
      id: 'ses_legacy_detail',
      messages: [
        user('u1', 1, 'Legacy prompt\nwith more detail'),
        assistant('a1', 2, 'Legacy reply'),
      ],
    })
    const projected = addSpaceThread(fixture, {
      id: 'ses_projected_detail',
      messages: [user('n1', 1, 'Projected prompt'), assistant('n2', 2, 'Projected reply')],
    })
    fixture.service.start()
    await fixture.service.flush()
    fixture.fake.online = false
    fixture.fake.requests.length = 0

    const listSpy = vi.spyOn(TranscriptLogReader.prototype, 'listThreads')
    const readSpy = vi.spyOn(TranscriptLogReader.prototype, 'read')
    const manifestSpy = vi.spyOn(TranscriptLogReader.prototype, 'readManifest')

    expect(fixture.service.getCapturedThread(projected.publicID)).toMatchObject({
      title: 'Projected prompt',
      latestMessage: { preview: 'Projected reply', author: 'build' },
    })
    expect(listSpy).not.toHaveBeenCalled()
    expect(readSpy).not.toHaveBeenCalled()
    expect(manifestSpy.mock.calls.map(([threadID]) => threadID)).toEqual([projected.publicID])

    fixture.db
      .prepare(
        `UPDATE history_threads
            SET fallback_title = NULL,
                latest_message_preview = NULL,
                latest_message_author = NULL
          WHERE thread_id = ?`
      )
      .run(legacy.publicID)
    manifestSpy.mockClear()
    readSpy.mockClear()

    expect(fixture.service.getCapturedThread(legacy.publicID)).toMatchObject({
      title: 'Legacy prompt',
      latestMessage: { preview: 'Legacy reply', author: 'build' },
    })
    expect(listSpy).not.toHaveBeenCalled()
    expect(manifestSpy.mock.calls.length).toBeGreaterThanOrEqual(1)
    expect(manifestSpy.mock.calls.every(([threadID]) => threadID === legacy.publicID)).toBe(true)

    const detail = await fixture.api.fetch(
      request(`/v1/threads/${encodeURIComponent(legacy.publicID)}`)
    )
    expect(detail.status).toBe(200)
    expect(await detail.json()).toMatchObject({
      id: legacy.publicID,
      title: 'Legacy prompt',
      saved: true,
    })
    expect(fixture.fake.requests).toHaveLength(0)
  })
  it('includes saved-only rows in the online list and returns inline live signals without message reads', async () => {
    const fixture = createFixture({ history: true })
    const live = addSpaceThread(fixture, {
      id: 'ses_live_meta',
      thread: { title: 'Live metadata' },
      messages: [user('u1', 1, 'hello'), assistant('a1', 2, 'reply')],
    })
    const savedOnly = addSpaceThread(fixture, {
      id: 'ses_saved_only',
      spaceID: live.space.id,
      thread: { title: 'Old saved session' },
      messages: [user('u2', 1, 'older'), assistant('a2', 2, 'older reply')],
    })
    fixture.service.start()
    await fixture.service.flush()
    fixture.fake.online = true
    fixture.fake.threads.delete('ses_saved_only')
    fixture.metadata.setSignals(HARNESS, 'ses_live_meta', {
      last: 'assistant',
      awaitingInput: false,
      lastError: true,
      planReply: false,
    })
    fixture.fake.requests.length = 0

    const response = await fixture.api.fetch(
      request(`/v1/threads?space=${encodeURIComponent(live.space.id)}&archived=false&limit=50`)
    )
    expect(response.status).toBe(200)
    const body = (await response.json()) as { data: ClaraThread[] }
    expect(body.data.map((thread) => thread.id).sort()).toEqual(
      [live.publicID, savedOnly.publicID].sort()
    )
    const liveRow = body.data.find((thread) => thread.id === live.publicID)
    expect(liveRow?.saved).toBeUndefined()
    expect(liveRow?.signals).toEqual({
      last: 'assistant',
      awaitingInput: false,
      lastError: true,
      planReply: false,
    })
    const savedRow = body.data.find((thread) => thread.id === savedOnly.publicID)
    expect(savedRow).toMatchObject({
      id: savedOnly.publicID,
      title: 'Old saved session',
      saved: true,
      history: { source: 'log', status: 'ready' },
    })
    expect(savedRow?.signals).toBeUndefined()
    expect(fixture.fake.requests.map((entry) => entry.path)).toContain('/threads')
    expect(
      fixture.fake.requests.some(
        (entry) => entry.path.includes('/messages') || entry.path.includes('/forms')
      )
    ).toBe(false)
  })

  it('keeps attention time through saved history metadata and restored listing rows', async () => {
    const fixture = createFixture({ history: true })
    const saved = addSpaceThread(fixture, {
      id: 'ses_inbox_history',
      thread: { title: 'Attention history' },
      messages: [user('u1', 1, 'hello')],
    })
    fixture.service.start()
    await fixture.service.flush()

    fixture.metadata.setArchived(HARNESS, 'ses_inbox_history', true)
    fixture.metadata.setArchived(HARNESS, 'ses_inbox_history', false)
    const inboxAt = fixture.metadata.thread(HARNESS, 'ses_inbox_history').inboxAt
    expect(inboxAt).toEqual(expect.any(Number))
    expect(inboxAt).toBeGreaterThan(200)
    fixture.service.recordThreadDisplay(saved.publicID)

    expect(fixture.service.getCapturedThread(saved.publicID)?.inboxAt).toBe(inboxAt)
    expect(new HistoryMetadataStore(fixture.db).get(saved.publicID)?.inboxAt).toBe(inboxAt)

    fixture.db.prepare('DELETE FROM harness_identities WHERE harness_id = ?').run(HARNESS)
    fixture.fake.present = false
    const detail = await fixture.api.fetch(
      request(`/v1/threads/${encodeURIComponent(saved.publicID)}`)
    )
    expect(detail.status).toBe(200)
    expect(await detail.json()).toMatchObject({
      id: saved.publicID,
      saved: true,
      time: { created: 100, updated: 200, inboxed: inboxAt },
    })
  })

  it('opens a live thread from the adapter page and refreshes its stored signals', async () => {
    const fixture = createFixture({ history: true })
    const live = addSpaceThread(fixture, {
      id: 'ses_open_live',
      thread: { title: 'Live page' },
      messages: [user('u1', 1, 'hello'), assistant('a1', 2, 'finished reply')],
    })
    fixture.fake.requests.length = 0

    const response = await fixture.api.fetch(
      request(`/v1/threads/${encodeURIComponent(live.publicID)}/messages?order=desc&limit=100`)
    )
    expect(response.status).toBe(200)
    const body = (await response.json()) as { data: ClaraThreadMessage[] }
    expect(body.data.map((message) => message.id)).toEqual(['a1', 'u1'])
    expect(fixture.fake.requests.some((entry) => entry.path.includes('/messages'))).toBe(true)
    expect(fixture.metadata.signalsForPublicId(live.publicID)).toEqual({
      last: 'assistant',
      awaitingInput: false,
      lastError: false,
      planReply: true,
    })
  })
})
