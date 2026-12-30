import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { ClaraEvent } from '@clara/api-contract'
import { EventBus } from '@clara/adapter-runtime'
import { ClaudeRuntime } from '../src/runtime.ts'
import { ThreadService } from '../src/threads.ts'
import { ThreadStore } from '../src/store.ts'
import { FakeClaudeGateway } from './fake-claude.ts'

function fixture() {
  const gateway = new FakeClaudeGateway()
  const events = new EventBus()
  const received: ClaraEvent[] = []
  events.subscribe((event) => received.push(event))
  const store = new ThreadStore(join(tmpdir(), `clara-claude-runtime-${randomUUID()}.json`))
  const threads = new ThreadService(gateway, store, '0.1.0', (event) => events.publish(event))
  const runtime = new ClaudeRuntime(gateway, threads, events, {})
  return { gateway, events, received, store, threads, runtime }
}

function waitFor(received: ClaraEvent[], type: ClaraEvent['type']) {
  return new Promise<ClaraEvent>((resolve) => {
    const timer = setInterval(() => {
      const event = received.find((item) => item.type === type)
      if (event) {
        clearInterval(timer)
        resolve(event)
      }
    }, 5)
  })
}

async function create(runtime: ThreadService) {
  return runtime.create({ location: { directory: '/tmp' } })
}

