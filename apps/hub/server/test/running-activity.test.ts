import { hostname } from 'node:os'
import { describe, expect, it } from 'vitest'
import type {
  ClaraEvent,
  ClaraPermissionRequest,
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
  online?: { a: boolean; b: boolean }
  resources?: Record<string, HarnessHostResources>
  hostCalls?: { value: number }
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
      capabilities: {},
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
  const threads = new Map([
    ['harness-a:t1', thread('t1', 's1', 'p1')],
    ['harness-b:t2', thread('t2', 's2', 'p2')],
  ])
  const messages = new Map<string, ClaraThreadMessage[]>([
    ['t1', [runningCommand()]],
    ['t2', [runningCommand()]],
  ])
  const permissions = options.permissions ?? []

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
      const prefix = harnessID === 'harness-a' ? 'harness-a' : 'harness-b'
      if (input.path === '/threads/active') {
        return json({
          data:
            harnessID === 'harness-a' ? { t1: { type: 'running' } } : { t2: { type: 'running' } },
        })
      }
      if (input.path === '/permissions') {
        return json({ location: { directory: '/repo' }, data: permissions })
      }
      const threadMatch = /^\/threads\/([^/]+)$/.exec(input.path)
      if (threadMatch) {
        const item = threads.get(`${prefix}:${threadMatch[1]}`)
        return item ? json(item) : json({ error: { code: 'not_found', message: 'missing' } }, 404)
      }
      const messagesMatch = /^\/threads\/([^/]+)\/messages$/.exec(input.path)
      if (messagesMatch) {
        const threadID = messagesMatch[1]!
        if (harnessID === 'harness-a' && threadID === 't1') {
          return json({
            data: messages.get(threadID) ?? [],
            cursor: { previous: null, next: null },
          })
        }
        if (harnessID === 'harness-b') {
          return json({
            data: messages.get(threadID) ?? [],
            cursor: { previous: null, next: null },
          })
        }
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

  return { deps, connections, harness }
}

function event<T extends ClaraEvent['type']>(
  type: T,
  data: Extract<ClaraEvent, { type: T }>['data'],
  created = 2_000
): ClaraEvent {
  return { id: `${type}-${created}`, created, type, data } as ClaraEvent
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
    const body = (await response.json()) as { data: Array<{ thread: { spaceID?: string } }> }
    expect(body.data.length).toBeGreaterThan(0)
    expect(body.data.every((item) => item.thread.spaceID === 's1')).toBe(true)
  })
})
