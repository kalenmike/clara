import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type {
  ClaraEvent,
  ClaraPlanTodo,
  ClaraThread,
  ClaraThreadMessage,
  ClaraThreadMessageAssistant,
} from '@clara/api-contract'
import type { HarnessEvent } from '../../src/harness/events.ts'
import type { HarnessManager } from '../../src/harness/manager.ts'
import type { HarnessConnection } from '../../src/harness/types.ts'
import { HarnessMetadataStore } from '../../src/harness/metadata.ts'
import { SpaceStore } from '../../src/spaces/store.ts'
import { closeDatabase, openDatabase, type ClaraDatabase } from '../../src/store/database.ts'
import {
  DEFAULT_CASES_SETTINGS,
  SettingsStore,
  type CasesSettings,
} from '../../src/store/settings.ts'
import { CaseService, type CaseScheduler } from '../../src/cases/service.ts'
import type { CaseEventSource } from '../../src/cases/events.ts'

const harnessID = 'harness-a'
const directory = '/repo/demo'

export class FakeScheduler implements CaseScheduler {
  private current = 1_000
  private nextID = 1
  private readonly timers = new Map<number, { at: number; callback: () => void }>()

  now(): number {
    return this.current
  }

  setTimeout(callback: () => void, ms: number): unknown {
    const id = this.nextID
    this.nextID += 1
    this.timers.set(id, { at: this.current + ms, callback })
    return id
  }

  clearTimeout(handle: unknown): void {
    if (typeof handle === 'number') this.timers.delete(handle)
  }

  advance(ms: number): void {
    const target = this.current + ms
    while (true) {
      let next: { id: number; at: number; callback: () => void } | undefined
      for (const [id, timer] of this.timers) {
        if (timer.at > target) continue
        if (!next || timer.at < next.at) next = { id, ...timer }
      }
      if (!next) break
      this.timers.delete(next.id)
      this.current = Math.max(this.current, next.at)
      next.callback()
    }
    this.current = target
  }

  get pending(): number {
    return this.timers.size
  }
}

type Listener = (frame: HarnessEvent) => void

export class FakeEvents implements CaseEventSource {
  private readonly listeners = new Set<Listener>()

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  emit(harnessID: string, event: ClaraEvent): void {
    for (const listener of this.listeners) listener({ harnessID, event })
  }

  get size(): number {
    return this.listeners.size
  }
}

export type FakeHarnessApi = {
  harness: HarnessManager
  online: boolean
  dropCreateMetadata: boolean
  setDropCreateMetadata: (value: boolean) => void
  setFailCreate: (value: boolean) => void
  threads: Map<string, ClaraThread>
  messages: Map<string, ClaraThreadMessage[]>
  createRequests: Array<Record<string, unknown>>
  prompts: Array<{ threadID: string; text: string }>
  deleteCalls: string[]
  patchCalls: Array<{ threadID: string; archived: boolean }>
  hiddenIDs: string[]
  failPatch: Set<string>
  failDelete: Set<string>
  summaryResponses: string[]
  setOnline: (online: boolean) => void
  /** Mimic OpenCode: reject order with a cursor and always emit a next cursor. */
  setStrictMessagePagination: (value: boolean) => void
  addThread: (
    id: string,
    options?: {
      parentID?: string
      title?: string
      created?: number
      archived?: boolean
      automation?: boolean
      model?: ClaraThread['model']
      mode?: ClaraThread['mode']
      fork?: ClaraThread['fork']
    }
  ) => ClaraThread
  addUser: (threadID: string, text: string, created?: number) => ClaraThreadMessage
  addAssistant: (
    threadID: string,
    text: string,
    created?: number,
    content?: ClaraThreadMessageAssistant['content']
  ) => ClaraThreadMessage
  addTodo: (threadID: string, todos: ClaraPlanTodo[], created?: number) => ClaraThreadMessage
  setMessages: (threadID: string, messages: ClaraThreadMessage[]) => void
}

