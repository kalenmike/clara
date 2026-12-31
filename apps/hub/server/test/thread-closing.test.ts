import { describe, expect, it, vi } from 'vitest'
import type {
  ClaraBackgroundWork,
  ClaraClosingWork,
  ClaraThread,
  ClaraThreadBackgroundWork,
} from '@clara/api-contract'
import { createApiApp } from '../src/api/app.ts'
import type { ApiDependencies } from '../src/api/context.ts'
import type { HarnessManager } from '../src/harness/manager.ts'
import type { HarnessConnection, HarnessRequestInput } from '../src/harness/types.ts'
import type { ThreadResumeService } from '../src/threads/resume.ts'
import { createThreadIdentities } from './support/thread-identities.ts'

type RecordedRequest = {
  harnessID: string
  method: string
  path: string
  body?: unknown
}

type HarnessOptions = {
  id: string
  online?: boolean
  background?: boolean
  backgroundStop?: boolean
}

type FakeRuns = {
  closing: ReturnType<typeof vi.fn>
  stopped: ReturnType<typeof vi.fn>
  closeFailed: ReturnType<typeof vi.fn>
  closingRoot: ReturnType<typeof vi.fn>
}

type FixtureOptions = {
  harnesses?: HarnessOptions[]
}

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function thread(id: string, extra: Partial<ClaraThread> = {}): ClaraThread {
  return {
    id,
    harnessProjectID: 'project-a',
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 2 },
    location: { directory: '/repo/demo' },
    ...extra,
  }
}

function backgroundWork(overrides: Partial<ClaraBackgroundWork> = {}): ClaraBackgroundWork {
  return {
    id: 'work-1',
    kind: 'command',
    name: 'Bash',
    status: 'running',
    time: { started: 1, updated: 2 },
    ...overrides,
  }
}

function connection(options: HarnessOptions): HarnessConnection {
  return {
    id: `connection-${options.id}`,
    harnessId: options.id,
    kind: 'claude',
    label: `Harness ${options.id}`,
    transport: 'local',
    online: options.online ?? true,
    capabilities: {
      ...(options.background ? { background: true } : {}),
      ...(options.backgroundStop ? { backgroundStop: true } : {}),
    },
    credentialConfigured: true,
    createdAt: 1,
    updatedAt: 1,
  }
}

function fakeRuns(): FakeRuns {
  return {
    closing: vi.fn(),
    stopped: vi.fn(),
    closeFailed: vi.fn(),
    closingRoot: vi.fn(),
  }
}

