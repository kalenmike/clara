import { hostname } from 'node:os'
import { describe, expect, it } from 'vitest'
import type {
  ClaraBackgroundWork,
  ClaraEvent,
  ClaraPermissionRequest,
  ClaraRunningThread,
  ClaraRunningToolsResponse,
  ClaraThread,
  ClaraThreadMessage,
} from '@clara/api-contract'
import type { HostResourceMetrics } from '@clara/shared-types'
import { createApiApp } from '../src/api/app.ts'
import type { ApiDependencies } from '../src/api/context.ts'
import { HostMetricsCache } from '../src/harness/host-metrics.ts'
import type { HarnessHostResources, HarnessManager } from '../src/harness/manager.ts'
import { RunningActivityService } from '../src/activity/running.ts'
import { createThreadIdentities } from './support/thread-identities.ts'

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function thread(id: string, spaceID: string, projectID: string): ClaraThread {
  return {
    id,
    title: `${spaceID} thread`,
    harnessProjectID: `hp-${projectID}`,
    spaceID,
    projectID,
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 1 },
    location: { directory: `/repo/${projectID}` },
  }
}

function runningCommand(): ClaraThreadMessage {
  return {
    id: 'message-1',
    type: 'assistant',
    time: { created: 1_000 },
    agent: 'build',
    model: { id: 'model', providerID: 'provider' },
    content: [
      {
        type: 'tool',
        id: 'cmd-1',
        name: 'bash',
        time: { created: 1_000, ran: 1_500 },
        state: { status: 'running', input: { command: 'pnpm test --watch' }, metadata: {} },
      },
      {
        type: 'tool',
        id: 'edit-1',
        name: 'edit',
        time: { created: 1_100, ran: 1_200 },
        state: { status: 'running', input: { filePath: 'src/app.ts' }, metadata: {} },
      },
      {
        type: 'tool',
        id: 'done-1',
        name: 'bash',
        time: { created: 900, completed: 950 },
        state: {
          status: 'completed',
          input: { command: 'echo done' },
          content: [{ type: 'text', text: 'done' }],
        },
      },
    ],
  }
}

type FakeOptions = {
  permissions?: ClaraPermissionRequest[]
  permissionsByHarness?: Record<string, ClaraPermissionRequest[]>
  online?: { a: boolean; b: boolean }
  resources?: Record<string, HarnessHostResources>
  hostCalls?: { value: number }
  /** Harness A advertises the background work snapshot route. */
  background?: boolean
}

type FakeState = {
  active: Map<string, Set<string>>
  threads: Map<string, ClaraThread>
  messages: Map<string, ClaraThreadMessage[]>
  permissions: Map<string, ClaraPermissionRequest[]>
  failActive: Set<string>
  failPermissions: Set<string>
  failThreadMetadata: Set<string>
  failThreadMessages: Set<string>
  background: Map<string, { threadID: string; work: ClaraBackgroundWork }[]>
  backgroundCalls: number
}

function hostResourceMetrics(): HostResourceMetrics {
  return {
    sampledAt: new Date(2_000).toISOString(),
    platform: 'linux',
    arch: 'x64',
    cpu: { cores: 2, hostCores: 4, usagePercent: 25, source: 'cgroup' },
    memory: {
      totalBytes: 4 * 1024 ** 3,
      freeBytes: 1024 ** 3,
      usedPercent: 75,
      source: 'cgroup',
      hostTotalBytes: 16 * 1024 ** 3,
    },
    disks: [
      {
        label: 'Adapter data',
        path: '/data',
        totalBytes: 100,
        freeBytes: 25,
        usedPercent: 75,
      },
    ],
  }
}

