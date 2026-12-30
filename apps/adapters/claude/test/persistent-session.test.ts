import { randomUUID } from 'node:crypto'
import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import type { ClaraEvent } from '@clara/api-contract'
import type { ClaudeConfig } from '../src/config.ts'
import { EventBus } from '@clara/adapter-runtime'
import { ClaudeRuntime } from '../src/runtime.ts'
import type { ClaudeTurnEvent } from '../src/sdk.ts'
import { ThreadService } from '../src/threads.ts'
import { ThreadStore } from '../src/store.ts'
import { FakeClaudeGateway } from './fake-claude.ts'

function fixture(config: ClaudeConfig = {}) {
  const gateway = new FakeClaudeGateway()
  const events = new EventBus()
  const received: ClaraEvent[] = []
  events.subscribe((event) => received.push(event))
  const store = new ThreadStore(join(tmpdir(), `clara-claude-session-${randomUUID()}.json`))
  const threads = new ThreadService(
    gateway,
    store,
    '0.1.0',
    (event) => events.publish(event),
    config
  )
  const runtime = new ClaudeRuntime(gateway, threads, events, config)
  return { gateway, events, received, store, threads, runtime }
}

async function create(threads: ThreadService) {
  return threads.create({ location: { directory: '/tmp' } })
}

function result(sessionId: string, options: { aborted?: boolean } = {}): ClaudeTurnEvent {
  return {
    type: 'result',
    subtype: options.aborted ? 'error_during_execution' : 'success',
    sessionId,
    costUsd: 0,
    usage: { input: 1, output: 1, reasoning: 0, cacheRead: 0, cacheWrite: 0 },
    modelUsage: {},
    errors: [],
    aborted: options.aborted ?? false,
  }
}

function count(received: ClaraEvent[], type: ClaraEvent['type']): number {
  return received.filter((event) => event.type === type).length
}

async function waitUntil(predicate: () => boolean, timeoutMs = 1_500): Promise<void> {
  const started = Date.now()
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) throw new Error('Timed out waiting for condition')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

async function waitForCount(
  received: ClaraEvent[],
  type: ClaraEvent['type'],
  expected: number,
  timeoutMs = 1_500
): Promise<void> {
  await waitUntil(() => count(received, type) >= expected, timeoutMs)
}

