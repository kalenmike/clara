import { describe, expect, it } from 'vitest'
import type { ClaraThread, ClaraThreadMessageAssistant } from '@clara/api-contract'
import type { ApiDependencies } from '../src/api/context.ts'
import type { HarnessManager } from '../src/harness/manager.ts'
import type { HarnessConnection } from '../src/harness/types.ts'
import { planCompletion, ThreadPlanService } from '../src/activity/thread-plan.ts'

const connection: HarnessConnection = {
  id: 'connection-a',
  harnessId: 'harness-a',
  kind: 'opencode',
  label: 'A',
  transport: 'local',
  online: true,
  capabilities: {},
  credentialConfigured: true,
  createdAt: 1,
  updatedAt: 1,
}

function thread(id = 'thread-1', updated = 10): ClaraThread {
  return {
    id,
    harnessProjectID: 'hp1',
    cost: 0.5,
    tokens: { input: 100, output: 20, reasoning: 0, cache: { read: 10, write: 2 } },
    time: { created: 1, updated },
    location: { directory: '/repo/demo' },
  }
}

function todoMessage(
  todos: Array<{ content: string; status: string }>,
  created = 10
): ClaraThreadMessageAssistant {
  return {
    id: `message-${created}`,
    type: 'assistant',
    time: { created },
    agent: 'build',
    model: { id: 'model', providerID: 'provider' },
    content: [
      {
        type: 'tool',
        id: 'todo',
        name: 'todowrite',
        time: { created },
        state: {
          status: 'completed',
          input: { todos },
          content: [{ type: 'text', text: 'ok' }],
        },
      },
    ],
  }
}

function messagePage(messages: ClaraThreadMessageAssistant[]): Response {
  return new Response(JSON.stringify({ data: messages, cursor: { previous: null, next: null } }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })
}

function fakeDeps(respond: (call: number) => Response): {
  deps: ApiDependencies
  calls: () => number
} {
  let count = 0
  const deps: ApiDependencies = {
    harness: {
      requestFor: async () => {
        count += 1
        return respond(count)
      },
    } as unknown as HarnessManager,
    info: { version: '0.1.0', protocol: 1 },
    startedAt: 0,
    canAccess: () => true,
    sessionCount: () => 0,
    log: () => undefined,
  }
  return { deps, calls: () => count }
}

describe('planCompletion', () => {
  it('treats a missing or empty plan as no plan', () => {
    expect(planCompletion(undefined)).toEqual({ completed: 0, total: 0 })
    expect(planCompletion([])).toEqual({ completed: 0, total: 0 })
  })

  it('excludes cancelled items from the denominator', () => {
    expect(
      planCompletion([
        { content: 'done', status: 'completed' },
        { content: 'doing', status: 'in_progress' },
        { content: 'dropped', status: 'cancelled' },
      ])
    ).toEqual({ completed: 1, total: 2, rate: 0.5 })
  })

  it('counts only completed items in the numerator', () => {
    expect(
      planCompletion([
        { content: 'one', status: 'completed' },
        { content: 'two', status: 'completed' },
        { content: 'three', status: 'pending' },
      ])
    ).toEqual({ completed: 2, total: 3, rate: 2 / 3 })
  })
})

describe('ThreadPlanService', () => {
  it('reads the latest plan and caches it until the thread changes', async () => {
    const { deps, calls } = fakeDeps(() =>
      messagePage([todoMessage([{ content: 'Ship it', status: 'in_progress' }])])
    )
    const service = new ThreadPlanService(deps)
    const signal = new AbortController().signal

    expect(await service.load(connection, thread(), true, signal)).toEqual({
      todos: [{ content: 'Ship it', status: 'in_progress' }],
    })
    expect(calls()).toBe(1)

    expect(await service.load(connection, thread(), true, signal)).toEqual({
      todos: [{ content: 'Ship it', status: 'in_progress' }],
    })
    expect(calls()).toBe(1)

    expect(await service.load(connection, thread('thread-1', 20), true, signal)).toEqual({
      todos: [{ content: 'Ship it', status: 'in_progress' }],
    })
    expect(calls()).toBe(2)
  })

  it('bypasses the cache for a manual refresh', async () => {
    const { deps, calls } = fakeDeps((call) =>
      messagePage([
        todoMessage(
          [{ content: call === 1 ? 'Old' : 'New', status: 'completed' }],
          call === 1 ? 10 : 20
        ),
      ])
    )
    const service = new ThreadPlanService(deps)
    const signal = new AbortController().signal

    expect(await service.load(connection, thread(), true, signal)).toEqual({
      todos: [{ content: 'Old', status: 'completed' }],
    })
    expect(await service.load(connection, thread(), true, signal, { refresh: true })).toEqual({
      todos: [{ content: 'New', status: 'completed' }],
    })
    expect(calls()).toBe(2)
  })

  it('reports an unavailable plan without throwing and caches the failure', async () => {
    const { deps, calls } = fakeDeps(() => new Response('nope', { status: 500 }))
    const service = new ThreadPlanService(deps)
    const signal = new AbortController().signal

    expect(await service.load(connection, thread(), false, signal)).toEqual({
      todosUnavailable: true,
    })
    expect(await service.load(connection, thread(), false, signal)).toEqual({
      todosUnavailable: true,
    })
    expect(calls()).toBe(1)
  })

  it('prunes stale entries so forgotten threads are read again', async () => {
    const { deps, calls } = fakeDeps(() =>
      messagePage([todoMessage([{ content: 'Ship it', status: 'completed' }])])
    )
    const service = new ThreadPlanService(deps)
    const signal = new AbortController().signal

    await service.load(connection, thread(), true, signal)
    service.prune('harness-a', [])
    await service.load(connection, thread(), true, signal)
    expect(calls()).toBe(2)
  })

  it('ignores plan entries copied from the parent of a fork', async () => {
    const { deps } = fakeDeps(() =>
      messagePage([todoMessage([{ content: 'Parent plan', status: 'completed' }], 5)])
    )
    const service = new ThreadPlanService(deps)
    const forked: ClaraThread = {
      ...thread(),
      time: { created: 20, updated: 20 },
      fork: { threadID: 'parent', boundary: { type: 'before', messageID: 'message-5' } },
    }
    const signal = new AbortController().signal

    expect(await service.load(connection, forked, true, signal)).toEqual({})
  })
})