function fakeDeps(options: FakeOptions = {}) {
  const identities = createThreadIdentities()
  const connections = [
    {
      id: 'connection-a',
      harnessId: 'harness-a',
      kind: 'opencode',
      label: 'Harness A',
      host: { hostname: 'dev-box', installMethod: 'local' as const },
      transport: 'local' as const,
      online: options.online?.a ?? true,
      capabilities: options.background ? { background: true } : {},
      credentialConfigured: true,
      createdAt: 1,
      updatedAt: 1,
    },
    {
      id: 'connection-b',
      harnessId: 'harness-b',
      kind: 'opencode',
      label: 'Harness B',
      transport: 'local' as const,
      online: options.online?.b ?? true,
      capabilities: {},
      credentialConfigured: true,
      createdAt: 2,
      updatedAt: 2,
    },
  ]
  const spaces = new Map([
    [
      's1',
      {
        space: { id: 's1', createdAt: 1, updatedAt: 1 },
        projects: [
          {
            project: { id: 'p1', spaceID: 's1', createdAt: 1, updatedAt: 1 },
            locations: [
              {
                id: 'l1',
                projectID: 'p1',
                harnessID: 'harness-a',
                directory: '/repo/p1',
                createdAt: 1,
                updatedAt: 1,
              },
            ],
          },
        ],
      },
    ],
    [
      's2',
      {
        space: { id: 's2', createdAt: 1, updatedAt: 1 },
        projects: [
          {
            project: { id: 'p2', spaceID: 's2', createdAt: 1, updatedAt: 1 },
            locations: [
              {
                id: 'l2',
                projectID: 'p2',
                harnessID: 'harness-b',
                directory: '/repo/p2',
                createdAt: 1,
                updatedAt: 1,
              },
            ],
          },
        ],
      },
    ],
  ])
  const defaultPermissions = options.permissions ?? []
  const state: FakeState = {
    active: new Map([
      ['harness-a', new Set(['t1'])],
      ['harness-b', new Set(['t2'])],
    ]),
    threads: new Map([
      ['harness-a:t1', thread('t1', 's1', 'p1')],
      ['harness-b:t2', thread('t2', 's2', 'p2')],
    ]),
    messages: new Map([
      ['harness-a:t1', [runningCommand()]],
      ['harness-b:t2', [runningCommand()]],
    ]),
    permissions: new Map([
      ['harness-a', [...(options.permissionsByHarness?.['harness-a'] ?? defaultPermissions)]],
      ['harness-b', [...(options.permissionsByHarness?.['harness-b'] ?? defaultPermissions)]],
    ]),
    failActive: new Set(),
    failPermissions: new Set(),
    failThreadMetadata: new Set(),
    failThreadMessages: new Set(),
    background: new Map(),
    backgroundCalls: 0,
  }

  const harness = {
    generation: 1,
    list: () => connections,
    hostResources: async (harnessID: string) => {
      if (options.hostCalls) options.hostCalls.value += 1
      return options.resources?.[harnessID] ?? { state: 'unsupported' as const }
    },
    spaces: { get: (id: string) => spaces.get(id) },
    overlayThread: (harnessID: string, item: ClaraThread): ClaraThread => ({
      ...item,
      ...(harnessID === 'harness-a'
        ? { spaceID: 's1', projectID: 'p1' }
        : { spaceID: 's2', projectID: 'p2' }),
    }),
    metadata: {
      ensureThread: identities.ensureThread,
      publicIdForThread: identities.publicIdForThread,
      threadForPublicId: identities.threadForPublicId,
    },
    publicThread: identities.publicThread,
    requestFor: async (harnessID: string, input: { path: string }) => {
      if (input.path === '/threads/active') {
        if (state.failActive.has(harnessID)) {
          return json({ error: { code: 'upstream_error', message: 'active failed' } }, 500)
        }
        const active = state.active.get(harnessID) ?? new Set<string>()
        return json({
          data: Object.fromEntries([...active].map((threadID) => [threadID, { type: 'running' }])),
        })
      }
      if (input.path === '/permissions') {
        if (state.failPermissions.has(harnessID)) {
          return json({ error: { code: 'upstream_error', message: 'permissions failed' } }, 500)
        }
        return json({
          location: { directory: '/repo' },
          data: state.permissions.get(harnessID) ?? [],
        })
      }
      if (input.path === '/threads/background') {
        state.backgroundCalls += 1
        return json({ data: state.background.get(harnessID) ?? [] })
      }
      const threadMatch = /^\/threads\/([^/]+)$/.exec(input.path)
      if (threadMatch) {
        const threadID = decodeURIComponent(threadMatch[1]!)
        const key = `${harnessID}:${threadID}`
        if (state.failThreadMetadata.has(key)) {
          return json({ error: { code: 'upstream_error', message: 'thread failed' } }, 500)
        }
        const item = state.threads.get(key)
        return item ? json(item) : json({ error: { code: 'not_found', message: 'missing' } }, 404)
      }
      const messagesMatch = /^\/threads\/([^/]+)\/messages$/.exec(input.path)
      if (messagesMatch) {
        const threadID = decodeURIComponent(messagesMatch[1]!)
        const key = `${harnessID}:${threadID}`
        if (state.failThreadMessages.has(key)) {
          return json({ error: { code: 'upstream_error', message: 'messages failed' } }, 500)
        }
        return json({
          data: state.messages.get(key) ?? [],
          cursor: { previous: null, next: null },
        })
      }
      return json({ error: { code: 'not_found', message: `unhandled ${input.path}` } }, 404)
    },
  }

  const deps = {
    harness: harness as unknown as HarnessManager,
    info: {} as ApiDependencies['info'],
    startedAt: 1,
    canAccess: () => true,
    sessionCount: () => 0,
    log: () => {},
  } satisfies ApiDependencies

  return { deps, connections, harness, state }
}

