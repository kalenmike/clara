import { describe, expect, it } from 'vitest'
import type {
  ClaraJsonValue,
  ClaraThread,
  ClaraThreadMailboxSignals,
  ClaraThreadMessage,
  ClaraThreadMessageAssistant,
} from '@clara/api-contract'
import { createApiApp } from '../src/api/app.ts'
import type { ApiDependencies } from '../src/api/context.ts'
import type { HarnessManager } from '../src/harness/manager.ts'
import { createThreadIdentities } from './support/thread-identities.ts'

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

type ThreadOptions = {
  created?: number
  updated?: number
  archived?: number
  snoozed?: boolean
  automation?: boolean
}

function thread(id: string, options: ThreadOptions = {}): ClaraThread {
  return {
    id,
    harnessProjectID: 'hp1',
    cost: 0.5,
    tokens: { input: 100, output: 20, reasoning: 0, cache: { read: 10, write: 2 } },
    time: {
      created: options.created ?? 1,
      updated: options.updated ?? options.created ?? 1,
      ...(options.archived !== undefined ? { archived: options.archived } : {}),
    },
    ...(options.snoozed || options.automation
      ? {
          metadata: {
            ...(options.snoozed ? { snoozed: true } : {}),
            ...(options.automation ? { automation: true } : {}),
          },
        }
      : {}),
    location: { directory: '/repo/demo' },
  }
}

function assistant(
  content: ClaraThreadMessageAssistant['content'],
  created = 1
): ClaraThreadMessageAssistant {
  return {
    id: `message-${created}`,
    type: 'assistant',
    time: { created },
    agent: 'build',
    model: { id: 'model', providerID: 'provider' },
    content,
  }
}

function todoMessage(todos: ClaraJsonValue[]): ClaraThreadMessage[] {
  return [
    assistant([
      {
        type: 'tool',
        id: 'todo',
        name: 'todowrite',
        time: { created: 1 },
        state: {
          status: 'completed',
          input: { todos },
          content: [{ type: 'text', text: 'ok' }],
        },
      },
    ]),
  ]
}

function message(type: 'user' | 'assistant', created: number) {
  return {
    id: `${type}-${created}`,
    type,
    time: { created },
    ...(type === 'assistant'
      ? {
          agent: 'build',
          model: { id: 'model', providerID: 'provider' },
          content: [],
          finish: 'stop',
        }
      : { content: [{ type: 'text', text: 'hello' }] }),
  }
}

const connection = (harnessID: string, online: boolean, active: boolean, createdAt: number) => ({
  id: `connection-${harnessID}`,
  harnessId: harnessID,
  kind: 'opencode',
  label: harnessID.toUpperCase(),
  transport: 'local' as const,
  online,
  capabilities: {},
  isActive: active,
  credentialConfigured: true,
  createdAt,
  updatedAt: 1,
})

type LastAuthor = 'user' | 'assistant' | 'none'

type FakeHarness = {
  harness: HarnessManager
  calls: string[]
  requests: Array<{ harnessID: string; path: string; search: string }>
  setTodos: (threadID: string, todos: ClaraJsonValue[]) => void
  setPlanInContext: (threadID: string, todos: ClaraJsonValue[]) => void
  failContext: (threadID: string) => void
  setSignals: (harnessID: string, threadID: string, signals: ClaraThreadMailboxSignals) => void
  publicID: (harnessID: string, threadID: string) => string
}

