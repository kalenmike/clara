import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { ClaraBackgroundWork, ClaraEvent } from '@clara/api-contract'
import { BackgroundWorkTracker } from '../src/background.ts'
import { CLAUDE_CAPABILITIES } from '../src/capabilities.ts'
import { createAdapterApp } from '../src/handler.ts'
import { EventBus } from '@clara/adapter-runtime'
import { ClaudeRuntime } from '../src/runtime.ts'
import { translateTaskMessage, type ClaudeTurnEvent } from '../src/sdk.ts'
import { ThreadService } from '../src/threads.ts'
import { ThreadStore } from '../src/store.ts'
import { FakeClaudeGateway } from './fake-claude.ts'

type Emitted = { type: string; threadID: string; work: ClaraBackgroundWork }

function tracker(start = 1_000) {
  let now = start
  const emitted: Emitted[] = []
  const value = new BackgroundWorkTracker(
    (type, data) => emitted.push({ type, ...data }),
    () => now
  )
  return {
    tracker: value,
    emitted,
    advance: (ms: number) => {
      now += ms
    },
  }
}

describe('BackgroundWorkTracker', () => {
  it('reports a backgrounded shell with the command from its tool call', () => {
    const { tracker: work, emitted } = tracker()
    work.noteTool('t1', 'tool-1', { name: 'Bash', assistantMessageID: 'a1' })
    work.noteTool('t1', 'tool-1', { input: { command: 'pnpm dev', run_in_background: true } })
    work.apply('t1', {
      type: 'task-started',
      taskID: 'b1',
      toolUseID: 'tool-1',
      description: 'Start the dev server',
      taskType: 'local_bash',
      backgrounded: true,
    })

    expect(emitted).toHaveLength(1)
    expect(emitted[0]).toMatchObject({
      type: 'thread.background.started',
      threadID: 't1',
      work: {
        id: 'b1',
        kind: 'command',
        name: 'Bash',
        status: 'running',
        command: 'pnpm dev',
        toolID: 'tool-1',
        assistantMessageID: 'a1',
        time: { started: 1_000 },
      },
    })
    expect(work.running('t1')).toBe(true)
    expect(work.list()).toEqual([{ threadID: 't1', work: expect.objectContaining({ id: 'b1' }) }])

    work.apply('t1', { type: 'task-ended', taskID: 'b1', status: 'completed', summary: 'exit 0' })
    expect(emitted[1]).toMatchObject({
      type: 'thread.background.ended',
      work: { id: 'b1', status: 'completed', summary: 'exit 0', time: { completed: 1_000 } },
    })
    expect(work.running('t1')).toBe(false)
    expect(work.list()).toEqual([])
  })

  it('stays silent for foreground work until it moves to the background', () => {
    const { tracker: work, emitted } = tracker()
    work.apply('t1', {
      type: 'task-started',
      taskID: 'agent-1',
      description: 'Review the diff',
      taskType: 'local_agent',
      subagentType: 'code-reviewer',
      backgrounded: false,
    })
    expect(emitted).toEqual([])
    expect(work.running('t1')).toBe(false)

    work.apply('t1', { type: 'task-updated', taskID: 'agent-1', backgrounded: true })
    expect(emitted).toHaveLength(1)
    expect(emitted[0]).toMatchObject({
      type: 'thread.background.started',
      work: { kind: 'agent', name: 'code-reviewer', description: 'Review the diff' },
    })

    work.apply('t1', { type: 'task-updated', taskID: 'agent-1', status: 'killed' })
    expect(emitted[1]).toMatchObject({
      type: 'thread.background.ended',
      work: { status: 'stopped' },
    })
  })

  it('never reports foreground work that finishes in the foreground', () => {
    const { tracker: work, emitted } = tracker()
    work.apply('t1', {
      type: 'task-started',
      taskID: 'bash-1',
      description: 'ls',
      taskType: 'local_bash',
      backgrounded: false,
    })
    work.apply('t1', { type: 'task-ended', taskID: 'bash-1', status: 'completed', summary: '' })
    expect(emitted).toEqual([])
  })

  it('treats task types without a foreground mode as background work', () => {
    const { tracker: work, emitted } = tracker()
    work.apply('t1', {
      type: 'task-started',
      taskID: 'm1',
      description: 'Watch the build',
      taskType: 'monitor',
    })
    expect(emitted[0]).toMatchObject({ work: { kind: 'command', name: 'monitor' } })
  })

  it('throttles progress updates and keeps the newest summary', () => {
    const { tracker: work, emitted, advance } = tracker()
    work.apply('t1', {
      type: 'task-started',
      taskID: 'agent-1',
      description: 'Explore',
      taskType: 'local_agent',
      backgrounded: true,
    })
    work.apply('t1', {
      type: 'task-progress',
      taskID: 'agent-1',
      description: 'Explore',
      summary: 'Reading src',
    })
    expect(emitted).toHaveLength(1)
    advance(6_000)
    work.apply('t1', {
      type: 'task-progress',
      taskID: 'agent-1',
      description: 'Explore',
      summary: 'Reading tests',
    })
    expect(emitted).toHaveLength(2)
    expect(emitted[1]).toMatchObject({
      type: 'thread.background.updated',
      work: { summary: 'Reading tests', time: { updated: 7_000 } },
    })
  })

  it('replaces the tracked set from background_tasks_changed', () => {
    const { tracker: work, emitted } = tracker()
    work.apply('t1', {
      type: 'task-started',
      taskID: 'old',
      description: 'old',
      taskType: 'local_bash',
      backgrounded: true,
    })
    work.apply('t1', {
      type: 'tasks-changed',
      tasks: [{ taskID: 'new', taskType: 'local_agent', description: 'resumed' }],
    })
    expect(emitted.map((item) => [item.type, item.work.id])).toEqual([
      ['thread.background.started', 'old'],
      ['thread.background.ended', 'old'],
      ['thread.background.started', 'new'],
    ])
    expect(work.list().map((item) => item.work.id)).toEqual(['new'])
  })

  it('stops every task when the Claude Code process for the thread ends', () => {
    const { tracker: work, emitted } = tracker()
    for (const taskID of ['a', 'b']) {
      work.apply('t1', {
        type: 'task-started',
        taskID,
        description: taskID,
        taskType: 'local_bash',
        backgrounded: true,
      })
    }
    work.endThread('t1')
    expect(emitted.filter((item) => item.type === 'thread.background.ended')).toHaveLength(2)
    expect(emitted.at(-1)?.work.status).toBe('stopped')
    expect(work.running('t1')).toBe(false)
  })
})