export type CasesHarness = {
  service: CaseService
  settings: SettingsStore
  scheduler: FakeScheduler
  events: FakeEvents
  fake: FakeHarnessApi
  metadata: HarnessMetadataStore
  spaces: SpaceStore
  db: ClaraDatabase
  harnessID: string
  spaceID: string
  projectID: string
  restart: () => CaseService
  close: () => void
}

export function createCasesHarness(
  options: { cases?: Partial<CasesSettings>; canAccess?: () => boolean } = {}
): CasesHarness {
  const dir = mkdtempSync(join(tmpdir(), 'clara-cases-service-'))
  const db = openDatabase(join(dir, 'clara.db'))
  const now = Date.now()
  db.prepare(
    `INSERT INTO harness_identities (harness_id, kind, first_seen_at, last_seen_at)
     VALUES (?, 'opencode', ?, ?)
     ON CONFLICT(harness_id) DO NOTHING`
  ).run(harnessID, now, now)

  const spaces = new SpaceStore(db)
  const space = spaces.create({ name: 'Cases' })
  const location = spaces.addProject(space.id, { harnessID, directory })
  const projectID = location.projectID
  const metadata = new HarnessMetadataStore(db, spaces)
  const settings = new SettingsStore(db)
  settings.setCases({
    ...DEFAULT_CASES_SETTINGS,
    enabled: true,
    target: 'thread',
    userTurnThreshold: 1,
    assistantMessageInterval: 10,
    minSummaryIntervalMs: 0,
    ...options.cases,
  })

  const scheduler = new FakeScheduler()
  const events = new FakeEvents()
  const fake = createFakeHarness(db)
  const harness = fake.harness
  const createService = (): CaseService =>
    new CaseService({
      db,
      harness,
      settings,
      events,
      scheduler,
      ...(options.canAccess ? { canAccess: options.canAccess } : {}),
      log: () => undefined,
    })
  let service = createService()

  return {
    get service() {
      return service
    },
    settings,
    scheduler,
    events,
    fake,
    metadata,
    spaces,
    db,
    harnessID,
    spaceID: space.id,
    projectID,
    restart: () => {
      service.stop()
      service = createService()
      service.start()
      return service
    },
    close: () => {
      service.stop()
      closeDatabase(db)
      rmSync(dir, { recursive: true, force: true })
    },
  }
}