function event<T extends ClaraEvent['type']>(
  type: T,
  data: Extract<ClaraEvent, { type: T }>['data'],
  created = 2_000
): ClaraEvent {
  return { id: `${type}-${created}`, created, type, data } as ClaraEvent
}

function backgroundWork(overrides: Partial<ClaraBackgroundWork> = {}): ClaraBackgroundWork {
  return {
    id: 'task-1',
    kind: 'command',
    name: 'Bash',
    status: 'running',
    command: 'pnpm dev',
    description: 'Start the dev server',
    toolID: 'tool-1',
    time: { started: 1_500, updated: 1_500 },
    ...overrides,
  }
}

function threadsOf(result: ClaraRunningToolsResponse): ClaraRunningThread[] {
  return result.threads ?? []
}

describe('RunningActivityService', () => {
  it('seeds running commands and tools from thread messages and links them to public threads', async () => {
    const { deps } = fakeDeps()
    const service = new RunningActivityService(deps)

    const result = await service.load({ spaceIDs: ['s1'] })

    expect(result.data.map((item) => [item.kind, item.status, item.name])).toEqual([
      ['command', 'running', 'bash'],
      ['tool', 'running', 'edit'],
    ])
    expect(result.data[0]).toMatchObject({
      id: 'cmd-1',
      command: 'pnpm test --watch',
      thread: { id: 'public-harness-a-t1', spaceID: 's1', projectID: 'p1' },
    })
    expect(result.data[1]).toMatchObject({
      id: 'edit-1',
      summary: 'src/app.ts',
    })
    expect(result.harnesses.find((item) => item.harnessID === 'harness-a')).toMatchObject({
      online: true,
      ok: true,
      host: 'dev-box',
      hostInfo: { hostname: 'dev-box', installMethod: 'local' },
    })
    const osHostname = hostname().trim()
    expect(result.hubMachine).toEqual(osHostname ? { hostname: osHostname } : {})
    expect(result.data.some((item) => item.id === 'done-1')).toBe(false)
  })

  it('applies live tool events without waiting for the next snapshot', async () => {
    const { deps } = fakeDeps()
    const service = new RunningActivityService(deps)
    await service.load()

    service.handleEvent({
      harnessID: 'harness-a',
      event: event('thread.tool.input.started', {
        threadID: 't1',
        assistantMessageID: 'message-2',
        id: 'cmd-2',
        name: 'bash',
      }),
    })
    let result = await service.load()
    expect(result.data.find((item) => item.id === 'cmd-2')?.status).toBe('starting')

    service.handleEvent({
      harnessID: 'harness-a',
      event: event('thread.tool.called', {
        threadID: 't1',
        assistantMessageID: 'message-2',
        id: 'cmd-2',
        input: { command: 'sleep 30' },
        executed: true,
      }),
    })
    result = await service.load()
    expect(result.data.find((item) => item.id === 'cmd-2')).toMatchObject({
      name: 'bash',
      kind: 'command',
      status: 'running',
      command: 'sleep 30',
      startedAt: 2_000,
    })

    service.handleEvent({
      harnessID: 'harness-a',
      event: event('thread.tool.success', {
        threadID: 't1',
        assistantMessageID: 'message-2',
        id: 'cmd-2',
        content: [{ type: 'text', text: 'ok' }],
        executed: true,
      }),
    })
    result = await service.load()
    expect(result.data.some((item) => item.id === 'cmd-2')).toBe(false)
  })

  it('keeps background work after its turn ends and drops it when the work ends', async () => {
    const { deps } = fakeDeps()
    const service = new RunningActivityService(deps)
    await service.load()

    service.handleEvent({
      harnessID: 'harness-a',
      event: event('thread.background.started', { threadID: 't1', work: backgroundWork() }),
    })
    service.handleEvent({
      harnessID: 'harness-a',
      event: event('thread.execution.succeeded', { threadID: 't1' }),
    })
    service.handleEvent({ harnessID: 'harness-a', event: event('thread.idle', { threadID: 't1' }) })

    let result = await service.load()
    expect(result.data.find((item) => item.id === 'task-1')).toMatchObject({
      name: 'Bash',
      kind: 'command',
      status: 'running',
      command: 'pnpm dev',
      summary: 'Start the dev server',
      startedAt: 1_500,
      background: true,
      toolID: 'tool-1',
      thread: { title: 's1 thread' },
    })
    expect(result.data.some((item) => item.harnessID === 'harness-a' && item.id === 'cmd-1')).toBe(
      false
    )

    service.handleEvent({
      harnessID: 'harness-a',
      event: event('thread.background.ended', {
        threadID: 't1',
        work: backgroundWork({ status: 'completed' }),
      }),
    })
    result = await service.load()
    expect(result.data.some((item) => item.id === 'task-1')).toBe(false)
  })

  it('lists background agents as tools with their progress summary', async () => {
    const { deps } = fakeDeps()
    const service = new RunningActivityService(deps)
    await service.load()

    const work = backgroundWork({
      id: 'agent-1',
      kind: 'agent',
      name: 'general-purpose',
      summary: 'Reading the test suite',
    })
    delete work.command
    delete work.toolID
    service.handleEvent({
      harnessID: 'harness-a',
      event: event('thread.background.started', { threadID: 't1', work }),
    })
    const row = (await service.load()).data.find((item) => item.id === 'agent-1')
    expect(row).toMatchObject({
      name: 'general-purpose',
      kind: 'tool',
      summary: 'Reading the test suite',
      background: true,
    })
    expect(row?.command).toBeUndefined()
    expect(row).not.toHaveProperty('toolID')
  })

  it('reconciles background work from adapters that advertise it, even for idle threads', async () => {
    const { deps, state } = fakeDeps({ background: true })
    state.active.set('harness-a', new Set())
    state.background.set('harness-a', [{ threadID: 't1', work: backgroundWork() }])
    const service = new RunningActivityService(deps)

    let result = await service.load({ refresh: true })
    expect(result.data.find((item) => item.id === 'task-1')?.background).toBe(true)
    expect(threadsOf(result).some((item) => item.thread.id.endsWith('t1'))).toBe(false)

    state.background.set('harness-a', [])
    result = await service.load({ refresh: true })
    expect(result.data.some((item) => item.id === 'task-1')).toBe(false)
  })

  it('reports a thread still waiting on background work after its turn settles', async () => {
    const { deps, state } = fakeDeps({ background: true })
    state.active.set('harness-a', new Set())
    const agent = backgroundWork({ id: 'task-2', name: 'Agent', kind: 'agent' })
    delete agent.command
    state.background.set('harness-a', [
      { threadID: 't1', work: backgroundWork() },
      { threadID: 't1', work: agent },
    ])
    const service = new RunningActivityService(deps)

    expect(await service.waiting({ refresh: true })).toEqual({
      'public-harness-a-t1': { type: 'background', count: 2 },
    })

    state.background.set('harness-a', [])
    expect(await service.waiting({ refresh: true })).toEqual({})
  })

  it('serves the waiting-threads endpoint', async () => {
    const { deps, state } = fakeDeps({ background: true })
    state.active.set('harness-a', new Set())
    state.background.set('harness-a', [{ threadID: 't1', work: backgroundWork() }])
    const service = new RunningActivityService(deps)
    const app = createApiApp({ ...deps, running: () => service }, { token: 'test-token' })

    const response = await app.fetch(
      new Request('http://hub/v1/threads/waiting?refresh=true', {
        headers: { authorization: 'Bearer test-token' },
      })
    )

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      'public-harness-a-t1': { type: 'background', count: 1 },
    })
  })

  it('does not report waiting threads without background support', async () => {
    const { deps, state } = fakeDeps()
    state.background.set('harness-a', [{ threadID: 't1', work: backgroundWork() }])
    const service = new RunningActivityService(deps)

    expect(await service.waiting({ refresh: true })).toEqual({})
    expect(state.backgroundCalls).toBe(0)
  })

  it('does not ask adapters without the capability for background work', async () => {
    const { deps, state } = fakeDeps()
    const service = new RunningActivityService(deps)
    await service.load({ refresh: true })
    expect(state.backgroundCalls).toBe(0)
  })

  it('marks a tool waiting while its approval is pending and clears it on reply', async () => {
    const permission: ClaraPermissionRequest = {
      id: 'perm-1',
      threadID: 't1',
      action: 'bash',
      resources: ['pnpm test --watch'],
      source: { type: 'tool', messageID: 'message-1', id: 'cmd-1' },
    }
    const { deps } = fakeDeps({ permissions: [permission] })
    const service = new RunningActivityService(deps)

    let result = await service.load()
    expect(result.data.find((item) => item.id === 'cmd-1')?.status).toBe('waiting')

    service.handleEvent({
      harnessID: 'harness-a',
      event: event('permission.replied', {
        threadID: 't1',
        requestID: 'perm-1',
        reply: 'once',
      }),
    })
    result = await service.load()
    expect(result.data.find((item) => item.id === 'cmd-1')?.status).toBe('running')
  })

  it('scopes the response to selected Spaces and excludes offline harness rows', async () => {
    const { deps, connections } = fakeDeps()
    const service = new RunningActivityService(deps)

    let result = await service.load({ spaceIDs: ['s2'] })
    expect(result.data.map((item) => item.thread.spaceID)).toEqual(['s2', 's2'])
    expect(result.harnesses.map((item) => item.harnessID)).toEqual(['harness-b'])

    connections[1]!.online = false
    result = await service.load({ spaceIDs: ['s2'] })
    expect(result.data).toEqual([])
    expect(result.harnesses[0]).toMatchObject({ online: false, code: 'offline' })
  })

  it('does not leak waiting approvals from an offline harness', async () => {
    const permission: ClaraPermissionRequest = {
      id: 'perm-offline',
      threadID: 't1',
      action: 'bash',
      resources: ['pnpm test --watch'],
      source: { type: 'tool', messageID: 'message-1', id: 'cmd-1' },
    }
    const { deps, connections } = fakeDeps({ permissions: [permission] })
    const service = new RunningActivityService(deps)

    let result = await service.load({ spaceIDs: ['s1'] })
    expect(result.data.find((item) => item.id === 'cmd-1')?.status).toBe('waiting')

    connections[0]!.online = false
    result = await service.load({ spaceIDs: ['s1'] })
    expect(result.data).toEqual([])
  })

  it('attaches online host resource samples through the shared cache', async () => {
    const metrics = hostResourceMetrics()
    const hostCalls = { value: 0 }
    const { deps, harness } = fakeDeps({
      resources: { 'harness-a': { state: 'ok', metrics } },
      hostCalls,
    })
    const shared = new HostMetricsCache(harness as unknown as HarnessManager)
    const service = new RunningActivityService({ ...deps, hostMetrics: shared })

    let result = await service.load()
    expect(result.harnesses.find((item) => item.harnessID === 'harness-a')?.resources).toEqual(
      metrics
    )
    expect(
      result.harnesses.find((item) => item.harnessID === 'harness-b')?.resources
    ).toBeUndefined()
    expect(hostCalls.value).toBe(2)

    result = await service.load()
    expect(result.harnesses.find((item) => item.harnessID === 'harness-a')?.resources).toEqual(
      metrics
    )
    expect(hostCalls.value).toBe(2)

    const panelSample = await shared.snapshot(Date.now() + 1_000)
    expect(panelSample.get('harness-a')).toEqual(metrics)
    expect(hostCalls.value).toBe(2)
  })

  it('lists an actively running thread with no tool calls', async () => {
    const { deps, state } = fakeDeps()
    state.messages.set('harness-a:t1', [])
    const service = new RunningActivityService(deps)

    const result = await service.load({ spaceIDs: ['s1'] })

    expect(result.data).toEqual([])
    expect(threadsOf(result)).toEqual([
      {
        harnessID: 'harness-a',
        thread: expect.objectContaining({
          id: 'public-harness-a-t1',
          spaceID: 's1',
          projectID: 'p1',
        }),
      },
    ])
  })

  it('includes an actively running delegated child thread with its parent', async () => {
    const { deps, state } = fakeDeps()
    state.threads.set('harness-a:child', { ...thread('child', 's1', 'p1'), parentID: 't1' })
    state.messages.set('harness-a:child', [])
    state.active.get('harness-a')?.add('child')
    const service = new RunningActivityService(deps)

    const result = await service.load({ spaceIDs: ['s1'] })

    expect(threadsOf(result).map((item) => item.thread.id)).toEqual(
      expect.arrayContaining(['public-harness-a-t1', 'public-harness-a-child'])
    )
    const child = threadsOf(result).find((item) => item.thread.id === 'public-harness-a-child')
    expect(child).toMatchObject({
      harnessID: 'harness-a',
      thread: { parentID: 'public-harness-a-t1' },
    })
  })

  it('omits a blocked thread while keeping its waiting tool', async () => {
    const permission: ClaraPermissionRequest = {
      id: 'perm-blocked',
      threadID: 't1',
      action: 'bash',
      resources: ['pnpm test --watch'],
      source: { type: 'tool', messageID: 'message-1', id: 'cmd-1' },
    }
    const { deps } = fakeDeps({ permissionsByHarness: { 'harness-a': [permission] } })
    const service = new RunningActivityService(deps)

    let result = await service.load({ spaceIDs: ['s1'] })
    expect(threadsOf(result)).toEqual([])
    expect(result.data.find((item) => item.id === 'cmd-1')?.status).toBe('waiting')

    service.handleEvent({
      harnessID: 'harness-a',
      event: event('permission.replied', {
        threadID: 't1',
        requestID: 'perm-blocked',
        reply: 'once',
      }),
    })
    result = await service.load({ spaceIDs: ['s1'] })
    expect(threadsOf(result).map((item) => item.thread.id)).toEqual(['public-harness-a-t1'])
    expect(result.data.find((item) => item.id === 'cmd-1')?.status).toBe('running')
  })

  it('blocks a thread for a pending request with no tool source and clears it on reply', async () => {
    const { deps } = fakeDeps()
    const service = new RunningActivityService(deps)

    let result = await service.load({ spaceIDs: ['s1'] })
    expect(threadsOf(result).map((item) => item.thread.id)).toEqual(['public-harness-a-t1'])

    service.handleEvent({
      harnessID: 'harness-a',
      event: event('permission.asked', {
        id: 'perm-input',
        threadID: 't1',
        action: 'question',
        resources: ['Input'],
      }),
    })
    result = await service.load({ spaceIDs: ['s1'] })
    expect(threadsOf(result)).toEqual([])
    expect(result.data.find((item) => item.id === 'cmd-1')?.status).toBe('running')

    service.handleEvent({
      harnessID: 'harness-a',
      event: event('permission.replied', {
        threadID: 't1',
        requestID: 'perm-input',
        reply: 'once',
      }),
    })
    result = await service.load({ spaceIDs: ['s1'] })
    expect(threadsOf(result).map((item) => item.thread.id)).toEqual(['public-harness-a-t1'])
  })

  it('hides a thread waiting on a form until the form is answered or cancelled', async () => {
    const { deps } = fakeDeps()
    const service = new RunningActivityService(deps)

    let result = await service.load({ spaceIDs: ['s1'] })
    expect(threadsOf(result).map((item) => item.thread.id)).toEqual(['public-harness-a-t1'])

    service.handleEvent({
      harnessID: 'harness-a',
      event: event('form.created', {
        form: {
          id: 'form-input',
          threadID: 't1',
          title: 'Choose an option',
          fields: [{ key: 'choice', type: 'string', title: 'Choice' }],
        },
      }),
    })
    result = await service.load({ spaceIDs: ['s1'] })
    expect(threadsOf(result)).toEqual([])

    service.handleEvent({
      harnessID: 'harness-a',
      event: event('form.replied', {
        id: 'form-input',
        threadID: 't1',
        answer: { choice: 'first' },
      }),
    })
    result = await service.load({ spaceIDs: ['s1'] })
    expect(threadsOf(result).map((item) => item.thread.id)).toEqual(['public-harness-a-t1'])

    service.handleEvent({
      harnessID: 'harness-a',
      event: event('form.created', {
        form: {
          id: 'form-cancel',
          threadID: 't1',
          title: 'Choose an option',
          fields: [{ key: 'choice', type: 'string', title: 'Choice' }],
        },
      }),
    })
    service.handleEvent({
      harnessID: 'harness-a',
      event: event('form.cancelled', { id: 'form-cancel', threadID: 't1' }),
    })
    result = await service.load({ spaceIDs: ['s1'] })
    expect(threadsOf(result).map((item) => item.thread.id)).toEqual(['public-harness-a-t1'])
  })

  it('reconciles permission blocks from snapshots without relying on tool sources', async () => {
    const { deps, state } = fakeDeps()
    state.permissions.set('harness-a', [
      { id: 'perm-input', threadID: 't1', action: 'question', resources: ['Input'] },
    ])
    const service = new RunningActivityService(deps)

    let result = await service.load({ spaceIDs: ['s1'] })
    expect(threadsOf(result)).toEqual([])

    state.permissions.set('harness-a', [])
    result = await service.load({ spaceIDs: ['s1'], refresh: true })
    expect(threadsOf(result).map((item) => item.thread.id)).toEqual(['public-harness-a-t1'])
    expect(result.data.find((item) => item.id === 'cmd-1')?.status).toBe('running')
  })

  it('clears a waiting exclusion on snapshot recovery even when thread metadata fails', async () => {
    const permission: ClaraPermissionRequest = {
      id: 'perm-blocked',
      threadID: 't1',
      action: 'bash',
      resources: ['pnpm test --watch'],
      source: { type: 'tool', messageID: 'message-1', id: 'cmd-1' },
    }
    const { deps, state } = fakeDeps({
      permissionsByHarness: { 'harness-a': [permission] },
    })
    const service = new RunningActivityService(deps)

    let result = await service.load({ spaceIDs: ['s1'] })
    expect(threadsOf(result)).toEqual([])
    expect(result.data.find((item) => item.id === 'cmd-1')?.status).toBe('waiting')

    state.permissions.set('harness-a', [])
    state.failThreadMetadata.add('harness-a:t1')
    result = await service.load({ spaceIDs: ['s1'], refresh: true })
    expect(threadsOf(result).map((item) => item.thread.id)).toEqual(['public-harness-a-t1'])
    expect(result.data.find((item) => item.id === 'cmd-1')?.status).toBe('running')
  })

  const terminalEvents: ClaraEvent[] = [
    event('thread.idle', { threadID: 't1' }),
    event('thread.execution.succeeded', { threadID: 't1' }),
    event('thread.execution.failed', {
      threadID: 't1',
      error: { type: 'error', message: 'failed' },
    }),
    event('thread.execution.interrupted', { threadID: 't1', reason: 'user' }),
    event('thread.deleted', { threadID: 't1' }),
  ]

  it.each(terminalEvents)('clears a running thread on $type', async (terminalEvent) => {
    const { deps } = fakeDeps()
    const service = new RunningActivityService(deps)

    let result = await service.load({ spaceIDs: ['s1'] })
    expect(threadsOf(result).map((item) => item.thread.id)).toEqual(['public-harness-a-t1'])

    service.handleEvent({ harnessID: 'harness-a', event: terminalEvent })
    result = await service.load({ spaceIDs: ['s1'] })
    expect(threadsOf(result)).toEqual([])
  })

  it('removes stale running threads when a snapshot no longer lists them', async () => {
    const { deps, state } = fakeDeps()
    const service = new RunningActivityService(deps)

    let result = await service.load()
    expect(threadsOf(result).map((item) => item.thread.id)).toEqual([
      'public-harness-a-t1',
      'public-harness-b-t2',
    ])

    state.active.get('harness-a')?.delete('t1')
    result = await service.load({ refresh: true })
    expect(threadsOf(result).map((item) => item.thread.id)).toEqual(['public-harness-b-t2'])
    expect(result.data.some((item) => item.thread.id === 'public-harness-a-t1')).toBe(false)
  })

  it('excludes running threads from offline harnesses and out-of-scope Spaces', async () => {
    const { deps, connections } = fakeDeps()
    const service = new RunningActivityService(deps)

    let result = await service.load({ spaceIDs: ['s2'] })
    expect(threadsOf(result).map((item) => [item.harnessID, item.thread.spaceID])).toEqual([
      ['harness-b', 's2'],
    ])

    connections[1]!.online = false
    result = await service.load({ spaceIDs: ['s2'] })
    expect(threadsOf(result)).toEqual([])
  })

  it('excludes automation threads from running thread snapshots', async () => {
    const { deps, state } = fakeDeps()
    state.threads.set('harness-a:auto', {
      ...thread('auto', 's1', 'p1'),
      metadata: { automation: true },
    })
    state.messages.set('harness-a:auto', [runningCommand()])
    state.active.get('harness-a')?.add('auto')
    const service = new RunningActivityService(deps)

    const result = await service.load({ spaceIDs: ['s1'] })

    expect(threadsOf(result).map((item) => item.thread.id)).toEqual(['public-harness-a-t1'])
    expect(result.data.every((item) => item.thread.id === 'public-harness-a-t1')).toBe(true)
  })

  it('omits running threads whose signals await input', async () => {
    const { deps, state } = fakeDeps()
    const t1 = state.threads.get('harness-a:t1')
    expect(t1).toBeDefined()
    state.threads.set('harness-a:t1', {
      ...t1!,
      signals: { last: 'user', awaitingInput: true, lastError: false, planReply: false },
    })
    const service = new RunningActivityService(deps)

    const result = await service.load({ spaceIDs: ['s1'] })

    expect(threadsOf(result)).toEqual([])
  })

  it('tracks execution.started and resolves metadata lazily without fabricating a thread', async () => {
    const { deps, state } = fakeDeps()
    const service = new RunningActivityService(deps)
    await service.load({ spaceIDs: ['s1'] })

    state.threads.set('harness-a:started', thread('started', 's1', 'p1'))
    state.messages.set('harness-a:started', [])
    service.handleEvent({
      harnessID: 'harness-a',
      event: event('thread.execution.started', { threadID: 'started' }),
    })

    let result = await service.load({ spaceIDs: ['s1'] })
    expect(threadsOf(result).map((item) => item.thread.id)).toEqual(
      expect.arrayContaining(['public-harness-a-t1', 'public-harness-a-started'])
    )

    state.failThreadMetadata.add('harness-a:missing')
    service.handleEvent({
      harnessID: 'harness-a',
      event: event('thread.execution.started', { threadID: 'missing' }),
    })
    result = await service.load({ spaceIDs: ['s1'] })
    expect(threadsOf(result).map((item) => item.thread.id)).toEqual(
      expect.arrayContaining(['public-harness-a-t1', 'public-harness-a-started'])
    )
    expect(threadsOf(result)).toHaveLength(2)
  })

  it('keeps cached metadata when a running thread snapshot fails', async () => {
    const { deps, state } = fakeDeps()
    const service = new RunningActivityService(deps)

    let result = await service.load({ spaceIDs: ['s1'] })
    expect(threadsOf(result).map((item) => item.thread.id)).toEqual(['public-harness-a-t1'])

    state.failThreadMetadata.add('harness-a:t1')
    result = await service.load({ spaceIDs: ['s1'], refresh: true })
    expect(threadsOf(result)).toEqual([
      expect.objectContaining({
        harnessID: 'harness-a',
        thread: expect.objectContaining({
          id: 'public-harness-a-t1',
          spaceID: 's1',
          projectID: 'p1',
        }),
      }),
    ])

    state.threads.set('harness-a:missing', thread('missing', 's1', 'p1'))
    state.active.get('harness-a')?.add('missing')
    state.failThreadMetadata.add('harness-a:missing')
    result = await service.load({ spaceIDs: ['s1'], refresh: true })
    expect(threadsOf(result).map((item) => item.thread.id)).toEqual(['public-harness-a-t1'])
  })

  it('keeps last-known running threads when the active snapshot fails', async () => {
    const { deps, state } = fakeDeps()
    const service = new RunningActivityService(deps)
    await service.load({ spaceIDs: ['s1'] })

    state.failActive.add('harness-a')
    const result = await service.load({ spaceIDs: ['s1'], refresh: true })

    expect(threadsOf(result).map((item) => item.thread.id)).toEqual(['public-harness-a-t1'])
    expect(result.harnesses.find((item) => item.harnessID === 'harness-a')?.ok).toBe(false)
  })

  it('serves the running-tools endpoint with comma-separated Space scope', async () => {
    const { deps } = fakeDeps()
    const service = new RunningActivityService(deps)
    const app = createApiApp({ ...deps, running: () => service }, { token: 'test-token' })

    const response = await app.fetch(
      new Request('http://hub/v1/activity/running-tools?spaces=s1', {
        headers: { authorization: 'Bearer test-token' },
      })
    )

    expect(response.status).toBe(200)
    const body = (await response.json()) as {
      data: Array<{ thread: { spaceID?: string } }>
      threads: Array<{ harnessID: string; thread: { spaceID?: string } }>
    }
    expect(body.data.length).toBeGreaterThan(0)
    expect(body.data.every((item) => item.thread.spaceID === 's1')).toBe(true)
    expect(body.threads).toHaveLength(1)
    expect(body.threads[0]).toMatchObject({ harnessID: 'harness-a', thread: { spaceID: 's1' } })
  })
})
