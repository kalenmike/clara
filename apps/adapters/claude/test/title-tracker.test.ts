import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaraEvent } from '@clara/api-contract'
import { EventBus } from '@clara/adapter-runtime'
import { ClaudeRuntime } from '../src/runtime.ts'
import type { ClaudeTurnEvent } from '../src/sdk.ts'
import { ThreadStore } from '../src/store.ts'
import { ThreadService } from '../src/threads.ts'
import { FakeClaudeGateway } from './fake-claude.ts'

async function runningThread() {
  const gateway = new FakeClaudeGateway()
  const events = new EventBus()
  const received: ClaraEvent[] = []
  events.subscribe((event) => received.push(event))
  const store = new ThreadStore(join(tmpdir(), `clara-claude-title-${randomUUID()}.json`))
  const threads = new ThreadService(gateway, store, '0.1.0', (event) => events.publish(event))
  const runtime = new ClaudeRuntime(gateway, threads, events, {})
  const { id } = await threads.create({ location: { directory: '/tmp' } })
  let emit!: (event: ClaudeTurnEvent) => void
  gateway.script = (_request, send) => {
    emit = send
  }
  await runtime.prompt(id, { text: 'Hi' })
  await vi.advanceTimersByTimeAsync(0)
  return {
    id,
    threads,
    runtime,
    setTitle: (summary: string) => {
      gateway.sessions = [{ sessionId: id, summary, lastModified: 1, cwd: '/tmp' }]
    },
    endTurn: () =>
      emit({
        type: 'result',
        subtype: 'success',
        sessionId: id,
        costUsd: 0,
        usage: { input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0 },
        modelUsage: {},
        errors: [],
        aborted: false,
      }),
    titles: () =>
      received.flatMap((event) => (event.type === 'thread.renamed' ? [event.data.title] : [])),
    types: () => received.map((event) => event.type),
  }
}

describe('generated thread titles', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('announces a title during the turn, once, and again when it changes', async () => {
    const thread = await runningThread()
    await vi.advanceTimersByTimeAsync(5_000)
    expect(thread.titles()).toEqual([])

    thread.setTitle('Sidebar titles')
    await vi.advanceTimersByTimeAsync(10_000)
    expect(thread.titles()).toEqual(['Sidebar titles'])
    expect(thread.types()).not.toContain('thread.idle')

    thread.setTitle('Sidebar title events')
    await vi.advanceTimersByTimeAsync(10_000)
    expect(thread.titles()).toEqual(['Sidebar titles', 'Sidebar title events'])
    thread.runtime.close()
  })

  it('keeps a title set in Clara', async () => {
    const thread = await runningThread()
    await thread.threads.update(thread.id, { title: 'Mine' })
    thread.setTitle('Generated')
    await vi.advanceTimersByTimeAsync(10_000)

    expect(thread.titles()).toEqual(['Mine'])
    expect((await thread.threads.get(thread.id)).title).toBe('Mine')
    thread.runtime.close()
  })

  it('announces a title written as the turn ended, then stops checking', async () => {
    const thread = await runningThread()
    thread.endTurn()
    await vi.advanceTimersByTimeAsync(0)
    expect(thread.types()).toContain('thread.idle')

    thread.setTitle('Quick question')
    await vi.advanceTimersByTimeAsync(3_000)
    expect(thread.titles()).toEqual(['Quick question'])

    thread.setTitle('Later')
    await vi.advanceTimersByTimeAsync(10_000)
    expect(thread.titles()).toEqual(['Quick question'])
    thread.runtime.close()
  })
})