function fixture(options: FixtureOptions = {}) {
  const harnessOptions = options.harnesses ?? [
    { id: 'harness-a', background: true, backgroundStop: true },
  ]
  const connections = harnessOptions.map(connection)
  const identities = createThreadIdentities()
  const runs = fakeRuns()
  const requests: RecordedRequest[] = []
  const active = new Map<string, Set<string>>()
  const background = new Map<string, ClaraThreadBackgroundWork[]>()
  const threads = new Map<string, ClaraThread>()
  const failActive = new Set<string>()
  const failBackground = new Set<string>()
  const failInterrupt = new Set<string>()
  const falseInterrupt = new Set<string>()
  const failBackgroundStop = new Set<string>()
  const falseBackgroundStop = new Set<string>()

  const threadKey = (harnessID: string, threadID: string) => `${harnessID}:${threadID}`
  const backgroundKey = (harnessID: string, threadID: string, workID: string) =>
    `${harnessID}:${threadID}:${workID}`

  const harness = {
    list: () => connections,
    connection: (harnessID: string) => connections.find((item) => item.harnessId === harnessID),
    metadata: {
      ensureThread: identities.ensureThread,
      threadForPublicId: identities.threadForPublicId,
      publicIdForThread: identities.publicIdForThread,
    },
    requestFor: async (harnessID: string, input: HarnessRequestInput): Promise<Response> => {
      requests.push({
        harnessID,
        method: input.method,
        path: input.path,
        ...(input.body === undefined ? {} : { body: JSON.parse(input.body) as unknown }),
      })
      if (input.method === 'GET' && input.path === '/threads/active') {
        if (failActive.has(harnessID)) {
          return json({ error: { code: 'upstream_error', message: 'active failed' } }, 500)
        }
        const ids = [...(active.get(harnessID) ?? [])]
        return json({
          data: Object.fromEntries(ids.map((id) => [id, { type: 'running' }])),
        })
      }
      if (input.method === 'GET' && input.path === '/threads/background') {
        if (failBackground.has(harnessID)) {
          return json({ error: { code: 'upstream_error', message: 'background failed' } }, 500)
        }
        return json({ data: background.get(harnessID) ?? [] })
      }
      const backgroundStop = /^\/threads\/([^/]+)\/background\/([^/]+)\/stop$/.exec(input.path)
      if (input.method === 'POST' && backgroundStop) {
        const owner = decodeURIComponent(backgroundStop[1]!)
        const workID = decodeURIComponent(backgroundStop[2]!)
        const key = backgroundKey(harnessID, owner, workID)
        if (failBackgroundStop.has(key)) {
          return json({ error: { code: 'upstream_error', message: 'stop failed' } }, 500)
        }
        if (falseBackgroundStop.has(key)) return json({ stopped: false })
        const list = background.get(harnessID) ?? []
        background.set(
          harnessID,
          list.filter((item) => item.threadID !== owner || item.work.id !== workID)
        )
        return json({ stopped: true })
      }
      const interrupt = /^\/threads\/([^/]+)\/interrupt$/.exec(input.path)
      if (input.method === 'POST' && interrupt) {
        const threadID = decodeURIComponent(interrupt[1]!)
        const key = threadKey(harnessID, threadID)
        if (failInterrupt.has(key)) {
          return json({ error: { code: 'upstream_error', message: 'interrupt failed' } }, 500)
        }
        if (falseInterrupt.has(key)) return json({ interrupted: false })
        active.get(harnessID)?.delete(threadID)
        return json({ interrupted: true })
      }
      if (input.method === 'GET') {
        const detail = /^\/threads\/([^/]+)$/.exec(input.path)
        if (detail) {
          const item = threads.get(threadKey(harnessID, decodeURIComponent(detail[1]!)))
          return item
            ? json(item)
            : json({ error: { code: 'not_found', message: 'thread not found' } }, 404)
        }
      }
      return json({ error: { code: 'not_found', message: `unhandled ${input.path}` } }, 404)
    },
  }

  const deps: ApiDependencies = {
    harness: harness as unknown as HarnessManager,
    info: { version: '0.1.0', protocol: 1 },
    startedAt: 1,
    canAccess: () => true,
    sessionCount: () => 0,
    threadRuns: () => runs as unknown as ThreadResumeService,
    log: () => undefined,
  }

  return {
    deps,
    runs,
    requests,
    active: (harnessID: string, ...ids: string[]) => {
      active.set(harnessID, new Set(ids))
    },
    background: (harnessID: string, items: ClaraThreadBackgroundWork[]) => {
      background.set(harnessID, items)
    },
    addThread: (harnessID: string, item: ClaraThread) => {
      threads.set(threadKey(harnessID, item.id), item)
    },
    failActive: (harnessID: string) => failActive.add(harnessID),
    failBackground: (harnessID: string) => failBackground.add(harnessID),
    failInterrupt: (harnessID: string, threadID: string) =>
      failInterrupt.add(threadKey(harnessID, threadID)),
    falseInterrupt: (harnessID: string, threadID: string) =>
      falseInterrupt.add(threadKey(harnessID, threadID)),
    failBackgroundStop: (harnessID: string, threadID: string, workID: string) =>
      failBackgroundStop.add(backgroundKey(harnessID, threadID, workID)),
    falseBackgroundStop: (harnessID: string, threadID: string, workID: string) =>
      falseBackgroundStop.add(backgroundKey(harnessID, threadID, workID)),
    publicID: (harnessID: string, threadID: string) => identities.ensureThread(harnessID, threadID),
  }
}

