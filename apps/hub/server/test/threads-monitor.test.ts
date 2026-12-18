import { describe, expect, it } from 'vitest'
import type { ClaraThread } from '@clara/api-contract'
import type { PanelThreadsQuery } from '@clara/shared-types'
import type { HarnessManager } from '../src/harness/manager.ts'
import type { HarnessConnection } from '../src/harness/types.ts'
import { ThreadMonitor } from '../src/threads/monitor.ts'
import { createThreadIdentities } from './support/thread-identities.ts'

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function connection(harnessID: string, online: boolean, createdAt: number): HarnessConnection {
  return {
    id: `connection-${harnessID}`,
    harnessId: harnessID,
    kind: harnessID === 'harness-b' ? 'claude' : 'opencode',
    label: harnessID.toUpperCase(),
    transport: 'local',
    online,
    capabilities: {},
    credentialConfigured: true,
    createdAt,
    updatedAt: 1,
  }
}

type ThreadOptions = {
  created?: number
  updated?: number
  archived?: number
  snoozed?: boolean
  automation?: boolean
  agent?: string
  title?: string
}

function thread(id: string, options: ThreadOptions = {}): ClaraThread {
  return {
    id,
    harnessProjectID: 'p_demo',
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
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
    ...(options.agent ? { agent: options.agent } : {}),
    ...(options.title ? { title: options.title } : {}),
    location: { directory: `/workspace/${id}` },
  }
}

function fakeHarness(
  options: {
    aThreads?: ClaraThread[]
    /** Raw harness payloads for tests that need a legacy shape. */
    rawAThreads?: unknown[]
    bThreads?: ClaraThread[]
    activeA?: Record<string, { type: 'running' }>
    activeB?: Record<string, { type: 'running' }>
    permissionsA?: Array<{ id: string; threadID: string; action: string; resources: string[] }>
    failActiveA?: boolean
  } = {}
): {
  harness: HarnessManager
  calls: string[]
  publicID: (harnessID: string, threadID: string) => string
} {
  const calls: string[] = []
  const identities = createThreadIdentities()
  const connections = [
    connection('harness-a', true, 2),
    connection('harness-b', true, 1),
    connection('harness-c', false, 3),
  ]
  const aThreads = (options.rawAThreads ??
    options.aThreads ?? [
      thread('a1', { created: 10, updated: 30, title: 'Fix parser', agent: 'build' }),
      thread('a2', { created: 20, updated: 20 }),
      thread('a3', { created: 30, updated: 10, archived: 5 }),
      thread('a4', { created: 40, updated: 15, snoozed: true }),
      thread('a7', { created: 50, updated: 50, automation: true }),
    ]) as ClaraThread[]
  const bThreads = options.bThreads ?? [
    thread('b1', { created: 5, updated: 25, title: 'Review docs', agent: 'plan' }),
    thread('b2', { created: 15, updated: 12 }),
  ]
  const harness = {
    configured: true,
    generation: 1,
    active: connections[0],
    list: () => connections,
    overlayThread: (harnessID: string, value: ClaraThread): ClaraThread => ({
      ...value,
      projectID: harnessID === 'harness-b' ? 'p_other' : value.projectID,
    }),
    metadata: {
      ensureThread: identities.ensureThread,
      publicIdForThread: identities.publicIdForThread,
      threadForPublicId: identities.threadForPublicId,
    },
    publicThread: identities.publicThread,
    requestFor: async (
      harnessID: string,
      input: { path: string; search?: string }
    ): Promise<Response> => {
      calls.push(`${harnessID}:${input.path}`)
      if (harnessID === 'harness-a') {
        if (input.path === '/threads/active') {
          if (options.failActiveA) return json({ message: 'active failed' }, 500)
          return json({
            data: options.activeA ?? { a1: { type: 'running' }, a5: { type: 'running' } },
          })
        }
        if (input.path === '/permissions') {
          return json({
            location: { directory: '/workspace/a1' },
            data: options.permissionsA ?? [],
          })
        }
        if (input.path === '/threads') {
          const archived = new URLSearchParams(input.search ?? '').get('archived')
          const visible =
            archived === 'false'
              ? aThreads.filter((thread) => thread.time.archived == null)
              : archived === 'true'
                ? aThreads.filter((thread) => thread.time.archived != null)
                : aThreads
          return json({ data: visible, cursor: { previous: null, next: null } })
        }
        const match = /^\/threads\/([^/]+)$/.exec(input.path)
        if (match) {
          if (match[1] === 'a5') {
            return json({ data: thread('a5', { created: 2, updated: 18, title: 'Old runaway' }) })
          }
          return json({ message: 'not found' }, 404)
        }
      }
      if (harnessID === 'harness-b') {
        if (input.path === '/threads/active') {
          return json({ data: options.activeB ?? {} })
        }
        if (input.path === '/permissions') {
          return json({
            location: { directory: '/workspace/b1' },
            data: [{ id: 'p1', threadID: 'b1', action: 'bash', resources: [] }],
          })
        }
        if (input.path === '/threads') {
          return json({ data: bThreads, cursor: { previous: null, next: null } })
        }
      }
      return json({ message: 'unknown request' }, 404)
    },
  } as unknown as HarnessManager
  return { harness, calls, publicID: identities.publicID }
}

