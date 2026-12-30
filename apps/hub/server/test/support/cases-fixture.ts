import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ClaraEvent, ClaraThread } from '@clara/api-contract'
import { createApiApp } from '../../src/api/app.ts'
import type { ApiDependencies } from '../../src/api/context.ts'
import { CaseService } from '../../src/cases/service.ts'
import type { HarnessManager } from '../../src/harness/manager.ts'
import type { HarnessEventListener } from '../../src/harness/events.ts'
import { HarnessMetadataStore } from '../../src/harness/metadata.ts'
import type { HarnessConnection } from '../../src/harness/types.ts'
import { SpaceStore } from '../../src/spaces/store.ts'
import { closeDatabase, openDatabase, type ClaraDatabase } from '../../src/store/database.ts'

const TOKEN = 'secret'

type FakeThreadOptions = {
  spaceID: string
  projectID?: string
  parentID?: string
  title?: string
  agent?: string
  archived?: boolean
  updatedAt?: number
  fork?: ClaraThread['fork']
}

/** How the fake harness answers: normally, never, or with an error. */
export type HarnessMode = 'ok' | 'hang' | 'fail'

export type CasesFixture = {
  dir: string
  db: ClaraDatabase
  spaces: SpaceStore
  metadata: HarnessMetadataStore
  service: CaseService
  api: ReturnType<typeof createApiApp>
  harnessID: string
  spaceID: string
  projectID: string
  secondSpaceID: string
  secondProjectID: string
  threads: Map<string, ClaraThread>
  mutations: string[]
  /** Every harness read, as `path` plus its query. */
  reads: string[]
  setHarnessMode: (mode: HarnessMode) => void
  emit: (event: ClaraEvent) => void
  addThread: (
    adapterID: string,
    options: FakeThreadOptions
  ) => {
    adapterID: string
    publicID: string
    thread: ClaraThread
  }
  setArchived: (adapterID: string, archived: boolean) => void
  request: (path: string, init?: RequestInit) => Promise<Response>
  close: () => void
}

