import { describe, expect, it } from 'vitest'
import type { ClaraEvent, ClaraThreadMailboxSignals, ClaraThreadMessage } from '@clara/api-contract'
import type { ThreadMailboxSignals } from '@clara/shared-types'
import { ThreadSignalProjector } from '../src/activity/thread-signal-projector.ts'
import { markUserPrompt, recordMessagePageSignals } from '../src/activity/thread-signals.ts'
import type { HarnessEventHub } from '../src/harness/events.ts'
import type { HarnessManager } from '../src/harness/manager.ts'
import type { HarnessMetadataStore } from '../src/harness/metadata.ts'
import { createThreadIdentities } from './support/thread-identities.ts'

function setup() {
  const identities = createThreadIdentities()
  const signals = new Map<string, ThreadMailboxSignals>()
  const modes = new Map<string, 'plan' | 'act'>()
  const idle = new Map<string, number>()
  const key = (harnessID: string, threadID: string) => `${harnessID}:${threadID}`
  let listener: ((frame: { harnessID: string; event: ClaraEvent }) => void) | undefined

  const metadata = {
    ensureThread: identities.ensureThread,
    publicIdForThread: identities.publicIdForThread,
    threadForPublicId: identities.threadForPublicId,
    signals: (harnessID: string, threadID: string) => signals.get(key(harnessID, threadID)),
    setSignals: (harnessID: string, threadID: string, value: ThreadMailboxSignals) => {
      signals.set(key(harnessID, threadID), value)
    },
    setIdle: (harnessID: string, threadID: string, idleAt: number) => {
      idle.set(key(harnessID, threadID), idleAt)
    },
    mode: (harnessID: string, threadID: string) => modes.get(key(harnessID, threadID)),
  } as unknown as HarnessMetadataStore

  const events = {
    subscribe: (next: (frame: { harnessID: string; event: ClaraEvent }) => void) => {
      listener = next
      return () => {
        listener = undefined
      }
    },
  } as unknown as HarnessEventHub

  const projector = new ThreadSignalProjector({
    harness: { metadata } as unknown as Pick<HarnessManager, 'metadata'>,
    events,
  })
  projector.start()

  const emit = (event: ClaraEvent) => listener?.({ harnessID: 'harness-a', event })

  return { metadata, projector, emit, signals, modes, idle }
}

function event<T extends ClaraEvent['type']>(type: T, data: Record<string, unknown>): ClaraEvent {
  return { type, data } as unknown as ClaraEvent
}

describe('ThreadSignalProjector', () => {
  it('tracks turn boundaries and form state without reading messages', () => {
    const ctx = setup()
    ctx.emit(event('thread.created', { threadID: 's1' }))
    expect(ctx.signals.get('harness-a:s1')).toEqual({
      last: 'none',
      awaitingInput: false,
      lastError: false,
      planReply: false,
    })

    ctx.emit(event('thread.execution.started', { threadID: 's1' }))
    expect(ctx.signals.get('harness-a:s1')?.last).toBe('user')

    ctx.emit(event('thread.execution.succeeded', { threadID: 's1' }))
    expect(ctx.signals.get('harness-a:s1')).toMatchObject({
      last: 'assistant',
      lastError: false,
      planReply: false,
    })

    ctx.emit(event('form.created', { form: { threadID: 's1' } }))
    expect(ctx.signals.get('harness-a:s1')?.awaitingInput).toBe(true)

    ctx.emit(event('form.replied', { threadID: 's1' }))
    expect(ctx.signals.get('harness-a:s1')?.awaitingInput).toBe(false)
  })

  it('marks failed and plan replies and preserves failure through idle', () => {
    const ctx = setup()
    ctx.metadata.ensureThread('harness-a', 's1')
    ctx.modes.set('harness-a:s1', 'plan')
    ctx.emit(event('thread.execution.started', { threadID: 's1' }))
    ctx.emit(event('thread.execution.succeeded', { threadID: 's1' }))
    expect(ctx.signals.get('harness-a:s1')?.planReply).toBe(true)
    expect(ctx.signals.get('harness-a:s1')?.lastError).toBe(false)

    ctx.emit(event('thread.step.failed', { threadID: 's1' }))
    expect(ctx.signals.get('harness-a:s1')).toMatchObject({
      last: 'assistant',
      lastError: true,
      planReply: false,
    })

    ctx.emit(event('thread.idle', { threadID: 's1' }))
    expect(ctx.signals.get('harness-a:s1')?.lastError).toBe(true)
  })

  it('stamps the idle time only when a turn settles', () => {
    const ctx = setup()
    ctx.emit(event('thread.created', { threadID: 's1' }))
    ctx.emit(event('thread.execution.started', { threadID: 's1' }))
    expect(ctx.idle.has('harness-a:s1')).toBe(false)

    ctx.emit(event('thread.idle', { threadID: 's1' }))
    expect(ctx.idle.get('harness-a:s1')).toBeGreaterThan(0)
  })

  it('records a user prompt and refreshes from the newest opened page', () => {
    const ctx = setup()
    ctx.metadata.ensureThread('harness-a', 's1')
    markUserPrompt(ctx.metadata, 'harness-a', 's1')
    expect(ctx.signals.get('harness-a:s1')).toEqual({
      last: 'user',
      awaitingInput: false,
      lastError: false,
      planReply: false,
    })

    const user: ClaraThreadMessage = {
      id: 'u1',
      type: 'user',
      time: { created: 10 },
      text: 'hello',
    }
    const assistant: ClaraThreadMessage = {
      id: 'a1',
      type: 'assistant',
      time: { created: 11 },
      agent: 'build',
      model: { id: 'model', providerID: 'provider' },
      content: [],
      finish: 'stop',
    }
    recordMessagePageSignals(ctx.metadata, 'harness-a', 's1', [assistant, user])
    expect(ctx.signals.get('harness-a:s1')).toMatchObject({
      last: 'assistant',
      lastError: false,
      planReply: true,
    })
  })

  it('ignores token and tool events', () => {
    const ctx = setup()
    ctx.metadata.ensureThread('harness-a', 's1')
    const before: ClaraThreadMailboxSignals | undefined = ctx.signals.get('harness-a:s1')
    ctx.emit(event('thread.text.delta', { threadID: 's1', delta: 'x' }))
    ctx.emit(event('thread.tool.progress', { threadID: 's1' }))
    expect(ctx.signals.get('harness-a:s1')).toEqual(before)
  })
})