describe('Claude runtime', () => {
  it('streams text, usage, and an idle turn', async () => {
    const { gateway, received, threads, runtime } = fixture()
    const thread = await create(threads)
    const threadId = thread.id
    gateway.script = async (request, emit) => {
      emit({
        type: 'init',
        sessionId: threadId,
        model: 'claude-sonnet',
        version: '2.1.325',
        cwd: '/tmp',
        tools: [],
        agents: [],
        commands: [],
        skills: [],
        permissionMode: 'default',
        provider: gateway.providerValue,
      })
      emit({ type: 'message-start', assistantMessageID: 'a1', model: 'claude-sonnet' })
      emit({ type: 'text-started', assistantMessageID: 'a1', ordinal: 0 })
      emit({ type: 'text-delta', assistantMessageID: 'a1', ordinal: 0, delta: 'Hello' })
      emit({ type: 'text-ended', assistantMessageID: 'a1', ordinal: 0, text: 'Hello' })
      emit({
        type: 'assistant',
        assistantMessageID: 'a1',
        model: 'claude-sonnet',
        content: [{ type: 'text', text: 'Hello' }],
        usage: { input: 10, output: 5, reasoning: 0, cacheRead: 2, cacheWrite: 1 },
        aborted: false,
      })
      emit({
        type: 'result',
        subtype: 'success',
        sessionId: threadId,
        costUsd: 0.01,
        usage: { input: 10, output: 5, reasoning: 0, cacheRead: 2, cacheWrite: 1 },
        modelUsage: {
          'claude-sonnet': { input: 10, output: 5, reasoning: 0, cacheRead: 2, cacheWrite: 1 },
        },
        errors: [],
        aborted: false,
        userMessageID: request.sessionId,
      })
    }

    const prompt = await runtime.prompt(threadId, { text: 'Hi' })
    await waitFor(received, 'thread.idle')

    expect(prompt).toMatchObject({ type: 'user', payload: { text: 'Hi' } })
    expect(received.map((event) => event.type)).toEqual(
      expect.arrayContaining([
        'thread.execution.started',
        'thread.step.started',
        'thread.text.delta',
        'thread.step.ended',
        'thread.usage.updated',
        'thread.execution.succeeded',
        'thread.idle',
      ])
    )
    const step = received.find((event) => event.type === 'thread.step.started')
    expect(step).toMatchObject({ data: { model: { providerID: 'anthropic' } } })
    const delivered = received.find((event) => event.type === 'thread.inbox.delivered')
    expect(delivered).toMatchObject({
      data: { inboxID: prompt.id, item: { id: prompt.id, type: 'user', payload: { text: 'Hi' } } },
    })
    expect(gateway.sends[0]?.input.userMessageID).toBe(prompt.id)
    expect((await threads.get(threadId)).cost).toBe(0.01)
  })

  it('records the command on the prompt that ran it', async () => {
    const { gateway, received, threads, runtime } = fixture()
    const { id: threadId } = await create(threads)
    gateway.script = async () => {}
    await runtime.command(threadId, { name: 'review', text: ' for web ' })
    await waitFor(received, 'thread.inbox.delivered')

    expect(gateway.sends[0]?.input.text).toBe('/review for web')
    expect(received.find((event) => event.type === 'thread.inbox.delivered')).toMatchObject({
      data: {
        item: {
          payload: {
            text: '/review for web',
            metadata: { command: { name: 'review', arguments: 'for web' } },
          },
        },
      },
    })
  })

  it('gives every step its own usage instead of zeros or the turn total', async () => {
    const { gateway, received, threads, runtime } = fixture()
    const thread = await create(threads)
    const threadId = thread.id
    const first = { input: 3, output: 40, reasoning: 0, cacheRead: 20_000, cacheWrite: 100 }
    const second = { input: 2, output: 60, reasoning: 0, cacheRead: 20_100, cacheWrite: 300 }
    gateway.script = async (request, emit) => {
      emit({ type: 'message-start', assistantMessageID: 'a1', model: 'claude-sonnet' })
      emit({ type: 'usage', assistantMessageID: 'a1', usage: { ...first, output: 1 } })
      emit({
        type: 'tool-input-started',
        assistantMessageID: 'a1',
        index: 0,
        toolID: 't1',
        name: 'Read',
      })
      emit({
        type: 'tool-input-ended',
        assistantMessageID: 'a1',
        index: 0,
        toolID: 't1',
        text: '{}',
      })
      emit({ type: 'usage', assistantMessageID: 'a1', usage: first })
      emit({
        type: 'assistant',
        assistantMessageID: 'a1',
        model: 'claude-sonnet',
        content: [{ type: 'tool_use', id: 't1', name: 'Read', input: {} }],
        stopReason: 'tool_use',
        // Partial assistant messages can carry a stale output count.
        usage: { ...first, output: 1 },
        aborted: false,
      })
      emit({ type: 'tool-result', toolID: 't1', content: 'ok', isError: false })
      emit({ type: 'message-start', assistantMessageID: 'a2', model: 'claude-sonnet' })
      emit({ type: 'usage', assistantMessageID: 'a2', usage: second })
      emit({ type: 'text-started', assistantMessageID: 'a2', ordinal: 0 })
      emit({ type: 'text-ended', assistantMessageID: 'a2', ordinal: 0, text: 'Done' })
      emit({
        type: 'assistant',
        assistantMessageID: 'a2',
        model: 'claude-sonnet',
        content: [{ type: 'text', text: 'Done' }],
        stopReason: 'end_turn',
        usage: second,
        aborted: false,
      })
      const total = {
        input: first.input + second.input,
        output: first.output + second.output,
        reasoning: 0,
        cacheRead: first.cacheRead + second.cacheRead,
        cacheWrite: first.cacheWrite + second.cacheWrite,
      }
      emit({
        type: 'result',
        subtype: 'success',
        sessionId: threadId,
        costUsd: 0.02,
        usage: total,
        modelUsage: { 'claude-sonnet': total },
        errors: [],
        aborted: false,
        userMessageID: request.sessionId,
      })
    }

    await runtime.prompt(threadId, { text: 'Read it' })
    await waitFor(received, 'thread.idle')

    const ended = received.filter((event) => event.type === 'thread.step.ended')
    expect(ended).toMatchObject([
      {
        data: {
          assistantMessageID: 'a1',
          tokens: { input: 3, output: 40, reasoning: 0, cache: { read: 20_000, write: 100 } },
        },
      },
      {
        data: {
          assistantMessageID: 'a2',
          cost: 0.02,
          tokens: { input: 2, output: 60, reasoning: 0, cache: { read: 20_100, write: 300 } },
        },
      },
    ])
    const usage = received.find((event) => event.type === 'thread.usage.updated')
    expect(usage).toMatchObject({
      data: { tokens: { input: 5, output: 100, cache: { read: 40_100, write: 400 } } },
    })
  })

  it('uses the resolved provider and default model', async () => {
    const { gateway, received, threads, runtime } = fixture()
    gateway.providerValue = { id: 'ollama', name: 'Ollama' }
    gateway.defaultModelValue = 'gemma4:26b'
    const thread = await create(threads)
    const threadId = thread.id
    gateway.script = async (request, emit) => {
      emit({
        type: 'init',
        sessionId: threadId,
        model: 'gemma4:26b',
        version: '2.1.325',
        cwd: '/tmp',
        tools: [],
        agents: [],
        commands: [],
        skills: [],
        permissionMode: 'default',
        provider: gateway.providerValue,
      })
      emit({ type: 'message-start', assistantMessageID: 'a1', model: 'gemma4:26b' })
      emit({
        type: 'assistant',
        assistantMessageID: 'a1',
        model: 'gemma4:26b',
        content: [{ type: 'text', text: 'Hello' }],
        usage: { input: 1, output: 1, reasoning: 0, cacheRead: 0, cacheWrite: 0 },
        aborted: false,
      })
      emit({
        type: 'result',
        subtype: 'success',
        sessionId: request.sessionId,
        costUsd: 0,
        usage: { input: 1, output: 1, reasoning: 0, cacheRead: 0, cacheWrite: 0 },
        modelUsage: {
          'gemma4:26b': { input: 1, output: 1, reasoning: 0, cacheRead: 0, cacheWrite: 0 },
        },
        errors: [],
        aborted: false,
      })
    }

    await runtime.prompt(threadId, { text: 'Hi' })
    await waitFor(received, 'thread.idle')

    expect(gateway.opened[0]?.model).toBe('gemma4:26b')
    const step = received.find((event) => event.type === 'thread.step.started')
    expect(step).toMatchObject({
      data: { model: { id: 'gemma4:26b', providerID: 'ollama' } },
    })
    expect((await threads.get(threadId)).model).toMatchObject({
      id: 'gemma4:26b',
      providerID: 'ollama',
    })
  })

  it('round-trips a permission request', async () => {
    const { gateway, received, threads, runtime } = fixture()
    const thread = await create(threads)
    const threadId = thread.id
    let decision: { behavior: string } | undefined
    gateway.script = async (request, emit) => {
      decision = await request.onPermission({
        id: 'permission',
        toolName: 'Bash',
        input: { command: 'ls' },
        toolUseID: 't1',
        signal: new AbortController().signal,
      })
      emit({ type: 'message-start', assistantMessageID: 'a1', model: 'claude-sonnet' })
      emit({
        type: 'result',
        subtype: 'success',
        sessionId: threadId,
        costUsd: 0,
        usage: { input: 1, output: 1, reasoning: 0, cacheRead: 0, cacheWrite: 0 },
        modelUsage: {},
        errors: [],
        aborted: false,
      })
    }

    await runtime.prompt(threadId, { text: 'Run it' })
    const asked = await waitFor(received, 'permission.asked')
    if (asked.type !== 'permission.asked') throw new Error('missing permission event')
    expect(asked.data.resources).toEqual(['ls'])
    expect(asked.data.resources.join('\n')).not.toContain('[truncated')
    await runtime.replyPermission(threadId, asked.data.id, 'once')
    await waitFor(received, 'thread.idle')

    expect(decision).toEqual({ behavior: 'allow', updatedInput: { command: 'ls' } })
    expect(received.map((event) => event.type)).toContain('permission.replied')
  })

  it('applies every suggested permission scope on always', async () => {
    const { gateway, received, threads, runtime } = fixture()
    const thread = await create(threads)
    const threadId = thread.id
    const sessionMode = { type: 'setMode', mode: 'acceptEdits', destination: 'session' }
    const localRule = {
      type: 'addRules',
      rules: [{ toolName: 'Bash', ruleContent: 'ls:*' }],
      behavior: 'allow',
      destination: 'localSettings',
    }
    let decision: unknown
    gateway.script = async (request, emit) => {
      decision = await request.onPermission({
        id: 'permission',
        toolName: 'Edit',
        input: { file_path: 'a.ts' },
        toolUseID: 't1',
        suggestions: [sessionMode, localRule, { destination: 'session' }, 'bogus'],
        signal: new AbortController().signal,
      })
      emit({
        type: 'result',
        subtype: 'success',
        sessionId: threadId,
        costUsd: 0,
        usage: { input: 1, output: 1, reasoning: 0, cacheRead: 0, cacheWrite: 0 },
        modelUsage: {},
        errors: [],
        aborted: false,
      })
    }

    await runtime.prompt(threadId, { text: 'Edit it' })
    const asked = await waitFor(received, 'permission.asked')
    if (asked.type !== 'permission.asked') throw new Error('missing permission event')
    expect(asked.data.save).toEqual(['Accept Edits mode for this thread', 'Bash(ls:*)'])
    expect(asked.data).not.toHaveProperty('alwaysAvailable')
    await runtime.replyPermission(threadId, asked.data.id, 'always')
    await waitFor(received, 'thread.idle')

    expect(decision).toEqual({
      behavior: 'allow',
      updatedInput: { file_path: 'a.ts' },
      updatedPermissions: [sessionMode, localRule],
    })
  })

  const rule = {
    type: 'addRules',
    rules: [{ toolName: 'EnterWorktree' }],
    behavior: 'allow',
    destination: 'session',
  }
  it.each([
    ['offers no rule', {}],
    ['offers an empty list', { suggestions: [] }],
    ['suppresses the rule', { suggestions: [rule], suppressAlwaysAllow: true }],
  ])('does not offer always when Claude Code %s', async (_name, extra) => {
    const { gateway, received, threads, runtime } = fixture()
    const { id: threadId } = await create(threads)
    let decision: unknown
    gateway.script = async (request) => {
      decision = await request.onPermission({
        id: 'permission',
        toolName: 'EnterWorktree',
        input: { path: '/tmp/w' },
        toolUseID: 't1',
        signal: new AbortController().signal,
        ...extra,
      })
    }
    await runtime.prompt(threadId, { text: 'Enter it' })
    const asked = await waitFor(received, 'permission.asked')
    if (asked.type !== 'permission.asked') throw new Error('missing permission event')
    expect(asked.data.alwaysAvailable).toBe(false)
    expect(asked.data).not.toHaveProperty('save')

    // An older client can still send always; it must not save a rule.
    await runtime.replyPermission(threadId, asked.data.id, 'always')
    await expect
      .poll(() => decision)
      .toEqual({ behavior: 'allow', updatedInput: { path: '/tmp/w' } })
  })

  it('moves the thread to Act when a plan is approved', async () => {
    const { gateway, received, threads, runtime } = fixture()
    const { id: threadId } = await create(threads)
    let decision: unknown
    gateway.script = async (request) => {
      decision = await request.onPermission({
        id: 'permission',
        toolName: 'ExitPlanMode',
        input: { plan: 'Do it' },
        toolUseID: 't1',
        signal: new AbortController().signal,
      })
    }
    await runtime.prompt(threadId, { text: 'Plan it' })
    const asked = await waitFor(received, 'permission.asked')
    if (asked.type !== 'permission.asked') throw new Error('missing permission event')
    await runtime.replyPermission(threadId, asked.data.id, 'once')
    await expect
      .poll(() => decision)
      .toMatchObject({
        behavior: 'allow',
        updatedPermissions: [{ type: 'setMode', mode: 'auto', destination: 'session' }],
      })
  })

  it('clears the card when Claude Code withdraws a request', async () => {
    const { gateway, received, threads, runtime } = fixture()
    const { id: threadId } = await create(threads)
    const abort = new AbortController()
    gateway.script = async (request) => {
      await request.onPermission({
        id: 'permission',
        toolName: 'Bash',
        input: { command: 'ls' },
        toolUseID: 't1',
        signal: abort.signal,
      })
    }
    await runtime.prompt(threadId, { text: 'Run it' })
    await waitFor(received, 'permission.asked')
    expect(runtime.permissions()).toHaveLength(1)
    abort.abort()
    expect(runtime.permissions()).toEqual([])
    expect(await waitFor(received, 'permission.replied')).toMatchObject({
      data: { threadID: threadId, reply: 'reject' },
    })
  })
})