function fakeHarness(
  options: {
    extraThreads?: number
    projectHarnesses?: string[]
    threadProjects?: Record<string, string>
  } = {}
): FakeHarness {
  const calls: string[] = []
  const requests: Array<{ harnessID: string; path: string; search: string }> = []
  const identities = createThreadIdentities()
  const todos = new Map<string, ClaraJsonValue[]>([
    [
      's1',
      [
        { content: 'Ship it', status: 'in_progress' },
        { content: 'Write docs', status: 'pending' },
      ],
    ],
  ])
  const failedContext = new Set<string>()
  const contextPlans = new Map<string, ClaraJsonValue[]>()
  const planPage = (threadID: string) => {
    if (todos.has(threadID)) {
      return json({
        data: todoMessage(todos.get(threadID)!),
        cursor: { previous: null, next: null },
      })
    }
    if (contextPlans.has(threadID)) {
      return json({
        data: Array.from({ length: 50 }, (_, index) => message('assistant', 1000 + index)),
        cursor: { previous: null, next: 'older' },
      })
    }
    return json({ data: [], cursor: { previous: null, next: null } })
  }
  const contextPage = (threadID: string) => {
    if (failedContext.has(threadID)) {
      return json({ error: { code: 'upstream_error', message: 'context failed' } }, 500)
    }
    const plan = contextPlans.get(threadID)
    return json(plan ? todoMessage(plan) : [])
  }
  const lastAuthors = new Map<string, LastAuthor>([
    ['s1', 'user'],
    ['s2', 'assistant'],
    ['s3', 'user'],
    ['s4', 'assistant'],
    ['s5', 'assistant'],
    ['s6', 'none'],
    ['s7', 'assistant'],
    ['s8', 'assistant'],
    ['s10', 'user'],
    ['s11', 'user'],
    ['s12', 'assistant'],
  ])
  const threads = new Map<string, ClaraThread[]>([
    [
      'harness-a',
      [
        thread('s1', { created: 10 }),
        thread('s2', { created: 20 }),
        thread('s3', { created: 30 }),
        thread('s4', { created: 40, snoozed: true }),
        thread('s5', { created: 50, archived: 1 }),
        thread('s6', { created: 60 }),
        thread('s7', { created: 70, automation: true }),
        thread('s10', { created: 80 }),
      ],
    ],
    [
      'harness-b',
      [
        thread('s8', { created: 5 }),
        thread('s11', { created: 15 }),
        thread('s12', { created: 25 }),
      ],
    ],
  ])
  const harnessA = threads.get('harness-a')!
  for (let index = 0; index < (options.extraThreads ?? 0); index += 1) {
    const id = `extra-${index}`
    harnessA.push(thread(id, { created: 100 + index }))
    lastAuthors.set(id, 'assistant')
  }
  const storedSignals = new Map<string, ClaraThreadMailboxSignals>()
  const signalKey = (harnessID: string, threadID: string) => `${harnessID}:${threadID}`
  const setSignals = (harnessID: string, threadID: string, signals: ClaraThreadMailboxSignals) => {
    storedSignals.set(signalKey(harnessID, threadID), signals)
  }
  for (const [harnessID, list] of threads) {
    for (const item of list) {
      setSignals(harnessID, item.id, {
        last: lastAuthors.get(item.id) ?? 'none',
        awaitingInput: false,
        lastError: false,
        planReply: false,
      })
    }
  }
  const connections = [
    connection('harness-a', true, true, 2),
    connection('harness-b', true, false, 1),
    connection('harness-c', false, false, 3),
  ]
  const permissions = [
    {
      id: 'permission-s3',
      threadID: 's3',
      action: 'bash',
      resources: ['rm -rf build'],
    },
  ]

  const harness = {
    configured: true,
    generation: 1,
    active: connections[0],
    lastError: undefined,
    harnessId: 'harness-a',
    list: () => connections,
    spaces: {
      get: (spaceID: string) =>
        spaceID === 's_demo'
          ? {
              space: { id: 's_demo', createdAt: 1, updatedAt: 1 },
              projects: [
                {
                  project: { id: 'p_demo', spaceID: 's_demo', createdAt: 1, updatedAt: 1 },
                  locations: (options.projectHarnesses ?? ['harness-a']).map(
                    (harnessID, index) => ({
                      id: `location-${harnessID}`,
                      projectID: 'p_demo',
                      harnessID,
                      directory: '/repo/demo',
                      createdAt: index + 1,
                      updatedAt: index + 1,
                    })
                  ),
                },
              ],
            }
          : undefined,
    },
    overlayThread: (harnessID: string, value: ClaraThread): ClaraThread => {
      const inSpace = harnessID === 'harness-a' || options.threadProjects?.[value.id] !== undefined
      const defaultProjectID = harnessID === 'harness-a' ? 'p_demo' : value.projectID
      const signals = storedSignals.get(signalKey(harnessID, value.id))
      return {
        ...value,
        ...(inSpace || options.threadProjects?.[value.id] ? { spaceID: 's_demo' } : {}),
        projectID: options.threadProjects?.[value.id] ?? defaultProjectID,
        ...(signals ? { signals } : {}),
      }
    },
    metadata: {
      ensureThread: identities.ensureThread,
      publicIdForThread: identities.publicIdForThread,
      threadForPublicId: identities.threadForPublicId,
      signals: (harnessID: string, threadID: string) =>
        storedSignals.get(signalKey(harnessID, threadID)),
      signalsForPublicId: (publicID: string) => {
        const target = identities.threadForPublicId(publicID)
        return target ? storedSignals.get(signalKey(target.harnessID, target.threadID)) : undefined
      },
      setSignals,
    },
    publicThread: identities.publicThread,
    requestFor: async (harnessID: string, input: { path: string; search?: string }) => {
      calls.push(`${harnessID}:${input.path}`)
      requests.push({
        harnessID,
        path: input.path,
        search: input.search ?? '',
      })
      const search = new URLSearchParams(
        input.search?.startsWith('?') ? input.search.slice(1) : input.search
      )
      if (harnessID === 'harness-a') {
        if (input.path === '/threads/active') {
          return json({ data: { s1: { type: 'running' }, s7: { type: 'running' } } })
        }
        if (input.path === '/permissions') {
          return json({ location: { directory: '/repo/demo' }, data: permissions })
        }
        if (input.path === '/threads') {
          const list = threads.get(harnessID) ?? []
          const page = search.get('cursor')
          if (page === 'page-2') {
            return json({
              data: list.slice(4),
              cursor: { previous: 'page-1', next: null },
            })
          }
          return json({
            data: list.slice(0, 4),
            cursor: { previous: null, next: 'page-2' },
          })
        }
        const match = /^\/threads\/([^/]+)\/(messages|forms|context)$/.exec(input.path)
        if (match) {
          const [, threadID, endpoint] = match
          if (endpoint === 'messages') {
            const limit = Number(search.get('limit') ?? '0')
            if (limit > 1) return planPage(threadID!)
            return json({ data: [] })
          }
          if (endpoint === 'context') return contextPage(threadID!)
          if (endpoint === 'forms') return json({ data: [] })
        }
      }
      if (harnessID === 'harness-b') {
        if (input.path === '/threads/active') return json({ data: {} })
        if (input.path === '/permissions') {
          return json({ location: { directory: '/repo/demo' }, data: [] })
        }
        if (input.path === '/threads') {
          return json({
            data: threads.get(harnessID) ?? [],
            cursor: { previous: null, next: null },
          })
        }
        const match = /^\/threads\/([^/]+)\/(messages|forms|context)$/.exec(input.path)
        if (match) {
          const [, threadID, endpoint] = match
          calls.push(`${harnessID}:${threadID}:${endpoint}`)
          if (endpoint === 'messages') {
            const limit = Number(search.get('limit') ?? '0')
            if (limit > 1) return planPage(threadID!)
            return json({ data: [] })
          }
          if (endpoint === 'context') return contextPage(threadID!)
          if (endpoint === 'forms') return json({ data: [] })
          return json({ data: [] })
        }
      }
      return json({ error: { code: 'not_found', message: 'not found' } }, 404)
    },
  } as unknown as HarnessManager

  return {
    harness,
    calls,
    requests,
    setTodos: (threadID, next) => {
      todos.set(threadID, next)
    },
    setPlanInContext: (threadID, next) => {
      contextPlans.set(threadID, next)
    },
    failContext: (threadID) => {
      failedContext.add(threadID)
    },
    setSignals,
    publicID: identities.publicID,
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

function request(path: string): Request {
  return new Request(`http://clara.local${path}`, {
    headers: { authorization: 'Bearer secret' },
  })
}

type ActivityBody = {
  data: Array<{
    harnessID: string
    thread: ClaraThread
    mailbox: 'inbox' | 'outbox'
    todos?: Array<{ content: string; status: string }>
    todosUnavailable?: boolean
    todosSkipped?: boolean
  }>
  harnesses: Array<{
    harnessID: string
    ok: boolean
    code?: string
    online: boolean
    createdAt: number
  }>
}

describe('activity threads', () => {
  it('lists attention and working threads from every online harness in a stable order', async () => {
    const fake = fakeHarness()
    const api = createTestApi(fake.harness)

    const response = await api.fetch(request('/v1/activity/threads'))
    expect(response.status).toBe(200)
    const body = (await response.json()) as ActivityBody

    expect(body.data.map((item) => `${item.harnessID}:${item.thread.harnessThreadID}`)).toEqual([
      'harness-b:s8',
      'harness-b:s11',
      'harness-b:s12',
      'harness-a:s1',
      'harness-a:s2',
      'harness-a:s3',
      'harness-a:s10',
    ])
    expect(body.data.map((item) => `${item.thread.harnessThreadID}:${item.mailbox}`)).toEqual([
      's8:inbox',
      's11:inbox',
      's12:inbox',
      's1:outbox',
      's2:inbox',
      's3:inbox',
      's10:inbox',
    ])
    expect(body.data[0]?.thread.id).toBe(fake.publicID('harness-b', 's8'))
    expect(body.data[0]?.thread.harnessThreadID).toBe('s8')
    expect(body.data[0]?.thread.harnessProjectID).toBe('hp1')
    expect(body.data.find((item) => item.thread.harnessThreadID === 's1')?.thread.projectID).toBe(
      'p_demo'
    )
    expect(body.data.find((item) => item.thread.harnessThreadID === 's1')?.todos).toEqual([
      { content: 'Ship it', status: 'in_progress' },
      { content: 'Write docs', status: 'pending' },
    ])
    expect(body.data.some((item) => item.thread.harnessThreadID === 's7')).toBe(false)
    expect(body.data.some((item) => item.thread.harnessThreadID === 's4')).toBe(false)
    expect(body.data.some((item) => item.thread.harnessThreadID === 's5')).toBe(false)
    expect(body.data.some((item) => item.thread.harnessThreadID === 's6')).toBe(false)

    expect(body.harnesses).toMatchObject([
      { harnessID: 'harness-b', ok: true, online: true, createdAt: 1 },
      { harnessID: 'harness-a', ok: true, online: true, createdAt: 2 },
      { harnessID: 'harness-c', ok: false, code: 'offline', online: false, createdAt: 3 },
    ])
    expect(fake.calls.some((call) => call.startsWith('harness-c:'))).toBe(false)
  })

  it('scopes activity to one space across all of its projects, locations, and harnesses', async () => {
    const fake = fakeHarness({
      projectHarnesses: ['harness-a', 'harness-b'],
      threadProjects: { s8: 'p_demo' },
    })
    const api = createTestApi(fake.harness)

    const body = (await (
      await api.fetch(request('/v1/activity/threads?space=s_demo'))
    ).json()) as ActivityBody

    expect(body.data.map((item) => `${item.harnessID}:${item.thread.harnessThreadID}`)).toEqual([
      'harness-b:s8',
      'harness-a:s1',
      'harness-a:s2',
      'harness-a:s3',
      'harness-a:s10',
    ])
    expect(body.harnesses.map((item) => item.harnessID)).toEqual(['harness-b', 'harness-a'])
    expect(fake.calls.some((call) => call.startsWith('harness-c:'))).toBe(false)
  })

  it('reports offline harnesses that belong to the space', async () => {
    const fake = fakeHarness({ projectHarnesses: ['harness-a', 'harness-c'] })
    const api = createTestApi(fake.harness)

    const body = (await (
      await api.fetch(request('/v1/activity/threads?space=s_demo'))
    ).json()) as ActivityBody

    expect(body.data.every((item) => item.harnessID === 'harness-a')).toBe(true)
    expect(body.harnesses).toMatchObject([
      { harnessID: 'harness-a', ok: true, online: true },
      { harnessID: 'harness-c', ok: false, online: false, code: 'offline' },
    ])
  })

  it('returns no activity when the space has no projects', async () => {
    const fake = fakeHarness({ projectHarnesses: [] })
    const api = createTestApi(fake.harness)

    const body = (await (
      await api.fetch(request('/v1/activity/threads?space=s_demo'))
    ).json()) as ActivityBody

    expect(body).toEqual({ data: [], harnesses: [] })
  })

  it('rejects activity for an unknown space', async () => {
    const fake = fakeHarness()
    const api = createTestApi(fake.harness)

    const response = await api.fetch(request('/v1/activity/threads?space=missing'))

    expect(response.status).toBe(404)
    const body = (await response.json()) as { error: { code: string } }
    expect(body.error.code).toBe('not_found')
  })

  it('scopes the deprecated running route to the space too', async () => {
    const fake = fakeHarness({ projectHarnesses: ['harness-a'] })
    const api = createTestApi(fake.harness)

    const body = (await (
      await api.fetch(request('/v1/activity/running?space=s_demo'))
    ).json()) as ActivityBody

    expect(body.data.map((item) => item.thread.harnessThreadID)).toEqual(['s1'])
    expect(body.harnesses.map((item) => item.harnessID)).toEqual(['harness-a'])
  })

  it('caps plan loading while keeping every thread and its position', async () => {
    const fake = fakeHarness({ extraThreads: 60 })
    const api = createTestApi(fake.harness)

    const body = (await (await api.fetch(request('/v1/activity/threads'))).json()) as ActivityBody

    expect(body.data.length).toBeGreaterThan(60)
    expect(body.data.some((item) => item.todosSkipped)).toBe(true)
    expect(
      body.data.filter((item) => item.mailbox === 'outbox').every((item) => !item.todosSkipped)
    ).toBe(true)
    expect(
      body.data.every(
        (item, index) =>
          index === 0 ||
          item.thread.time.created >= body.data[index - 1]!.thread.time.created ||
          item.harnessID !== body.data[index - 1]!.harnessID
      )
    ).toBe(true)
  })

  it('falls back to thread context when the plan predates the message page', async () => {
    const fake = fakeHarness()
    fake.setPlanInContext('s2', [{ content: 'Old plan', status: 'in_progress' }])
    const api = createTestApi(fake.harness)

    const body = (await (await api.fetch(request('/v1/activity/threads'))).json()) as ActivityBody

    expect(body.data.find((item) => item.thread.harnessThreadID === 's2')?.todos).toEqual([
      { content: 'Old plan', status: 'in_progress' },
    ])
    expect(fake.calls).toContain('harness-a:/threads/s2/context')
  })

  it('reports no plan when the context fallback fails', async () => {
    const fake = fakeHarness()
    fake.setPlanInContext('s2', [{ content: 'Old plan', status: 'in_progress' }])
    fake.failContext('s2')
    const api = createTestApi(fake.harness)

    const body = (await (await api.fetch(request('/v1/activity/threads'))).json()) as ActivityBody
    const item = body.data.find((entry) => entry.thread.harnessThreadID === 's2')

    expect(item?.todos).toBeUndefined()
    expect(item?.todosUnavailable).toBeUndefined()
    expect(body.harnesses.find((harness) => harness.harnessID === 'harness-a')?.ok).toBe(true)
  })

  it('does not read context when the message page holds the whole transcript', async () => {
    const fake = fakeHarness()
    const api = createTestApi(fake.harness)

    await api.fetch(request('/v1/activity/threads'))

    expect(fake.calls).not.toContain('harness-a:/threads/s3/context')
  })

  it('keeps a cleared plan instead of reviving a stale context plan', async () => {
    const fake = fakeHarness()
    fake.setTodos('s1', [])
    fake.setPlanInContext('s1', [{ content: 'Stale', status: 'pending' }])
    const api = createTestApi(fake.harness)

    const body = (await (await api.fetch(request('/v1/activity/threads'))).json()) as ActivityBody

    expect(body.data.find((item) => item.thread.harnessThreadID === 's1')?.todos).toEqual([])
    expect(fake.calls).not.toContain('harness-a:/threads/s1/context')
  })

  it('bypasses the plan cache for a manual refresh', async () => {
    const fake = fakeHarness()
    const api = createTestApi(fake.harness)
    const first = (await (await api.fetch(request('/v1/activity/threads'))).json()) as ActivityBody
    expect(first.data.find((item) => item.thread.harnessThreadID === 's1')?.todos).toEqual([
      { content: 'Ship it', status: 'in_progress' },
      { content: 'Write docs', status: 'pending' },
    ])

    fake.setTodos('s1', [{ content: 'Finished', status: 'completed' }])
    const cached = (await (await api.fetch(request('/v1/activity/threads'))).json()) as ActivityBody
    expect(cached.data.find((item) => item.thread.harnessThreadID === 's1')?.todos).toEqual([
      { content: 'Ship it', status: 'in_progress' },
      { content: 'Write docs', status: 'pending' },
    ])

    const refreshed = (await (
      await api.fetch(request('/v1/activity/threads?refresh=true'))
    ).json()) as ActivityBody
    expect(refreshed.data.find((item) => item.thread.harnessThreadID === 's1')?.todos).toEqual([
      { content: 'Finished', status: 'completed' },
    ])
  })

  it('classifies activity from stored signals without reading signal messages or forms', async () => {
    const fake = fakeHarness()
    fake.setSignals('harness-b', 's8', {
      last: 'user',
      awaitingInput: false,
      lastError: false,
      planReply: false,
    })
    fake.setSignals('harness-b', 's11', {
      last: 'user',
      awaitingInput: true,
      lastError: false,
      planReply: false,
    })
    const api = createTestApi(fake.harness)

    const body = (await (await api.fetch(request('/v1/activity/threads'))).json()) as ActivityBody

    expect(body.harnesses).toMatchObject([
      { harnessID: 'harness-b', ok: true, online: true },
      { harnessID: 'harness-a', ok: true, online: true },
      { harnessID: 'harness-c', ok: false, code: 'offline', online: false },
    ])
    const s8 = body.data.find((item) => item.thread.harnessThreadID === 's8')
    expect(s8?.mailbox).toBe('inbox')
    expect(s8?.thread.signals).toEqual({
      last: 'user',
      awaitingInput: false,
      lastError: false,
      planReply: false,
    })
    const s11 = body.data.find((item) => item.thread.harnessThreadID === 's11')
    expect(s11?.mailbox).toBe('inbox')
    expect(s11?.thread.signals).toEqual({
      last: 'user',
      awaitingInput: true,
      lastError: false,
      planReply: false,
    })

    const signalReads = fake.requests.filter((entry) => {
      if (/^\/threads\/[^/]+\/forms$/.test(entry.path)) return true
      if (!/^\/threads\/[^/]+\/messages$/.test(entry.path)) return false
      const search = new URLSearchParams(
        entry.search.startsWith('?') ? entry.search.slice(1) : entry.search
      )
      return search.get('limit') === '1'
    })
    expect(signalReads).toEqual([])
  })

  it('keeps only running threads on the deprecated running route', async () => {
    const fake = fakeHarness()
    const api = createTestApi(fake.harness)

    const body = (await (await api.fetch(request('/v1/activity/running'))).json()) as ActivityBody

    expect(body.data.map((item) => item.thread.harnessThreadID)).toEqual(['s1'])
    expect(body.data.every((item) => item.mailbox === 'outbox')).toBe(true)
  })

  it('returns an empty result when no harnesses are paired', async () => {
    const harness = {
      configured: false,
      generation: 0,
      active: undefined,
      lastError: undefined,
      harnessId: undefined,
      list: () => [],
    } as unknown as HarnessManager
    const api = createTestApi(harness)

    const response = await api.fetch(request('/v1/activity/threads'))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ data: [], harnesses: [] })
  })

  it('rejects the request when harness access is disabled', async () => {
    const fake = fakeHarness()
    const deps: ApiDependencies = {
      harness: fake.harness,
      info: { version: '0.1.0', protocol: 1 },
      startedAt: 1000,
      canAccess: () => false,
      sessionCount: () => 0,
      log: () => undefined,
    }
    const api = createApiApp(deps, { token: 'secret' })

    const response = await api.fetch(request('/v1/activity/threads'))
    expect(response.status).toBe(403)
    const body = (await response.json()) as { error: { code: string } }
    expect(body.error.code).toBe('disabled')
  })
})