function createTestApi(deps: ApiDependencies) {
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

describe('closing work routes', () => {
  it('lists primary and nested subthreads with top-level roots and dedupes background agents', async () => {
    const fake = fixture()
    const api = createTestApi(fake.deps)
    fake.addThread('harness-a', thread('main', { title: 'Main' }))
    fake.addThread(
      'harness-a',
      thread('subagent:main:agent1', { parentID: 'main', title: 'Agent One' })
    )
    fake.addThread(
      'harness-a',
      thread('subagent:main:agent2', {
        parentID: 'subagent:main:agent1',
        title: 'Agent Two',
      })
    )
    fake.addThread(
      'harness-a',
      thread('fork1', {
        parentID: 'main',
        fork: { threadID: 'main', boundary: { type: 'through', messageID: 'm1' } },
        title: 'Fork',
      })
    )
    fake.active('harness-a', 'main', 'subagent:main:agent1', 'subagent:main:agent2', 'fork1')
    fake.background('harness-a', [
      {
        threadID: 'main',
        work: backgroundWork({ id: 'bash-1', command: 'pnpm dev', summary: 'running' }),
      },
      {
        threadID: 'main',
        work: backgroundWork({ id: 'agent1', kind: 'agent', name: 'general-purpose' }),
      },
      {
        threadID: 'main',
        work: backgroundWork({ id: 'agent1', kind: 'agent', name: 'general-purpose' }),
      },
    ])

    const response = await api.fetch(request('/v1/threads/closing'))
    expect(response.status).toBe(200)
    const body = (await response.json()) as ClaraClosingWork
    const pub = fake.publicID
    const threads = new Map(body.threads.map((item) => [item.threadID, item]))

    expect(threads.get(pub('harness-a', 'main'))).toEqual({
      threadID: pub('harness-a', 'main'),
      harnessID: 'harness-a',
      rootThreadID: pub('harness-a', 'main'),
      title: 'Main',
    })
    expect(threads.get(pub('harness-a', 'subagent:main:agent1'))).toEqual({
      threadID: pub('harness-a', 'subagent:main:agent1'),
      harnessID: 'harness-a',
      rootThreadID: pub('harness-a', 'main'),
      parentID: pub('harness-a', 'main'),
      title: 'Agent One',
    })
    expect(threads.get(pub('harness-a', 'subagent:main:agent2'))).toEqual({
      threadID: pub('harness-a', 'subagent:main:agent2'),
      harnessID: 'harness-a',
      rootThreadID: pub('harness-a', 'main'),
      parentID: pub('harness-a', 'subagent:main:agent1'),
      title: 'Agent Two',
    })
    expect(threads.get(pub('harness-a', 'fork1'))).toEqual({
      threadID: pub('harness-a', 'fork1'),
      harnessID: 'harness-a',
      rootThreadID: pub('harness-a', 'fork1'),
      title: 'Fork',
    })
    expect(body.background).toEqual([
      {
        threadID: pub('harness-a', 'main'),
        harnessID: 'harness-a',
        workID: 'bash-1',
        kind: 'command',
        name: 'Bash',
        command: 'pnpm dev',
        summary: 'running',
        stoppable: true,
      },
    ])
  })

  it('marks background work stoppable only when both capabilities exist', async () => {
    const fake = fixture({
      harnesses: [
        { id: 'harness-a', background: true, backgroundStop: true },
        { id: 'harness-b', background: true },
        { id: 'harness-c' },
      ],
    })
    const api = createTestApi(fake.deps)
    for (const harnessID of ['harness-a', 'harness-b', 'harness-c']) {
      fake.addThread(harnessID, thread('main'))
      fake.active(harnessID, 'main')
    }
    fake.background('harness-a', [{ threadID: 'main', work: backgroundWork({ id: 'a-work' }) }])
    fake.background('harness-b', [{ threadID: 'main', work: backgroundWork({ id: 'b-work' }) }])
    fake.background('harness-c', [{ threadID: 'main', work: backgroundWork({ id: 'c-work' }) }])

    const response = await api.fetch(request('/v1/threads/closing'))
    expect(response.status).toBe(200)
    const body = (await response.json()) as ClaraClosingWork
    expect(body.background.map((item) => [item.harnessID, item.workID, item.stoppable])).toEqual([
      ['harness-a', 'a-work', true],
      ['harness-b', 'b-work', false],
    ])
    const backgroundReads = fake.requests
      .filter((item) => item.path === '/threads/background')
      .map((item) => item.harnessID)
    expect(backgroundReads).toEqual(['harness-a', 'harness-b'])
  })

  it('returns partial closing work when one harness fails and throws when all fail', async () => {
    const fake = fixture({
      harnesses: [{ id: 'harness-a' }, { id: 'harness-b' }],
    })
    const api = createTestApi(fake.deps)
    fake.addThread('harness-a', thread('main'))
    fake.active('harness-a', 'main')
    fake.addThread('harness-b', thread('main'))
    fake.active('harness-b', 'main')
    fake.failActive('harness-b')

    const partial = await api.fetch(request('/v1/threads/closing'))
    expect(partial.status).toBe(200)
    const body = (await partial.json()) as ClaraClosingWork
    expect(body.threads.map((item) => item.harnessID)).toEqual(['harness-a'])

    fake.failActive('harness-a')
    const failed = await api.fetch(request('/v1/threads/closing'))
    expect(failed.status).toBe(502)
  })

  it('stops a primary thread for a closing client and marks it closed for resume', async () => {
    const fake = fixture()
    const api = createTestApi(fake.deps)
    fake.addThread('harness-a', thread('main'))
    fake.active('harness-a', 'main')
    const publicMain = fake.publicID('harness-a', 'main')

    const response = await api.fetch(post('/v1/threads/closing/stop', { threads: [publicMain] }))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ threads: [], background: [] })
    expect(fake.runs.closing).toHaveBeenCalledWith('harness-a', 'main')
    expect(fake.runs.closeFailed).not.toHaveBeenCalled()
    const interrupt = fake.requests.find((item) => item.path === '/threads/main/interrupt')
    expect(interrupt).toMatchObject({
      harnessID: 'harness-a',
      method: 'POST',
      body: {},
    })
  })

  it('stops a subthread without marking the child and closes the idle top-level root', async () => {
    const fake = fixture()
    const api = createTestApi(fake.deps)
    fake.addThread('harness-a', thread('main'))
    fake.addThread('harness-a', thread('sub1', { parentID: 'main' }))
    fake.addThread('harness-a', thread('sub2', { parentID: 'sub1' }))
    fake.active('harness-a', 'sub2')
    const publicSub = fake.publicID('harness-a', 'sub2')

    const response = await api.fetch(post('/v1/threads/closing/stop', { threads: [publicSub] }))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ threads: [], background: [] })
    expect(fake.runs.stopped).toHaveBeenCalledWith('harness-a', 'sub2')
    expect(fake.runs.closing).not.toHaveBeenCalled()
    expect(fake.runs.closingRoot).toHaveBeenCalledWith('harness-a', 'main')
    expect(fake.runs.closingRoot).not.toHaveBeenCalledWith('harness-a', 'sub1')
    const interrupt = fake.requests.find((item) => item.path === '/threads/sub2/interrupt')
    expect(interrupt).toMatchObject({ method: 'POST', body: {} })
  })

  it('does not resume the root when a subthread was already finished', async () => {
    const fake = fixture()
    const api = createTestApi(fake.deps)
    fake.addThread('harness-a', thread('main'))
    fake.addThread('harness-a', thread('sub', { parentID: 'main' }))
    fake.active('harness-a', 'sub')
    fake.falseInterrupt('harness-a', 'sub')
    const publicSub = fake.publicID('harness-a', 'sub')

    const response = await api.fetch(post('/v1/threads/closing/stop', { threads: [publicSub] }))
    expect(response.status).toBe(200)
    expect(fake.runs.stopped).toHaveBeenCalledWith('harness-a', 'sub')
    expect(fake.runs.closingRoot).not.toHaveBeenCalled()
  })

  it('stops stoppable background work and leaves non-stoppable work in remaining', async () => {
    const fake = fixture({
      harnesses: [
        { id: 'harness-a', background: true, backgroundStop: true },
        { id: 'harness-b', background: true },
      ],
    })
    const api = createTestApi(fake.deps)
    fake.background('harness-a', [{ threadID: 'main', work: backgroundWork({ id: 'work-a' }) }])
    fake.background('harness-b', [{ threadID: 'main', work: backgroundWork({ id: 'work-b' }) }])
    const ownerA = fake.publicID('harness-a', 'main')
    const ownerB = fake.publicID('harness-b', 'main')

    const response = await api.fetch(
      post('/v1/threads/closing/stop', {
        background: [
          { threadID: ownerA, workID: 'work-a' },
          { threadID: ownerB, workID: 'work-b' },
        ],
      })
    )
    expect(response.status).toBe(200)
    const body = (await response.json()) as ClaraClosingWork
    expect(body.background).toEqual([
      {
        threadID: ownerB,
        harnessID: 'harness-b',
        workID: 'work-b',
        kind: 'command',
        name: 'Bash',
        stoppable: false,
      },
    ])
    const stops = fake.requests.filter((item) => item.path.endsWith('/stop'))
    expect(stops.map((item) => [item.harnessID, item.path])).toEqual([
      ['harness-a', '/threads/main/background/work-a/stop'],
    ])
  })

  it('keeps background work when a stop is rejected or returns false', async () => {
    const fake = fixture()
    const api = createTestApi(fake.deps)
    fake.background('harness-a', [
      { threadID: 'main', work: backgroundWork({ id: 'work-false' }) },
      { threadID: 'main', work: backgroundWork({ id: 'work-fail' }) },
    ])
    fake.falseBackgroundStop('harness-a', 'main', 'work-false')
    fake.failBackgroundStop('harness-a', 'main', 'work-fail')
    const owner = fake.publicID('harness-a', 'main')

    const response = await api.fetch(
      post('/v1/threads/closing/stop', {
        background: [
          { threadID: owner, workID: 'work-false' },
          { threadID: owner, workID: 'work-fail' },
        ],
      })
    )
    expect(response.status).toBe(200)
    const body = (await response.json()) as ClaraClosingWork
    expect(body.background.map((item) => item.workID).sort()).toEqual(['work-fail', 'work-false'])
  })

  it('keeps failed thread stops in remaining and does not close the subthread root', async () => {
    const fake = fixture()
    const api = createTestApi(fake.deps)
    fake.addThread('harness-a', thread('main'))
    fake.addThread('harness-a', thread('sub', { parentID: 'main' }))
    fake.active('harness-a', 'main', 'sub')
    fake.failInterrupt('harness-a', 'main')
    fake.failInterrupt('harness-a', 'sub')
    const publicMain = fake.publicID('harness-a', 'main')
    const publicSub = fake.publicID('harness-a', 'sub')

    const response = await api.fetch(
      post('/v1/threads/closing/stop', { threads: [publicMain, publicSub] })
    )
    expect(response.status).toBe(200)
    const body = (await response.json()) as ClaraClosingWork
    expect(body.threads.map((item) => item.threadID).sort()).toEqual([publicMain, publicSub].sort())
    expect(fake.runs.closing).toHaveBeenCalledWith('harness-a', 'main')
    expect(fake.runs.closeFailed).toHaveBeenCalledWith('harness-a', 'main')
    expect(fake.runs.stopped).toHaveBeenCalledWith('harness-a', 'sub')
    expect(fake.runs.closingRoot).not.toHaveBeenCalled()
  })
})