describe('Claude question forms', () => {
  it('maps AskUserQuestion to a Clara form and returns answers', async () => {
    const { gateway, received, threads, runtime } = fixture()
    const thread = await create(threads)
    const threadId = thread.id
    let decision: { behavior: string; updatedInput?: Record<string, unknown> } | undefined
    gateway.script = async (request, emit) => {
      decision = await request.onPermission({
        id: 'question',
        toolName: 'AskUserQuestion',
        input: {
          questions: [
            {
              question: 'Continue?',
              header: 'Continue',
              options: [{ label: 'Yes' }, { label: 'No' }],
              multiSelect: false,
            },
          ],
        },
        toolUseID: 'q1',
        signal: new AbortController().signal,
      })
      emit({
        type: 'result',
        subtype: 'success',
        sessionId: threadId,
        costUsd: 0,
        usage: { input: 1, output: 1, reasoning: 0, cacheRead: 0, cacheWrite: 0 },
        modelUsage: {},
        errors: [],
        aborted: false,
      })
    }

    await runtime.prompt(threadId, { text: 'Ask me' })
    const created = await waitFor(received, 'form.created')
    if (created.type !== 'form.created') throw new Error('missing form')
    expect(created.data.form.fields[0]).toMatchObject({
      key: 'q0',
      type: 'string',
      title: 'Continue',
      options: [{ value: 'Yes' }, { value: 'No' }],
    })

    await runtime.replyForm(threadId, created.data.form.id, { q0: 'Yes' })
    await waitFor(received, 'thread.idle')

    expect(decision).toMatchObject({
      behavior: 'allow',
      updatedInput: { answers: { 'Continue?': 'Yes' } },
    })
  })
})