function createFakeHarness(db: ClaraDatabase): FakeHarnessApi {
  const threads = new Map<string, ClaraThread>()
  const messages = new Map<string, ClaraThreadMessage[]>()
  const createRequests: Array<Record<string, unknown>> = []
  const prompts: Array<{ threadID: string; text: string }> = []
  const deleteCalls: string[] = []
  const patchCalls: Array<{ threadID: string; archived: boolean }> = []
  const hiddenIDs: string[] = []
  const failPatch = new Set<string>()
  const failDelete = new Set<string>()
  const summaryResponses: string[] = []
  let hidden = 0
  let clock = 10
  let online = true
  let dropCreateMetadata = false
  let failCreate = false
  let strictMessagePagination = false

  const connection: HarnessConnection = {
    id: `connection-${harnessID}`,
    harnessId: harnessID,
    adapterId: 'adapter-a',
    kind: 'opencode',
    label: 'Harness A',
    transport: 'local',
    online: true,
    capabilities: {},
    credentialConfigured: true,
    createdAt: 1,
    updatedAt: 1,
  }

  const nextTime = () => {
    clock += 1
    return clock
  }

  const addThread: FakeHarnessApi['addThread'] = (id, options = {}) => {
    const created = options.created ?? nextTime()
    const thread = {
      id,
      harnessProjectID: 'hp-1',
      cost: 0,
      tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
      time: {
        created,
        updated: created,
        ...(options.archived ? { archived: created } : {}),
      },
      ...(options.parentID ? { parentID: options.parentID } : {}),
      ...(options.title ? { title: options.title } : {}),
      ...(options.model ? { model: options.model } : {}),
      ...(options.mode ? { mode: options.mode } : {}),
      ...(options.fork ? { fork: options.fork } : {}),
      ...(options.automation ? { metadata: { automation: true } } : {}),
      location: { directory },
    } satisfies ClaraThread
    threads.set(id, thread)
    if (!messages.has(id)) messages.set(id, [])
    return thread
  }

  const addUser: FakeHarnessApi['addUser'] = (threadID, text, created = nextTime()) => {
    const message: ClaraThreadMessage = {
      id: `user-${created}-${Math.random().toString(36).slice(2, 7)}`,
      type: 'user',
      time: { created },
      text,
    }
    pushMessage(threadID, message)
    return message
  }

  const addAssistant: FakeHarnessApi['addAssistant'] = (
    threadID,
    text,
    created = nextTime(),
    content
  ) => {
    const message: ClaraThreadMessageAssistant = {
      id: `assistant-${created}-${Math.random().toString(36).slice(2, 7)}`,
      type: 'assistant',
      time: { created, completed: created + 1 },
      agent: 'build',
      model: { id: 'model-a', providerID: 'provider-a' },
      content: content ?? (text ? [{ type: 'text', text }] : []),
    }
    pushMessage(threadID, message)
    return message
  }

  const addTodo: FakeHarnessApi['addTodo'] = (threadID, todos, created = nextTime()) => {
    const content = [
      {
        type: 'tool',
        id: `todo-${created}`,
        name: 'todowrite',
        time: { created },
        state: {
          status: 'completed',
          input: { todos },
          content: [{ type: 'text', text: 'ok' }],
        },
      },
    ] as unknown as ClaraThreadMessageAssistant['content']
    return addAssistant(threadID, '', created, content)
  }

  const pushMessage = (threadID: string, message: ClaraThreadMessage) => {
    const list = messages.get(threadID) ?? []
    list.push(message)
    messages.set(threadID, list)
  }

  const respond = (threadID: string, prompt: string) => {
    const queued = summaryResponses.shift()
    const text = queued ?? defaultSummaryResponse(prompt)
    const message = addAssistant(threadID, text)
    void message
  }

  const requestFor = async (
    _harnessID: string,
    input: {
      method: string
      path: string
      search?: string
      body?: string
    },
    _signal: AbortSignal
  ): Promise<Response> => {
    if (!online) return json({ error: { code: 'offline', message: 'offline' } }, 503)
    const search = new URLSearchParams(
      input.search?.startsWith('?') ? input.search.slice(1) : input.search
    )

    if (input.method === 'GET' && input.path === '/threads') {
      const parentID = search.get('parentID')
      const data = [...threads.values()].filter((thread) =>
        parentID ? thread.parentID === parentID : true
      )
      return json({ data, cursor: { previous: null, next: null } })
    }

    if (input.method === 'GET' && input.path === '/threads/active') return json({ data: {} })
    if (input.method === 'GET' && input.path === '/permissions') return json({ data: [] })

    const messagesMatch = /^\/threads\/([^/]+)\/messages$/.exec(input.path)
    if (input.method === 'GET' && messagesMatch) {
      const threadID = decodeURIComponent(messagesMatch[1]!)
      const type = search.get('type')
      const cursor = search.get('cursor') ?? undefined
      if (strictMessagePagination && cursor && search.has('order')) {
        return json(
          {
            error: { code: 'InvalidCursorError', message: 'Cursor cannot be combined with order' },
          },
          400
        )
      }
      const order = search.get('order') ?? (strictMessagePagination ? 'desc' : 'asc')
      const limit = Number(search.get('limit') ?? '100')
      let data = [...(messages.get(threadID) ?? [])]
      if (type) data = data.filter((message) => message.type === type)
      data.sort((left, right) =>
        order === 'desc' ? timeOf(right) - timeOf(left) : timeOf(left) - timeOf(right)
      )
      if (!strictMessagePagination) {
        data = data.slice(0, Number.isFinite(limit) ? limit : 100)
        return json({ data, cursor: { previous: null, next: null } })
      }
      const offset = cursor ? Number(cursor.replace(/^offset:/, '')) || 0 : 0
      const page = data.slice(offset, offset + limit)
      return json({
        data: page,
        cursor: {
          previous: null,
          next: page.length > 0 ? `offset:${offset + limit}` : null,
        },
      })
    }

    const threadMatch = /^\/threads\/([^/]+)$/.exec(input.path)
    if (threadMatch) {
      const threadID = decodeURIComponent(threadMatch[1]!)
      const thread = threads.get(threadID)
      if (!thread) return json({ error: { code: 'not_found', message: 'missing' } }, 404)
      if (input.method === 'GET') return json(thread)
      if (input.method === 'PATCH') {
        if (failPatch.has(threadID)) {
          return json({ error: { code: 'archive_failed', message: 'archive failed' } }, 500)
        }
        const body = parseBody(input.body)
        const archived = body.archived === true
        patchCalls.push({ threadID, archived })
        if (archived) thread.time.archived = nextTime()
        else delete thread.time.archived
        thread.time.updated = nextTime()
        return new Response(null, { status: 204 })
      }
      if (input.method === 'DELETE') {
        if (failDelete.has(threadID)) {
          return json({ error: { code: 'delete_failed', message: 'delete failed' } }, 500)
        }
        deleteCalls.push(threadID)
        threads.delete(threadID)
        messages.delete(threadID)
        return new Response(null, { status: 204 })
      }
    }

    if (input.method === 'POST' && input.path === '/threads') {
      if (failCreate) {
        return json({ error: { code: 'create_failed', message: 'model rejected the create' } }, 400)
      }
      const body = parseBody(input.body)
      hidden += 1
      const id = `hidden-${hidden}`
      const created = nextTime()
      const thread = {
        id,
        harnessProjectID: 'hp-1',
        cost: 0,
        tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
        time: { created, updated: created },
        ...(typeof body.title === 'string' ? { title: body.title } : {}),
        ...(body.model && typeof body.model === 'object'
          ? { model: body.model as ClaraThread['model'] }
          : {}),
        ...(body.metadata && typeof body.metadata === 'object' && !dropCreateMetadata
          ? { metadata: body.metadata as ClaraThread['metadata'] }
          : {}),
        location:
          body.location && typeof body.location === 'object'
            ? (body.location as ClaraThread['location'])
            : { directory },
      } satisfies ClaraThread
      threads.set(id, thread)
      messages.set(id, [])
      createRequests.push(body)
      hiddenIDs.push(id)
      return json(thread)
    }

    const syntheticMatch = /^\/threads\/([^/]+)\/synthetic$/.exec(input.path)
    if (input.method === 'POST' && syntheticMatch) {
      const threadID = decodeURIComponent(syntheticMatch[1]!)
      const body = parseBody(input.body)
      const text = typeof body.text === 'string' ? body.text : ''
      prompts.push({ threadID, text })
      if (hiddenIDs.includes(threadID)) respond(threadID, text)
      return json({})
    }

    return json({ error: { code: 'not_found', message: 'unknown request' } }, 404)
  }

  const harness = {
    list: () => [{ ...connection, online }],
    connection: (id: string) => (id === harnessID ? { ...connection, online } : undefined),
    requestFor,
    metadata: new HarnessMetadataStore(db, new SpaceStore(db)),
    overlayThread: (
      id: string,
      thread: ClaraThread,
      scope?: { spaceID?: string; projectID?: string }
    ) => new HarnessMetadataStore(db, new SpaceStore(db)).overlayThread(id, thread, scope),
    publicThread: (id: string, thread: ClaraThread) => {
      const store = new HarnessMetadataStore(db, new SpaceStore(db))
      const harnessThreadID = thread.harnessThreadID ?? thread.id
      const publicID =
        (thread as { publicID?: string }).publicID ??
        store.publicIdForThread(id, harnessThreadID) ??
        store.ensureThread(id, harnessThreadID)
      return { ...thread, id: publicID, harnessThreadID }
    },
    spaces: new SpaceStore(db),
  } as unknown as HarnessManager

  return {
    harness,
    online,
    dropCreateMetadata: false,
    setDropCreateMetadata: (value) => {
      dropCreateMetadata = value
    },
    setFailCreate: (value) => {
      failCreate = value
    },
    threads,
    messages,
    createRequests,
    prompts,
    deleteCalls,
    patchCalls,
    hiddenIDs,
    failPatch,
    failDelete,
    summaryResponses,
    setOnline: (value) => {
      online = value
    },
    setStrictMessagePagination: (value) => {
      strictMessagePagination = value
    },
    addThread,
    addUser,
    addAssistant,
    addTodo,
    setMessages: (threadID, list) => {
      messages.set(threadID, [...list])
    },
  }
}