describe('translateTaskMessage', () => {
  const base = { uuid: randomUUID(), session_id: 's1' } as const

  it('drops ambient tasks', () => {
    expect(
      translateTaskMessage({
        ...base,
        type: 'system',
        subtype: 'task_started',
        task_id: 'x',
        description: 'watcher',
        ambient: true,
      } as Parameters<typeof translateTaskMessage>[0])
    ).toBeUndefined()
  })

  it('maps a background shell start and its notification', () => {
    expect(
      translateTaskMessage({
        ...base,
        type: 'system',
        subtype: 'task_started',
        task_id: 'b1',
        tool_use_id: 'tool-1',
        description: 'Start the dev server',
        task_type: 'local_bash',
        is_backgrounded: true,
      } as Parameters<typeof translateTaskMessage>[0])
    ).toEqual({
      type: 'task-started',
      taskID: 'b1',
      toolUseID: 'tool-1',
      description: 'Start the dev server',
      taskType: 'local_bash',
      backgrounded: true,
    })
    expect(
      translateTaskMessage({
        ...base,
        type: 'system',
        subtype: 'task_notification',
        task_id: 'b1',
        status: 'failed',
        output_file: '/tmp/out',
        summary: 'exit 1',
      } as Parameters<typeof translateTaskMessage>[0])
    ).toEqual({ type: 'task-ended', taskID: 'b1', status: 'failed', summary: 'exit 1' })
  })
})