export function createCasesFixture(options: { refreshIntervalMs?: number } = {}): CasesFixture {
  const dir = mkdtempSync(join(tmpdir(), 'clara-cases-fixture-'))
  const db = openDatabase(join(dir, 'clara.db'))
  const harnessID = 'harness-a'
  const now = Date.now()
  db.prepare(
    `INSERT INTO harness_identities (harness_id, kind, first_seen_at, last_seen_at)
     VALUES (?, 'opencode', ?, ?)`
  ).run(harnessID, now, now)

  const spaces = new SpaceStore(db)
  const space = spaces.create({ name: 'Cases' })
  const first = spaces.addProject(space.id, { harnessID, directory: '/repo/demo' })
  const secondSpace = spaces.create({ name: 'Other' })
  const second = spaces.addProject(secondSpace.id, { harnessID, directory: '/repo/other' })
  const metadata = new HarnessMetadataStore(db, spaces)
  const threads = new Map<string, ClaraThread>()
  const mutations: string[] = []
  const reads: string[] = []
  let mode: HarnessMode = 'ok'
  let listener: HarnessEventListener | undefined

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

  const addThread: CasesFixture['addThread'] = (adapterID, options) => {
    const updatedAt = options.updatedAt ?? now
    const thread: ClaraThread = {
      id: adapterID,
      harnessProjectID: 'hp-demo',
      ...(options.parentID ? { parentID: options.parentID } : {}),
      ...(options.title ? { title: options.title } : {}),
      ...(options.agent ? { agent: options.agent } : {}),
      ...(options.fork ? { fork: options.fork } : {}),
      cost: 0,
      tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
      time: {
        created: updatedAt,
        updated: updatedAt,
        ...(options.archived ? { archived: updatedAt } : {}),
      },
      location: { directory: '/repo/demo' },
    }
    threads.set(adapterID, thread)
    const publicID = metadata.ensureThread(
      harnessID,
      adapterID,
      options.spaceID,
      options.projectID ?? (options.spaceID === space.id ? first.projectID : second.projectID),
      undefined,
      {
        adapterTitle: options.title ?? adapterID,
        harnessProjectID: 'hp-demo',
        createdAt: updatedAt,
        updatedAt,
      }
    )
    return { adapterID, publicID, thread }
  }

  const setArchived: CasesFixture['setArchived'] = (adapterID, archived) => {
    const thread = threads.get(adapterID)
    if (!thread) return
    const updated = thread.time.updated + 1
    const next: ClaraThread = {
      ...thread,
      time: {
        ...thread.time,
        updated,
        ...(archived ? { archived: updated } : {}),
      },
    }
    if (!archived) delete next.time.archived
    threads.set(adapterID, next)
  }

  const harness = {
    configured: true,
    spaces,
    metadata,
    connection: (id: string) => (id === harnessID ? connection : undefined),
    list: () => [connection],
    overlayThread: (id: string, thread: ClaraThread, scope?: { spaceID?: string }) => {
      const spaceID = scope?.spaceID ?? space.id
      const publicID =
        metadata.publicIdForThread(id, thread.id) ?? metadata.ensureThread(id, thread.id)
      return { ...thread, id: publicID, harnessThreadID: thread.id, spaceID }
    },
    publicThread: (id: string, thread: ClaraThread) => {
      const harnessThreadID = thread.harnessThreadID ?? thread.id
      const publicID =
        metadata.publicIdForThread(id, harnessThreadID) ??
        metadata.ensureThread(id, harnessThreadID)
      return { ...thread, id: publicID, harnessThreadID }
    },
    requestFor: async (
      id: string,
      input: { method: string; path: string; search?: string; body?: string }
    ): Promise<Response> => {
      if (id !== harnessID || !connection.online) {
        return json({ error: { code: 'offline', message: 'offline' } }, 503)
      }
      if (input.method === 'GET') {
        reads.push(`${input.path}${input.search ?? ''}`)
        if (mode === 'hang') return new Promise<Response>(() => undefined)
        if (mode === 'fail') return json({ error: { code: 'broken', message: 'broken' } }, 500)
      }
      const search = new URLSearchParams(
        input.search?.startsWith('?') ? input.search.slice(1) : input.search
      )
      if (input.method === 'GET' && input.path === '/threads') {
        const parentID = search.get('parentID')
        const data = [...threads.values()]
          .filter((thread) => (parentID ? thread.parentID === parentID : true))
          .sort((left, right) => right.time.updated - left.time.updated)
        return json({ data, cursor: { previous: null, next: null } })
      }
      const threadMatch = /^\/threads\/([^/]+)$/.exec(input.path)
      if (threadMatch) {
        const adapterID = decodeURIComponent(threadMatch[1]!)
        const thread = threads.get(adapterID)
        if (input.method === 'PATCH' || input.method === 'DELETE') {
          mutations.push(`${input.method} ${adapterID}`)
        }
        if (input.method === 'PATCH' && thread) {
          const body = parseBody(input.body)
          if (body.archived === true) setArchived(adapterID, true)
          else if (body.archived === false) setArchived(adapterID, false)
          return new Response(null, { status: 204 })
        }
        if (input.method === 'DELETE') {
          threads.delete(adapterID)
          return new Response(null, { status: 204 })
        }
        if (!thread) return json({ error: { code: 'not_found', message: 'missing' } }, 404)
        if (input.method === 'GET') return json(thread)
      }
      return json({ error: { code: 'not_found', message: 'unknown request' } }, 404)
    },
  } as unknown as HarnessManager

  const service = new CaseService({
    db,
    harness,
    refreshIntervalMs: options.refreshIntervalMs ?? 0,
  })
  service.start({
    subscribe: (next) => {
      listener = next
      return () => {
        listener = undefined
      }
    },
  })
  const deps: ApiDependencies = {
    harness,
    info: { version: '0.1.0', protocol: 1 },
    startedAt: 1,
    canAccess: () => true,
    sessionCount: () => 0,
    cases: () => service,
    log: () => undefined,
  }
  const api = createApiApp(deps, { token: TOKEN })

  const request: CasesFixture['request'] = (path, init = {}) => {
    const headers = new Headers(init.headers)
    if (!headers.has('authorization')) headers.set('authorization', `Bearer ${TOKEN}`)
    if (init.body !== undefined && !headers.has('content-type')) {
      headers.set('content-type', 'application/json')
    }
    return api.fetch(new Request(`http://clara.local${path}`, { ...init, headers }))
  }

  return {
    dir,
    db,
    spaces,
    metadata,
    service,
    api,
    harnessID,
    spaceID: space.id,
    projectID: first.projectID,
    secondSpaceID: secondSpace.id,
    secondProjectID: second.projectID,
    threads,
    mutations,
    reads,
    setHarnessMode: (next) => {
      mode = next
    },
    emit: (event) => listener?.({ harnessID, event }),
    addThread,
    setArchived,
    request,
    close: () => {
      service.stop()
      closeDatabase(db)
      rmSync(dir, { recursive: true, force: true })
    },
  }
}

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' },
  })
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