function parseBody(body: string | undefined): Record<string, unknown> {
  if (!body) return {}
  try {
    const value = JSON.parse(body) as unknown
    return value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {}
  } catch {
    return {}
  }
}

function timeOf(message: ClaraThreadMessage): number {
  return message.time.created
}

function defaultSummaryResponse(prompt: string): string {
  if (prompt.includes('"intent":"string"')) {
    return JSON.stringify({
      schemaVersion: 1,
      summary: 'Ship the cases feature',
      intent: 'Ship the cases feature without breaking threads',
      scope: ['hub', 'web'],
      nonGoals: ['orchestration coupling'],
      confidence: 0.8,
    })
  }
  if (prompt.includes('"outcome":"string"')) {
    return JSON.stringify({
      schemaVersion: 1,
      summary: 'Cases shipped',
      outcome: 'The hub owns Cases end to end.',
      comparison: 'Matches the original intent.',
      completed: ['hub', 'web'],
      incomplete: [],
      status: 'completed',
    })
  }
  return JSON.stringify({
    schemaVersion: 1,
    summary: 'Case is progressing',
    completed: ['hub'],
    incomplete: ['web'],
  })
}

export function threadCreatedEvent(
  context: CasesHarness,
  thread: ClaraThread,
  extra: Record<string, unknown> = {}
): ClaraEvent {
  return {
    id: `event-${thread.id}-${Math.random().toString(36).slice(2, 7)}`,
    created: 1,
    type: 'thread.created',
    data: {
      threadID: thread.id,
      harnessProjectID: thread.harnessProjectID,
      spaceID: context.spaceID,
      projectID: context.projectID,
      location: thread.location,
      slug: thread.id,
      ...(thread.title ? { title: thread.title } : {}),
      ...(thread.parentID ? { parentID: thread.parentID } : {}),
      ...(thread.agent ? { agent: thread.agent } : {}),
      ...(thread.model ? { model: thread.model } : {}),
      ...(thread.mode ? { mode: thread.mode } : {}),
      ...(thread.metadata ? { metadata: thread.metadata } : {}),
      version: '1',
      ...extra,
    },
  } as unknown as ClaraEvent
}

export function threadEvent(
  type:
    | 'thread.renamed'
    | 'thread.archived'
    | 'thread.unarchived'
    | 'thread.deleted'
    | 'thread.idle'
    | 'thread.execution.succeeded',
  threadID: string,
  extra: Record<string, unknown> = {}
): ClaraEvent {
  return {
    id: `event-${type}-${Math.random().toString(36).slice(2, 7)}`,
    created: 1,
    type,
    data: { threadID, ...extra },
  } as unknown as ClaraEvent
}

export function modeSelectedEvent(threadID: string, kind: 'plan' | 'act' | 'custom'): ClaraEvent {
  return {
    id: `event-mode-${Math.random().toString(36).slice(2, 7)}`,
    created: 1,
    type: 'thread.mode.selected',
    data: {
      threadID,
      mode: { kind, label: kind === 'act' ? 'Act' : 'Plan', planAvailable: true },
    },
  } as unknown as ClaraEvent
}

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}