function runtimeFixture() {
  const gateway = new FakeClaudeGateway()
  const events = new EventBus()
  const received: ClaraEvent[] = []
  events.subscribe((event) => received.push(event))
  const store = new ThreadStore(join(tmpdir(), `clara-claude-background-${randomUUID()}.json`))
  const threads = new ThreadService(gateway, store, '0.1.0', (event) => events.publish(event))
  const runtime = new ClaudeRuntime(gateway, threads, events, {})
  const app = createAdapterApp({
    claude: gateway,
    threads,
    runtime,
    events,
    info: {
      protocol: 3,
      adapter: { name: 'claude', version: '0.1.0' },
      harness: { kind: 'claude', version: '2.1.325' },
      capabilities: CLAUDE_CAPABILITIES,
    },
  })
  return { gateway, received, threads, runtime, app }
}

function count(received: ClaraEvent[], type: ClaraEvent['type']): number {
  return received.filter((event) => event.type === type).length
}

function waitUntil(check: () => boolean): Promise<void> {
  return new Promise((resolve) => {
    const timer = setInterval(() => {
      if (!check()) return
      clearInterval(timer)
      resolve()
    }, 5)
  })
}

function result(sessionId: string): ClaudeTurnEvent {
  return {
    type: 'result',
    subtype: 'success',
    sessionId,
    costUsd: 0,
    usage: { input: 1, output: 1, reasoning: 0, cacheRead: 0, cacheWrite: 0 },
    modelUsage: {},
    errors: [],
    aborted: false,
  }
}