describe('Claude persistent sessions', () => {
  it('reuses one open session for consecutive prompts', async () => {
    const { gateway, received, threads, runtime } = fixture()
    const thread = await create(threads)
    gateway.script = async (request, emit) => {
      emit(result(request.sessionId))
    }

    await runtime.prompt(thread.id, { text: 'One' })
    await waitForCount(received, 'thread.idle', 1)
    await runtime.prompt(thread.id, { text: 'Two' })
    await waitForCount(received, 'thread.idle', 2)

    expect(gateway.opened).toHaveLength(1)
    expect(gateway.sends.map((send) => send.input.text)).toEqual(['One', 'Two'])
    expect(gateway.activeSessions()).toEqual([thread.id])
    expect(gateway.closedSessions).toEqual([])
  })

  it('reads the first prompt from the transcript while its turn still runs', async () => {
    const { gateway, threads, runtime } = fixture()
    const thread = await create(threads)
    let held: ((event: ClaudeTurnEvent) => void) | undefined
    gateway.script = async (_request, emit) => {
      held = emit
    }

    const item = await runtime.prompt(thread.id, { text: 'First' })
    await waitUntil(() => held !== undefined)
    gateway.messages = [
      {
        type: 'user',
        uuid: String(item.id),
        sessionId: thread.id,
        parentToolUseID: null,
        parentAgentID: null,
        message: { role: 'user', content: 'First' },
      },
    ]

    const page = await threads.messages(thread.id, {})
    expect(page.data).toMatchObject([{ id: item.id, type: 'user', text: 'First' }])
    held?.(result(thread.id))
  })

  it('steers into the active session without opening another', async () => {
    const { gateway, received, threads, runtime } = fixture()
    const thread = await create(threads)
    let held: ((event: ClaudeTurnEvent) => void) | undefined
    gateway.script = async (request, emit, input) => {
      if (input.text === 'First') {
        held = emit
        return
      }
      emit(result(request.sessionId))
    }

    await runtime.prompt(thread.id, { text: 'First' })
    await waitUntil(() => held !== undefined)
    await runtime.prompt(thread.id, { text: 'Steer' })
    await waitForCount(received, 'thread.idle', 1)

    expect(gateway.opened).toHaveLength(1)
    expect(gateway.sends.map((send) => send.input.text)).toEqual(['First', 'Steer'])
    expect(gateway.sends[1]?.input.priority).toBe('next')
    expect(count(received, 'thread.inbox.delivered')).toBe(2)
    expect(gateway.closedSessions).toEqual([])
  })

  it('runs a queued prompt as the next execution on the same session', async () => {
    const { gateway, received, threads, runtime } = fixture()
    const thread = await create(threads)
    let held: ((event: ClaudeTurnEvent) => void) | undefined
    gateway.script = async (request, emit, input) => {
      if (input.text === 'First') {
        held = emit
        return
      }
      emit(result(request.sessionId))
    }

    await runtime.prompt(thread.id, { text: 'First' })
    await waitUntil(() => held !== undefined)
    await runtime.prompt(thread.id, { text: 'Queued', delivery: 'queue' })

    expect(gateway.sends).toHaveLength(1)
    expect(runtime.inbox(thread.id)).toHaveLength(1)
    expect(count(received, 'thread.inbox.enqueued')).toBe(1)

    if (!held) throw new Error('The first prompt was not running')
    held(result(thread.id))
    await waitForCount(received, 'thread.idle', 2)

    expect(gateway.opened).toHaveLength(1)
    expect(gateway.sends.map((send) => send.input.text)).toEqual(['First', 'Queued'])
    expect(gateway.sends.every((send) => send.sessionId === thread.id)).toBe(true)
  })

  it('interrupts the active turn and keeps the session for the next prompt', async () => {
    const { gateway, received, threads, runtime } = fixture()
    const thread = await create(threads)
    let sends = 0
    gateway.script = async (request, emit) => {
      sends += 1
      if (sends === 1) return
      emit(result(request.sessionId))
    }
    gateway.interruptScript = async (request, emit) => {
      emit(result(request.sessionId, { aborted: true }))
    }

    await runtime.prompt(thread.id, { text: 'Slow' })
    await waitUntil(() => gateway.sends.length === 1)
    await expect(runtime.interrupt(thread.id)).resolves.toEqual({ interrupted: true })
    await waitForCount(received, 'thread.idle', 1)

    expect(gateway.interrupts).toEqual([thread.id])
    expect(received.map((event) => event.type)).toContain('thread.execution.interrupted')
    expect(gateway.opened).toHaveLength(1)
    expect(gateway.closedSessions).toEqual([])
    expect(gateway.activeSessions()).toEqual([thread.id])

    await runtime.prompt(thread.id, { text: 'Next' })
    await waitForCount(received, 'thread.idle', 2)

    expect(gateway.opened).toHaveLength(1)
    expect(gateway.sends.map((send) => send.input.text)).toEqual(['Slow', 'Next'])
  })

  it('closes the old session when the agent changes while idle', async () => {
    const { gateway, received, threads, runtime } = fixture()
    const thread = await create(threads)
    gateway.script = async (request, emit) => {
      emit(result(request.sessionId))
    }

    await runtime.prompt(thread.id, { text: 'Hi' })
    await waitForCount(received, 'thread.idle', 1)
    expect(gateway.opened[0]?.agent).toBe('claude')

    await runtime.setAgent(thread.id, 'reviewer')
    expect(gateway.closedSessions).toEqual([thread.id])
    expect(gateway.activeSessions()).toEqual([])

    await runtime.prompt(thread.id, { text: 'Review' })
    await waitForCount(received, 'thread.idle', 2)

    expect(gateway.opened).toHaveLength(2)
    expect(gateway.opened[1]?.agent).toBe('reviewer')
  })

  it('applies model and permission mode changes to the live session', async () => {
    const { gateway, received, threads, runtime } = fixture()
    const thread = await create(threads)
    gateway.script = async (request, emit) => {
      emit(result(request.sessionId))
    }

    await runtime.prompt(thread.id, { text: 'Hi' })
    await waitForCount(received, 'thread.idle', 1)

    await runtime.setModel(thread.id, { id: 'claude-opus', providerID: 'anthropic' })
    await runtime.setMode(thread.id, { optionID: 'plan' })

    expect(gateway.opened).toHaveLength(1)
    expect(gateway.models).toEqual([{ sessionId: thread.id, model: 'claude-opus' }])
    expect(gateway.permissionModes).toEqual([{ sessionId: thread.id, mode: 'plan' }])
    const stored = await threads.get(thread.id)
    expect(stored.model).toMatchObject({ id: 'claude-opus' })
    expect(stored.mode).toMatchObject({ kind: 'plan' })
  })

  it('fails an active run when its session exits unexpectedly, then reopens', async () => {
    const { gateway, received, threads, runtime } = fixture()
    const thread = await create(threads)
    let sends = 0
    gateway.script = async (request, emit) => {
      sends += 1
      if (sends === 1) return
      emit(result(request.sessionId))
    }

    await runtime.prompt(thread.id, { text: 'Running' })
    await waitUntil(() => gateway.sends.length === 1)
    expect(gateway.exitSession(thread.id)).toBe(true)
    await waitForCount(received, 'thread.idle', 1)

    expect(received.find((event) => event.type === 'thread.execution.failed')).toMatchObject({
      data: { error: { type: 'claude_error', message: 'Claude Code session ended' } },
    })
    expect(gateway.activeSessions()).toEqual([])

    await runtime.prompt(thread.id, { text: 'Retry' })
    await waitForCount(received, 'thread.idle', 2)

    expect(gateway.opened).toHaveLength(2)
    expect(gateway.sends.map((send) => send.input.text)).toEqual(['Running', 'Retry'])
  })

  it('reopens after an idle session exits unexpectedly', async () => {
    const { gateway, received, threads, runtime } = fixture()
    const thread = await create(threads)
    gateway.script = async (request, emit) => {
      emit(result(request.sessionId))
    }

    await runtime.prompt(thread.id, { text: 'One' })
    await waitForCount(received, 'thread.idle', 1)
    expect(gateway.exitSession(thread.id)).toBe(true)
    expect(gateway.activeSessions()).toEqual([])

    await runtime.prompt(thread.id, { text: 'Two' })
    await waitForCount(received, 'thread.idle', 2)

    expect(gateway.opened).toHaveLength(2)
    expect(received.map((event) => event.type)).not.toContain('thread.execution.failed')
  })

  it('close closes the live session', async () => {
    const { gateway, received, threads, runtime } = fixture()
    const thread = await create(threads)
    gateway.script = async (request, emit) => {
      emit(result(request.sessionId))
    }

    await runtime.prompt(thread.id, { text: 'Hi' })
    await waitForCount(received, 'thread.idle', 1)
    expect(gateway.activeSessions()).toEqual([thread.id])

    runtime.close()
    expect(gateway.closedSessions).toEqual([thread.id])
    expect(gateway.activeSessions()).toEqual([])
  })

  it('closeThread and invalidateThread drop idle live sessions', async () => {
    const { gateway, received, threads, runtime } = fixture()
    gateway.script = async (request, emit) => {
      emit(result(request.sessionId))
    }

    const first = await create(threads)
    await runtime.prompt(first.id, { text: 'A' })
    await waitForCount(received, 'thread.idle', 1)
    runtime.closeThread(first.id)
    expect(gateway.closedSessions).toEqual([first.id])

    const second = await create(threads)
    await runtime.prompt(second.id, { text: 'B' })
    await waitForCount(received, 'thread.idle', 2)
    runtime.invalidateThread(second.id)
    expect(gateway.closedSessions).toEqual([first.id, second.id])
    expect(gateway.activeSessions()).toEqual([])
  })

  it('closeThread fails an active run and closes its session', async () => {
    const { gateway, received, threads, runtime } = fixture()
    const thread = await create(threads)
    gateway.script = async () => {}

    await runtime.prompt(thread.id, { text: 'Running' })
    await waitUntil(() => gateway.sends.length === 1)
    runtime.closeThread(thread.id)
    await waitForCount(received, 'thread.idle', 1)

    expect(gateway.closedSessions).toEqual([thread.id])
    expect(received.find((event) => event.type === 'thread.execution.failed')).toMatchObject({
      data: { error: { type: 'claude_error', message: 'The thread was deleted' } },
    })
  })

  it('closes an idle session after the configured idle timeout', async () => {
    vi.useFakeTimers()
    try {
      const { gateway, received, threads, runtime } = fixture({ idleTimeoutMinutes: 1 })
      const thread = await create(threads)
      gateway.script = async (request, emit) => {
        emit(result(request.sessionId))
      }

      await runtime.prompt(thread.id, { text: 'Hi' })
      for (let index = 0; index < 20 && count(received, 'thread.idle') === 0; index += 1) {
        await vi.advanceTimersByTimeAsync(0)
      }
      expect(count(received, 'thread.idle')).toBe(1)
      await vi.advanceTimersByTimeAsync(0)

      expect(gateway.activeSessions()).toEqual([thread.id])
      await vi.advanceTimersByTimeAsync(59_999)
      expect(gateway.activeSessions()).toEqual([thread.id])
      await vi.advanceTimersByTimeAsync(1)
      expect(gateway.closedSessions).toEqual([thread.id])
      expect(gateway.activeSessions()).toEqual([])
    } finally {
      vi.useRealTimers()
    }
  })

  it('starts a queued prompt in the new directory after the thread moves', async () => {
    const newDir = realpathSync(mkdtempSync(join(tmpdir(), 'clara-claude-move-')))
    try {
      const { gateway, received, threads, runtime } = fixture()
      const thread = await create(threads)
      let held: ((event: ClaudeTurnEvent) => void) | undefined
      gateway.script = async (request, emit, input) => {
        if (input.text === 'First') {
          held = emit
          return
        }
        emit(result(request.sessionId))
      }

      await runtime.prompt(thread.id, { text: 'First' })
      await waitUntil(() => held !== undefined)
      await runtime.prompt(thread.id, { text: 'Queued', delivery: 'queue' })
      await threads.move(thread.id, newDir)
      runtime.invalidateThread(thread.id)

      expect(gateway.closedSessions).toEqual([])
      expect(gateway.interrupts).toEqual([])
      expect(gateway.sends).toHaveLength(1)
      expect(runtime.activeThreads()).toEqual({ [thread.id]: { type: 'running' } })

      if (!held) throw new Error('The first prompt was not running')
      held(result(thread.id))
      await waitForCount(received, 'thread.idle', 2)

      expect(gateway.opened).toHaveLength(2)
      expect(gateway.opened[1]).toMatchObject({ directory: newDir })
      expect(gateway.sends.map((send) => send.input.text)).toEqual(['First', 'Queued'])
      expect(gateway.closedSessions).toEqual([thread.id])
      expect(gateway.activeSessions()).toEqual([thread.id])
    } finally {
      rmSync(newDir, { recursive: true, force: true })
    }
  })

  it('appends a synthetic input without a run when resume is false', async () => {
    const { gateway, received, threads, runtime } = fixture()
    const thread = await create(threads)
    gateway.script = async (request, emit, input) => {
      if (input.appendOnly) return
      emit(result(request.sessionId))
    }

    await runtime.prompt(thread.id, { text: 'Hi' })
    await waitForCount(received, 'thread.idle', 1)

    const metadata = { clara: { kind: 'build-start' } }
    const item = await runtime.synthetic(thread.id, {
      text: '/context',
      description: 'Context',
      metadata,
      resume: false,
    })
    await waitUntil(() => gateway.sends.length === 2)

    expect(gateway.opened).toHaveLength(1)
    expect(gateway.sends[1]?.sessionId).toBe(thread.id)
    expect(gateway.sends[1]?.input).toMatchObject({
      text: '/context',
      appendOnly: true,
      userMessageID: item.id,
    })
    expect(received.find((event) => event.type === 'thread.synthetic')).toMatchObject({
      data: { text: '/context', description: 'Context', metadata },
    })

    // Append-only completion fires on a 750ms timer and does not emit thread.idle.
    await new Promise((resolve) => setTimeout(resolve, 800))
    await runtime.prompt(thread.id, { text: 'After' })
    await waitForCount(received, 'thread.idle', 2)

    expect(count(received, 'thread.inbox.enqueued')).toBe(0)
    expect(gateway.opened).toHaveLength(1)
    expect(gateway.sends.map((send) => send.input.text)).toEqual(['Hi', '/context', 'After'])
    expect(gateway.closedSessions).toEqual([])
    expect(gateway.activeSessions()).toEqual([thread.id])
  })

  it.each([true, undefined])(
    'runs a synthetic approval in Act when resume is %s',
    async (resume) => {
      const { gateway, received, store, threads, runtime } = fixture()
      const thread = await create(threads)
      gateway.script = async (request, emit, input) => {
        emit({
          type: 'assistant',
          assistantMessageID: `reply-${input.text}`,
          model: 'sonnet',
          content: [{ type: 'text', text: `Reply to ${input.text}` }],
          stopReason: 'end_turn',
          aborted: false,
        })
        emit(result(request.sessionId))
      }

      await runtime.setMode(thread.id, { mode: 'plan' })
      await runtime.prompt(thread.id, { text: 'Plan it' })
      await waitForCount(received, 'thread.idle', 1)
      await runtime.setMode(thread.id, { mode: 'act' })
      const modesBeforeSend = [...gateway.permissionModes]
      received.length = 0

      const metadata = { clara: { kind: 'build-start' } }
      const item = await runtime.synthetic(thread.id, {
        text: 'Start',
        description: 'Starting work',
        metadata,
        delivery: 'steer',
        ...(resume === undefined ? {} : { resume }),
      })
      await waitForCount(received, 'thread.idle', 1)

      expect(modesBeforeSend.at(-1)).toEqual({ sessionId: thread.id, mode: 'auto' })
      expect(gateway.sends[1]?.input).toEqual({ text: 'Start', userMessageID: item.id })
      expect(count(received, 'thread.execution.started')).toBe(1)
      expect(count(received, 'thread.execution.succeeded')).toBe(1)
      expect(received.find((event) => event.type === 'thread.synthetic')).toMatchObject({
        data: { text: 'Start', description: 'Starting work', metadata },
      })
      expect(received.find((event) => event.type === 'thread.text.ended')).toMatchObject({
        data: { text: 'Reply to Start' },
      })
      expect(store.get(thread.id)?.synthetics?.[item.id]).toEqual({
        description: 'Starting work',
        metadata,
      })
    }
  )

  it('steers a synthetic input into the running turn and queues one on request', async () => {
    const { gateway, received, threads, runtime } = fixture()
    const thread = await create(threads)
    let finishFirst: (() => void) | undefined
    gateway.script = async (request, emit, input) => {
      if (input.text === 'First') finishFirst = () => emit(result(request.sessionId))
      if (input.text === 'Later') emit(result(request.sessionId))
    }

    await runtime.prompt(thread.id, { text: 'First' })
    await waitUntil(() => finishFirst !== undefined)
    const steered = await runtime.synthetic(thread.id, { text: 'Update the plan' })
    await runtime.synthetic(thread.id, { text: 'Later', delivery: 'queue' })

    expect(gateway.sends.map((send) => send.input.text)).toEqual(['First', 'Update the plan'])
    expect(gateway.sends[1]?.input).toEqual({
      text: 'Update the plan',
      priority: 'next',
      userMessageID: steered.id,
    })
    expect(count(received, 'thread.synthetic')).toBe(1)
    expect(count(received, 'thread.inbox.enqueued')).toBe(1)

    finishFirst?.()
    await waitForCount(received, 'thread.idle', 2)
    expect(gateway.sends.map((send) => send.input.text)).toEqual([
      'First',
      'Update the plan',
      'Later',
    ])
    expect(count(received, 'thread.synthetic')).toBe(2)
  })
})