function monitor(harness: HarnessManager, canAccess = true): ThreadMonitor {
  return new ThreadMonitor({ harness, canAccess: () => canAccess })
}

describe('ThreadMonitor', () => {
  it('merges every online harness and marks running and awaiting-input threads', async () => {
    const { harness, publicID } = fakeHarness()
    const result = await monitor(harness).load()

    expect(result.threads.map((row) => row.id).sort()).toEqual([
      publicID('harness-a', 'a1'),
      publicID('harness-a', 'a2'),
      publicID('harness-a', 'a4'),
      publicID('harness-a', 'a5'),
      publicID('harness-a', 'a7'),
      publicID('harness-b', 'b1'),
      publicID('harness-b', 'b2'),
    ])
    expect(result.threads.find((row) => row.id === publicID('harness-a', 'a1'))?.state).toBe(
      'running'
    )
    expect(result.threads.find((row) => row.id === publicID('harness-b', 'b1'))?.state).toBe(
      'awaiting-input'
    )
    expect(result.threads.find((row) => row.id === publicID('harness-a', 'a2'))?.state).toBe('idle')
    expect(result.threads.find((row) => row.id === publicID('harness-a', 'a5'))?.title).toBe(
      'Old runaway'
    )
    expect(result.threads.find((row) => row.id === publicID('harness-a', 'a7'))).toMatchObject({
      automation: true,
      state: 'idle',
    })
    expect(result.harnesses.map((harness) => harness.harnessID)).toEqual([
      'harness-b',
      'harness-a',
      'harness-c',
    ])
    expect(result.harnesses.find((harness) => harness.harnessID === 'harness-c')).toMatchObject({
      ok: false,
      code: 'offline',
    })
  })

  it('keeps a harness list that contains a legacy fork', async () => {
    const forked = {
      ...thread('a6', { created: 6, updated: 26, title: 'Fork of parser' }),
      fork: {
        sessionID: 'a1',
        boundary: { type: 'before', messageID: 'msg_1' },
      },
    }
    const { harness, publicID } = fakeHarness({ rawAThreads: [forked], activeA: {} })

    const result = await monitor(harness).load({ harnessID: 'harness-a' })

    expect(result.threads.map((row) => row.id)).toEqual([publicID('harness-a', 'a6')])
    expect(result.harnesses[0]).toMatchObject({ ok: true, threadCount: 1 })
  })

  it('hides archived threads by default and includes them on request', async () => {
    const { harness, publicID } = fakeHarness()
    const service = monitor(harness)
    const a3 = publicID('harness-a', 'a3')

    const hidden = await service.load()
    expect(hidden.threads.some((row) => row.id === a3)).toBe(false)

    const shown = await service.load({ includeArchived: true })
    expect(shown.threads.find((row) => row.id === a3)?.archived).toBe(true)
  })

  it('filters by running state, harness, and search text', async () => {
    const { harness, publicID } = fakeHarness()
    const service = monitor(harness)

    const running = await service.load({ runningOnly: true })
    expect(running.threads.map((row) => row.id).sort()).toEqual([
      publicID('harness-a', 'a1'),
      publicID('harness-a', 'a5'),
    ])

    const harnessA = await service.load({ harnessID: 'harness-a' })
    expect(new Set(harnessA.threads.map((row) => row.harnessID))).toEqual(new Set(['harness-a']))
    expect(harnessA.harnesses).toHaveLength(1)

    const search = await service.load({ search: 'review' })
    expect(search.threads.map((row) => row.id)).toEqual([publicID('harness-b', 'b1')])
  })

  it('keeps rows when the active lookup fails and reports a partial harness', async () => {
    const { harness, publicID } = fakeHarness({ failActiveA: true })
    const result = await monitor(harness).load({ harnessID: 'harness-a' })

    expect(result.threads.some((row) => row.id === publicID('harness-a', 'a1'))).toBe(true)
    expect(result.threads.every((row) => row.state === 'idle')).toBe(true)
    expect(result.harnesses[0]).toMatchObject({ ok: false, code: 'partial' })
  })

  it('returns disabled statuses without contacting a harness', async () => {
    const { harness, calls } = fakeHarness()
    const result = await monitor(harness, false).load()

    expect(result.threads).toEqual([])
    expect(result.harnesses.every((harness) => harness.code === 'disabled')).toBe(true)
    expect(calls).toEqual([])
  })

  it('looks up an active thread missing from the newest page', async () => {
    const { harness, calls, publicID } = fakeHarness()
    const result = await monitor(harness).load()

    expect(calls).toContain('harness-a:/threads/a5')
    expect(result.threads.find((row) => row.id === publicID('harness-a', 'a5'))).toMatchObject({
      state: 'running',
      title: 'Old runaway',
    })
  })

  it('rejects invalid harness payloads instead of returning partial rows', async () => {
    const identities = createThreadIdentities()
    const harness = {
      list: () => [connection('harness-a', true, 1)],
      requestFor: async () => json({ data: [{ id: 'missing-time' }] }),
      overlayThread: (_harnessID: string, value: ClaraThread) => value,
      metadata: {
        publicIdForThread: identities.publicIdForThread,
        threadForPublicId: identities.threadForPublicId,
        ensureThread: identities.ensureThread,
      },
      publicThread: identities.publicThread,
    } as unknown as HarnessManager

    const result = await monitor(harness).load()
    expect(result.threads).toEqual([])
    expect(result.harnesses[0]).toMatchObject({ ok: false, code: 'upstream_error' })
  })

  it('accepts the pre-spaces thread payload from a protocol 1 adapter', async () => {
    const oldThread = {
      id: 'old-1',
      projectID: 'p_old',
      cost: 0,
      tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
      time: { created: 1, updated: 2 },
      title: 'Legacy thread',
      location: { directory: '/workspace/old-1', workspaceID: 'ws_1' },
    }
    const identities = createThreadIdentities()
    const harness = {
      list: () => [connection('harness-a', true, 1)],
      requestFor: async (_harnessID: string, input: { path: string }): Promise<Response> => {
        if (input.path === '/threads/active') return json({ data: {} })
        if (input.path === '/permissions') return json({ data: [] })
        if (input.path === '/threads') {
          return json({ data: [oldThread], cursor: { previous: null, next: null } })
        }
        return json({ message: 'not found' }, 404)
      },
      overlayThread: (_harnessID: string, value: ClaraThread) => value,
      metadata: {
        publicIdForThread: identities.publicIdForThread,
        threadForPublicId: identities.threadForPublicId,
        ensureThread: identities.ensureThread,
      },
      publicThread: identities.publicThread,
    } as unknown as HarnessManager

    const result = await monitor(harness).load()

    expect(result.threads).toHaveLength(1)
    expect(result.threads[0]).toMatchObject({
      id: identities.publicID('harness-a', 'old-1'),
      title: 'Legacy thread',
      directory: '/workspace/old-1',
    })
  })
})

// Keep the query type exercised so a field rename fails here as well as in the UI.
const query: PanelThreadsQuery = { harnessID: 'harness-a', runningOnly: true, limit: 50 }
void query