describe('Claude runtime background work', () => {
  it('advertises stopping background work alongside listing it', () => {
    expect(CLAUDE_CAPABILITIES.background).toBe(true)
    expect(CLAUDE_CAPABILITIES.backgroundStop).toBe(true)
  })

  it('reports background work past the turn and streams the reply Claude starts itself', async () => {
    const { gateway, received, threads, runtime } = runtimeFixture()
    const thread = await threads.create({ location: { directory: '/tmp' } })
    const threadId = thread.id
    let emit: ((event: ClaudeTurnEvent) => void) | undefined
    gateway.script = async (_request, send) => {
      emit = send
      send({
        type: 'tool-input-started',
        assistantMessageID: 'a1',
        index: 0,
        toolID: 'tool-1',
        name: 'Bash',
      })
      send({
        type: 'tool-called',
        assistantMessageID: 'a1',
        toolID: 'tool-1',
        name: 'Bash',
        input: { command: 'sleep 60', run_in_background: true },
      })
      send({
        type: 'task-started',
        taskID: 'b1',
        toolUseID: 'tool-1',
        description: 'Wait a minute',
        taskType: 'local_bash',
        backgrounded: true,
      })
      send({
        type: 'tool-result',
        toolID: 'tool-1',
        content: 'Running in background',
        isError: false,
      })
      send(result(threadId))
    }

    await runtime.prompt(threadId, { text: 'Sleep in the background' })
    await waitUntil(() => count(received, 'thread.idle') === 1)

    expect(received.find((event) => event.type === 'thread.background.started')).toMatchObject({
      data: { threadID: threadId, work: { id: 'b1', kind: 'command', command: 'sleep 60' } },
    })
    expect(runtime.activeThreads()).toEqual({})
    expect(runtime.backgroundWork()).toEqual([
      { threadID: threadId, work: expect.objectContaining({ id: 'b1', status: 'running' }) },
    ])

    // The work finishes while the thread is idle; Claude Code replies on its own.
    emit?.({ type: 'task-ended', taskID: 'b1', status: 'completed', summary: 'done' })
    emit?.({ type: 'message-start', assistantMessageID: 'a2', model: 'claude-sonnet' })
    emit?.({ type: 'text-started', assistantMessageID: 'a2', ordinal: 0 })
    emit?.({ type: 'text-delta', assistantMessageID: 'a2', ordinal: 0, delta: 'Finished' })
    expect(runtime.activeThreads()).toEqual({ [threadId]: { type: 'running' } })
    emit?.(result(threadId))
    await waitUntil(() => count(received, 'thread.idle') === 2)

    expect(received.find((event) => event.type === 'thread.background.ended')).toMatchObject({
      data: { work: { id: 'b1', status: 'completed', summary: 'done' } },
    })
    expect(count(received, 'thread.execution.started')).toBe(2)
    expect(count(received, 'thread.execution.succeeded')).toBe(2)
    expect(
      received.some(
        (event) => event.type === 'thread.text.delta' && event.data.assistantMessageID === 'a2'
      )
    ).toBe(true)
    expect(runtime.backgroundWork()).toEqual([])
  })

  it('stops reported work when the session closes', async () => {
    const { gateway, received, threads, runtime } = runtimeFixture()
    const thread = await threads.create({ location: { directory: '/tmp' } })
    gateway.script = async (_request, send) => {
      send({
        type: 'task-started',
        taskID: 'agent-1',
        description: 'Explore',
        taskType: 'local_agent',
        backgrounded: true,
      })
      send(result(thread.id))
    }
    await runtime.prompt(thread.id, { text: 'Explore in the background' })
    await waitUntil(() => count(received, 'thread.idle') === 1)

    runtime.closeThread(thread.id)
    expect(received.find((event) => event.type === 'thread.background.ended')).toMatchObject({
      data: { work: { id: 'agent-1', kind: 'agent', status: 'stopped' } },
    })
    expect(runtime.backgroundWork()).toEqual([])
  })

  it('stops a background task through the handler and ends its work', async () => {
    const { app, gateway, received, threads, runtime } = runtimeFixture()
    const thread = await threads.create({ location: { directory: '/tmp' } })
    gateway.script = async (_request, send) => {
      send({
        type: 'task-started',
        taskID: 'b1',
        description: 'Watch the build',
        taskType: 'local_bash',
        backgrounded: true,
      })
      send(result(thread.id))
    }
    await runtime.prompt(thread.id, { text: 'Start in the background' })
    await waitUntil(() => count(received, 'thread.idle') === 1)
    expect(runtime.backgroundWork()).toHaveLength(1)

    const response = await app.request(`/harness/v1/threads/${thread.id}/background/b1/stop`, {
      method: 'POST',
    })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ stopped: true })
    expect(gateway.stoppedTasks).toEqual([{ sessionId: thread.id, taskID: 'b1' }])
    expect(gateway.interrupts).toEqual([])
    expect(runtime.backgroundWork()).toEqual([])
    expect(received.filter((event) => event.type === 'thread.background.ended')).toMatchObject([
      { data: { threadID: thread.id, work: { id: 'b1', status: 'stopped' } } },
    ])

    // Stopping it again reports nothing left to stop and emits no second end.
    expect(await runtime.stopBackground(thread.id, 'b1')).toEqual({ stopped: false })
    expect(gateway.stoppedTasks).toHaveLength(1)
    expect(count(received, 'thread.background.ended')).toBe(1)
  })

  it('reports false when the task is missing, the session is gone, or stop fails', async () => {
    const { app, gateway, received, threads, runtime } = runtimeFixture()
    const thread = await threads.create({ location: { directory: '/tmp' } })
    expect(await runtime.stopBackground(thread.id, 'missing')).toEqual({ stopped: false })

    gateway.script = async (_request, send) => {
      send({
        type: 'task-started',
        taskID: 'b1',
        description: 'Wait',
        taskType: 'local_bash',
        backgrounded: true,
      })
      send(result(thread.id))
    }
    await runtime.prompt(thread.id, { text: 'Wait in the background' })
    await waitUntil(() => count(received, 'thread.idle') === 1)

    const missingTask = await app.request(
      `/harness/v1/threads/${thread.id}/background/missing/stop`,
      { method: 'POST' }
    )
    expect(await missingTask.json()).toEqual({ stopped: false })
    const missingThread = await app.request('/harness/v1/threads/unknown/background/b1/stop', {
      method: 'POST',
    })
    expect(await missingThread.json()).toEqual({ stopped: false })

    gateway.stopTaskError = 'stop failed'
    const failed = await app.request(`/harness/v1/threads/${thread.id}/background/b1/stop`, {
      method: 'POST',
    })
    expect(await failed.json()).toEqual({ stopped: false })
    expect(runtime.backgroundWork()).toHaveLength(1)
    expect(count(received, 'thread.background.ended')).toBe(0)
    expect(gateway.stoppedTasks).toEqual([])
  })
})
