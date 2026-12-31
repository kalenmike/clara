import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { ClaraEvent } from '@clara/api-contract'
import { EventBus } from '@clara/adapter-runtime'
import { createAdapterApp } from '../src/handler.ts'
import { ClaudeRuntime } from '../src/runtime.ts'
import { subagentEvents, type ClaudeTurnEvent } from '../src/sdk.ts'
import { ThreadStore } from '../src/store.ts'
import { parseSubagentThreadID, subagentThreadID } from '../src/subagents.ts'
import { ThreadService } from '../src/threads.ts'
import { FakeClaudeGateway } from './fake-claude.ts'

const directories: string[] = []

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true })
  }
})

function fixture() {
  const projects = mkdtempSync(join(tmpdir(), 'clara-claude-subagents-'))
  directories.push(projects)
  const gateway = new FakeClaudeGateway()
  gateway.projectsDirectory = projects
  const events = new EventBus()
  const received: ClaraEvent[] = []
  events.subscribe((event) => received.push(event))
  const store = new ThreadStore(join(projects, 'threads.json'))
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
      capabilities: { threads: true },
    },
  })
  return { projects, gateway, received, threads, runtime, app }
}

/** Write a session with subagent transcripts the way Claude Code lays them out. */
function writeSession(
  projects: string,
  sessionId: string,
  agents: { id: string; meta?: Record<string, unknown> }[]
) {
  const directory = join(projects, '-tmp')
  const subagents = join(directory, sessionId, 'subagents')
  mkdirSync(subagents, { recursive: true })
  writeFileSync(join(directory, `${sessionId}.jsonl`), '')
  for (const agent of agents) {
    const lines = [
      {
        type: 'user',
        uuid: `${agent.id}-u1`,
        isSidechain: true,
        agentId: agent.id,
        timestamp: '2026-12-30T10:00:00.000Z',
        message: { role: 'user', content: 'Read a.txt' },
      },
      {
        type: 'assistant',
        uuid: `${agent.id}-a1`,
        isSidechain: true,
        agentId: agent.id,
        timestamp: '2026-12-30T10:00:01.000Z',
        message: {
          id: `msg-${agent.id}`,
          role: 'assistant',
          model: 'claude-haiku',
          stop_reason: 'end_turn',
          usage: { input_tokens: 5, output_tokens: 7 },
          content: [{ type: 'text', text: 'It says hello' }],
        },
      },
    ]
    writeFileSync(
      join(subagents, `agent-${agent.id}.jsonl`),
      lines.map((line) => JSON.stringify(line)).join('\n')
    )
    if (agent.meta) {
      writeFileSync(join(subagents, `agent-${agent.id}.meta.json`), JSON.stringify(agent.meta))
    }
  }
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

function started(
  taskID: string,
  extra: Partial<Extract<ClaudeTurnEvent, { type: 'task-started' }>> = {}
): ClaudeTurnEvent {
  return {
    type: 'task-started',
    taskID,
    toolUseID: `tool-${taskID}`,
    description: `Run ${taskID}`,
    taskType: 'local_agent',
    subagentType: 'Explore',
    backgrounded: false,
    ...extra,
  }
}

/** Open a turn on a new thread and hand back its event feed. */
async function openTurn(context: ReturnType<typeof fixture>) {
  const thread = await context.threads.create({ location: { directory: '/tmp' } })
  const emit = await new Promise<(event: ClaudeTurnEvent) => void>((resolve) => {
    context.gateway.script = (_request, send) => resolve(send)
    void context.runtime.prompt(thread.id, { text: 'Delegate' })
  })
  const eventsFor = (threadID: string) =>
    context.received.filter((event) => 'threadID' in event.data && event.data.threadID === threadID)
  return { sessionId: thread.id, emit, eventsFor }
}

describe('subagent thread IDs', () => {
  it('round trips and rejects parts that could name another path', () => {
    expect(parseSubagentThreadID(subagentThreadID('s1', 'a1'))).toEqual({
      sessionId: 's1',
      agentID: 'a1',
    })
    expect(parseSubagentThreadID(randomUUID())).toBeUndefined()
    expect(parseSubagentThreadID('subagent:s1:../../secret')).toBeUndefined()
  })
})

describe('subagent transcripts', () => {
  it('lists children under the agent that launched them and hides internal forks', async () => {
    const { projects, threads } = fixture()
    const parent = await threads.create({ location: { directory: '/tmp' } })
    writeSession(projects, parent.id, [
      { id: 'a1', meta: { agentType: 'Explore', description: 'Find it', toolUseId: 't1' } },
      { id: 'a2', meta: { agentType: 'general-purpose', parentAgentId: 'a1' } },
      { id: 'acompact-1' },
    ])

    const children = await threads.list({ parentID: parent.id })
    expect(children.data).toHaveLength(1)
    expect(children.data[0]).toMatchObject({
      id: subagentThreadID(parent.id, 'a1'),
      parentID: parent.id,
      readOnly: true,
      title: 'Find it',
      agent: 'Explore',
      model: { id: 'claude-haiku' },
      tokens: { input: 5, output: 7 },
      harnessProjectID: parent.harnessProjectID,
      location: { directory: '/tmp' },
      time: { created: Date.parse('2026-12-30T10:00:00.000Z') },
    })

    const nested = await threads.list({ parentID: subagentThreadID(parent.id, 'a1') })
    expect(nested.data.map((thread) => thread.id)).toEqual([subagentThreadID(parent.id, 'a2')])
    const roots = await threads.list({ directory: '/tmp' })
    expect(roots.data.map((thread) => thread.id)).toEqual([parent.id])
  })

  it('reads the transcript with the prompt attributed to the parent agent', async () => {
    const { projects, threads } = fixture()
    const parent = await threads.create({ location: { directory: '/tmp' } })
    writeSession(projects, parent.id, [{ id: 'a1', meta: { agentType: 'Explore' } }])
    const id = subagentThreadID(parent.id, 'a1')

    expect((await threads.messages(id, { order: 'asc' })).data).toMatchObject([
      { type: 'user', text: 'Read a.txt', origin: { kind: 'agent' } },
      { type: 'assistant', agent: 'Explore', content: [{ type: 'text', text: 'It says hello' }] },
    ])
    await expect(threads.get(subagentThreadID(parent.id, 'missing'))).rejects.toMatchObject({
      status: 404,
    })
  })

  it('follows the parent archive state', async () => {
    const { projects, threads } = fixture()
    const parent = await threads.create({ location: { directory: '/tmp' } })
    writeSession(projects, parent.id, [{ id: 'a1', meta: { agentType: 'Explore' } }])
    const id = subagentThreadID(parent.id, 'a1')

    await threads.update(id, { archived: true })
    expect((await threads.get(id)).time.archived).toBeUndefined()
    await threads.update(parent.id, { archived: true })
    expect((await threads.get(id)).time.archived).toBeDefined()
  })

  it('refuses actions that need a harness session', async () => {
    const { app, gateway } = fixture()
    const path = `/harness/v1/threads/${encodeURIComponent(subagentThreadID('s1', 'a1'))}`
    const post = (action: string) =>
      app.request(`${path}/${action}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text: 'Hi' }),
      })

    for (const action of ['prompt', 'fork', 'model', 'compact']) {
      expect((await post(action)).status).toBe(409)
    }
    expect((await app.request(path, { method: 'DELETE' })).status).toBe(409)
    expect((await post('view')).status).toBe(204)
    expect(gateway.opened).toEqual([])
  })
})

describe('subagent frames', () => {
  it('addresses output to the subagent and drops duplicate tool frames', () => {
    const toolResult: ClaudeTurnEvent = {
      type: 'tool-result',
      toolID: 'c1',
      content: 'ok',
      isError: false,
    }
    const called: ClaudeTurnEvent = {
      type: 'tool-called',
      assistantMessageID: 'm1',
      toolID: 'c1',
      name: 'Bash',
      input: {},
    }
    expect(
      subagentEvents({ parent_tool_use_id: 't1', agent_id: 'a1' }, [called, toolResult])
    ).toEqual([{ type: 'subagent', agentID: 'a1', toolUseID: 't1', event: toolResult }])
  })
})

describe('live subagents', () => {
  it('streams a run into its own thread and leaves the parent alone', async () => {
    const context = fixture()
    const { sessionId, emit, eventsFor } = await openTurn(context)
    const id = subagentThreadID(sessionId, 'a1')
    emit(started('a1'))

    expect(eventsFor(id)[0]).toMatchObject({
      type: 'thread.created',
      data: { parentID: sessionId, title: 'Run a1', agent: 'Explore' },
    })
    expect(context.runtime.activeThreads()).toEqual({
      [sessionId]: { type: 'running' },
      [id]: { type: 'running' },
    })
    // Listed before Claude Code has written its transcript.
    expect((await context.threads.list({ parentID: sessionId })).data).toHaveLength(1)

    const block = (content: Extract<ClaudeTurnEvent, { type: 'assistant' }>['content']) =>
      emit({
        type: 'subagent',
        // Older frames carry only the call that started the agent.
        toolUseID: 'tool-a1',
        event: {
          type: 'assistant',
          assistantMessageID: 'm1',
          model: 'claude-haiku',
          content,
          aborted: false,
        },
      })
    block([{ type: 'text', text: 'Looking' }])
    block([{ type: 'tool_use', id: 'c1', name: 'Bash', input: { command: 'ls' } }])
    block([{ type: 'text', text: 'Found' }])
    emit({
      type: 'subagent',
      agentID: 'a1',
      toolUseID: 'tool-a1',
      event: { type: 'tool-result', toolID: 'c1', content: 'a.txt', isError: false },
    })
    emit({ type: 'task-updated', taskID: 'a1', status: 'completed' })
    emit({ type: 'task-ended', taskID: 'a1', status: 'completed', summary: 'done' })

    const child = eventsFor(id)
    const ordinals = child.flatMap((event) =>
      event.type === 'thread.text.ended' ? [event.data.ordinal] : []
    )
    expect(new Set(ordinals).size).toBe(2)
    expect(child.filter((event) => event.type === 'thread.tool.success')).toHaveLength(1)
    expect(child.filter((event) => event.type === 'thread.execution.succeeded')).toHaveLength(1)
    expect(eventsFor(sessionId).some((event) => event.type.startsWith('thread.tool'))).toBe(false)
    expect((await context.threads.get(id)).outcome).toBe('succeeded')
    expect(context.runtime.activeThreads()).toEqual({ [sessionId]: { type: 'running' } })
  })

  it('keeps a background run past the parent turn and stops it alone', async () => {
    const context = fixture()
    const { sessionId, emit, eventsFor } = await openTurn(context)
    const foreground = subagentThreadID(sessionId, 'a1')
    const background = subagentThreadID(sessionId, 'a2')
    emit(started('a1'))
    emit(started('a2', { backgrounded: true }))
    emit(result(sessionId))
    // The parent releases its own turn on the next tick.
    await new Promise((resolve) => setTimeout(resolve, 0))

    // A foreground run cannot outlive the turn, even when its end frame is lost.
    expect(context.runtime.activeThreads()).toEqual({ [background]: { type: 'running' } })
    expect(eventsFor(foreground).at(-1)).toMatchObject({ data: { status: { type: 'idle' } } })

    expect(await context.runtime.interrupt(background)).toEqual({ interrupted: true })
    expect(context.gateway.stoppedTasks).toEqual([{ sessionId, taskID: 'a2' }])
    expect(context.gateway.interrupts).toEqual([])
    emit({ type: 'task-ended', taskID: 'a2', status: 'stopped', summary: '' })
    expect(eventsFor(background).map((event) => event.type)).toContain(
      'thread.execution.interrupted'
    )
    expect(await context.runtime.interrupt(background)).toEqual({ interrupted: false })
  })

  it('stops a background subagent through its background work without interrupting the parent', async () => {
    const context = fixture()
    const { sessionId, emit, eventsFor } = await openTurn(context)
    const background = subagentThreadID(sessionId, 'a2')
    emit(started('a2', { backgrounded: true }))
    emit(result(sessionId))
    await new Promise((resolve) => setTimeout(resolve, 0))

    const response = await context.app.request(
      `/harness/v1/threads/${sessionId}/background/a2/stop`,
      { method: 'POST' }
    )
    expect(await response.json()).toEqual({ stopped: true })
    expect(context.gateway.stoppedTasks).toEqual([{ sessionId, taskID: 'a2' }])
    expect(context.gateway.interrupts).toEqual([])
    expect(context.runtime.backgroundWork()).toEqual([])
    expect(context.runtime.activeThreads()).toEqual({ [background]: { type: 'running' } })

    emit({ type: 'task-ended', taskID: 'a2', status: 'stopped', summary: '' })
    expect(context.runtime.activeThreads()).toEqual({})
    expect(eventsFor(background).map((event) => event.type)).toContain(
      'thread.execution.interrupted'
    )
  })

  it('nests under a known parent agent only', async () => {
    const context = fixture()
    const { sessionId, emit, eventsFor } = await openTurn(context)
    emit(started('a1'))
    emit(started('a2', { parentTaskID: 'a1' }))
    emit(started('a3', { parentTaskID: 'gone' }))

    expect(eventsFor(subagentThreadID(sessionId, 'a2'))[0]).toMatchObject({
      data: { parentID: subagentThreadID(sessionId, 'a1') },
    })
    expect(eventsFor(subagentThreadID(sessionId, 'a3'))[0]).toMatchObject({
      data: { parentID: sessionId },
    })
  })

  it('asks for a background approval in the subagent thread, else in the parent', async () => {
    const context = fixture()
    const { sessionId, emit } = await openTurn(context)
    emit(started('a1'))
    emit(started('a2', { backgrounded: true }))
    const ask = (agentID: string) =>
      context.gateway.opened[0]!.onPermission({
        id: agentID,
        toolName: 'Bash',
        input: { command: 'ls' },
        toolUseID: `call-${agentID}`,
        agentID,
        signal: new AbortController().signal,
      })
    void ask('a1')
    const pending = ask('a2')

    const requests = context.runtime.permissions('/tmp')
    const background = subagentThreadID(sessionId, 'a2')
    expect(requests.map((request) => request.threadID)).toEqual([sessionId, background])
    await context.runtime.replyPermission(background, requests[1]!.id, 'once')
    expect(await pending).toMatchObject({ behavior: 'allow' })
  })

  it('ends every run when the session closes', async () => {
    const context = fixture()
    const { sessionId, emit, eventsFor } = await openTurn(context)
    emit(started('a1', { backgrounded: true }))
    context.gateway.exitSession(sessionId)
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(context.runtime.activeThreads()).toEqual({})
    expect(eventsFor(subagentThreadID(sessionId, 'a1')).map((event) => event.type)).toContain(
      'thread.execution.interrupted'
    )
  })
})
